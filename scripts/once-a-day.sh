#!/usr/bin/env bash
# INEC being down is retried by the next run, and the owner hears about it once a day, not every 3 hours (D-102).
# The day's first failing run (UTC) sends the message in the given file and fails, so GitHub's own failure e-mail also comes
# once a day; later runs that day only leave a warning on the run. A run started by hand always tells.
# Needs GH_TOKEN with actions: read, and the Telegram secrets for scripts/telegram.sh.
set -u
msg="${1:?message file}"
told=0
if [ "${GITHUB_EVENT_NAME:-}" != "workflow_dispatch" ]; then
  # A run of this workflow that failed earlier today has told the owner already. If GitHub can't be asked, tell again.
  ref="${GITHUB_WORKFLOW_REF:-inec-watch.yml}"; workflow=$(basename "${ref%%@*}")  # owner/repo/.github/workflows/x.yml@refs/...
  told=$(gh run list --repo "${GITHUB_REPOSITORY:-}" --workflow "$workflow" --created ">=$(date -u +%F)" --status failure \
    --json databaseId --jq length 2>/dev/null) || told=0
fi
if [ "${told:-0}" -gt 0 ] 2>/dev/null; then
  echo "::warning::Already reported today, so no message: $(head -n 1 "$msg")"
  exit 0
fi
bash "$(dirname "$0")/telegram.sh" "$msg"
exit 1
