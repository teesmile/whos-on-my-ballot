#!/usr/bin/env bash
# Whether this run should check INEC (D-102: about every 3 hours). GitHub starts scheduled runs late and drops some: from 8 to
# 23 Dec 2026 the 3-hourly checks came 8 hours apart in the middle and once 21.8 hours. So the workflow is triggered every
# hour, and this keeps INEC to one check in about 3 hours: a check is due when the last good one started at least
# WATCH_EVERY_MIN minutes ago, or when the last one could not finish. A run started by hand always checks, and so does one
# that can't ask GitHub. Needs GH_TOKEN with actions: read. Writes due=yes or due=no to $GITHUB_OUTPUT.
set -u
every="${WATCH_EVERY_MIN:-165}"
due=yes; why="started by hand"
if [ "${GITHUB_EVENT_NAME:-}" != "workflow_dispatch" ]; then
  why="no earlier check found"
  ref="${GITHUB_WORKFLOW_REF:-inec-watch.yml}"; workflow=$(basename "${ref%%@*}")
  ids=$(gh run list --repo "${GITHUB_REPOSITORY:-}" --workflow "$workflow" --status completed --limit 20 \
    --json databaseId --jq '.[].databaseId') || { ids=""; why="GitHub can't be asked"; }
  for id in $ids; do
    # The check step's start, and whether the step that reports a failed check ran; nothing for a run that did not check.
    line=$(gh api "repos/${GITHUB_REPOSITORY:-}/actions/runs/$id/jobs" --jq '[.jobs[].steps[]] as $s
      | [$s[] | select(.name == "Check INEC" and .conclusion != "skipped" and .started_at != null) | .started_at][0] // empty
      | "\(.) \(if ($s | any(.name == "Tell the owner the watcher failed" and .conclusion != "skipped")) then "failed" else "good" end)"')
    [ -z "$line" ] && continue
    age=$(( ($(date -u +%s) - $(date -u -d "${line%% *}" +%s)) / 60 ))
    if [ "${line##* }" = failed ]; then why="the last check, $age min ago, could not finish"
    elif [ "$age" -ge "$every" ]; then why="the last check was $age min ago"
    else due=no; why="the last check was $age min ago, and the next is due after $every"; fi
    break
  done
fi
echo "Check INEC: $due ($why)"
[ -n "${GITHUB_OUTPUT:-}" ] && echo "due=$due" >> "$GITHUB_OUTPUT"
exit 0
