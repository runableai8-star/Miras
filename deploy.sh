#!/usr/bin/env bash
# Деплой Miras на Cloudflare Pages + кнопка «Miras обновлён» владельцу.
# Секреты: ../.mirai.env (файл рядом с папкой mirai) или ./mirai/.mirai.env — см. RESTORE.md §3.
set -euo pipefail
cd "$(dirname "$0")"

ENVF="$(dirname "$0")/../.mirai.env"
[ -f "$ENVF" ] || ENVF="$(dirname "$0")/.mirai.env"
# shellcheck disable=SC1090
source "$ENVF"

export CLOUDFLARE_API_TOKEN="${CF_TOKEN:?CF_TOKEN не найден в .mirai.env}"
export CLOUDFLARE_ACCOUNT_ID="8ec6c273f5ff797a884116b598b899d2"

URL="${MINI_APP_URL:-https://mirai-ach.pages.dev}"

echo ">>> деплой public/ в Pages-проект mirai-ach …"
npx wrangler pages deploy public --project-name mirai-ach --branch main --commit-dirty=true

echo
echo ">>> проверка build.json на проде …"
sleep 3
curl -s "$URL/build.json" || true

echo
echo ">>> кнопка «Miras обновлён» владельцу (chat 8304189375) …"
curl -s "$URL/api/tgadmin?k=$WEBHOOK_SECRET" \
     -X POST -H 'Content-Type: application/json' \
     -d "{\"url\":\"$URL\"}"
echo
echo "Готово. Если sent:true — у владельца свежая кнопка."
