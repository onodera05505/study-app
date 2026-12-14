ACCOUNT_WANT="$(python3 "$(dirname "${BASH_SOURCE[0]}")/../targets.py" account)"
if [ -n "${CLOUDFLARE_ACCOUNT_ID:-}" ] && [ "$CLOUDFLARE_ACCOUNT_ID" != "$ACCOUNT_WANT" ]; then
  echo "環境変数 CLOUDFLARE_ACCOUNT_ID の向け先のアカウント（${CLOUDFLARE_ACCOUNT_ID}）が想定（${ACCOUNT_WANT}）と違う。環境変数を外すか、想定のアカウントにしてから回す"
  exit 1
fi
if [ -n "${ACCOUNT_WRANGLER_MISSING:-}" ]; then
  echo "ログイン中のアカウントを確かめられない（${ACCOUNT_WRANGLER_MISSING}）。想定のアカウントは ${ACCOUNT_WANT}"
  exit 1
fi
if [ -n "${ACCOUNT_WRANGLER:-}" ]; then
  ACCOUNT_WHOAMI="$("$ACCOUNT_WRANGLER" whoami 2>/dev/null || true)"
else
  ACCOUNT_WHOAMI="$(npx wrangler whoami 2>/dev/null || true)"
fi
ACCOUNT_RE='[0-9a-f]{32}'; ACCOUNT_HAVE=""; ACCOUNT_REST="$ACCOUNT_WHOAMI"
while [[ $ACCOUNT_REST =~ $ACCOUNT_RE ]]; do
  ACCOUNT_SEEN="${BASH_REMATCH[0]}"
  if [ -z "$ACCOUNT_HAVE" ] || [ "$ACCOUNT_SEEN" = "$ACCOUNT_WANT" ]; then ACCOUNT_HAVE="$ACCOUNT_SEEN"; fi
  if [ "$ACCOUNT_HAVE" = "$ACCOUNT_WANT" ]; then break; fi
  ACCOUNT_REST="${ACCOUNT_REST#*"$ACCOUNT_SEEN"}"
done
[ "$ACCOUNT_HAVE" = "$ACCOUNT_WANT" ] || { echo "ログイン中のアカウント（${ACCOUNT_HAVE:-不明}）が想定（${ACCOUNT_WANT}）と違う。npx wrangler login で個人アカウントを選び直す"; exit 1; }
