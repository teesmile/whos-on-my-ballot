#!/usr/bin/env bash
# Sends the text in the given file to the owner's Telegram chat (D-102). The bot token and chat ID come only from the
# environment (GitHub secrets TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID); nothing here prints them.
set -u
msg="${1:?message file}"
if [ -z "${TELEGRAM_BOT_TOKEN:-}" ] || [ -z "${TELEGRAM_CHAT_ID:-}" ]; then
  echo "Telegram secrets are not set; message not sent:"; cat "$msg"; exit 0
fi
# A token pasted with a space or a line break around it, or with "bot" in front of it, is still the token.
token=$(printf '%s' "$TELEGRAM_BOT_TOKEN" | tr -d '[:space:]'); token="${token#bot}"
chat=$(printf '%s' "$TELEGRAM_CHAT_ID" | tr -d '[:space:]')
code=$(curl -sS -o /dev/null -w '%{http_code}' -X POST "https://api.telegram.org/bot${token}/sendMessage" \
  --data-urlencode "chat_id=${chat}" --data-urlencode "text@${msg}" --data-urlencode "disable_web_page_preview=true")
echo "Telegram: HTTP ${code}"
# Say so on the run when the message did not go: every send from 5 to 8 Dec 2026 got 404, and none reached the owner.
case "$code" in
  200) ;;
  401|404) echo "::warning::Telegram refused the bot token (HTTP ${code}), so the owner got no message. Set the TELEGRAM_BOT_TOKEN secret to the token BotFather gives, which looks like 123456789:AAH..." ;;
  400|403) echo "::warning::Telegram refused the message (HTTP ${code}), so the owner got no message. Check TELEGRAM_CHAT_ID, and that the owner has started a chat with the bot." ;;
  *) echo "::warning::Telegram did not take the message (HTTP ${code}), so the owner got no message." ;;
esac
