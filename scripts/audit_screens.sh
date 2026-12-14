#!/usr/bin/env bash
set -uo pipefail
cd "$(dirname "$0")/.."

EXAM="ip"
if [[ -n "${1:-}" && "${1:-}" != -* ]]; then
  if [[ "$(python3 scripts/targets.py has "$1")" != "yes" ]]; then
    echo "!! 学び '$1' は登録簿（src/shared/targets.json）に無い。指定できる学び: $(python3 scripts/targets.py keys)"
    exit 1
  fi
  EXAM="$1"; shift
fi

PORT=8787
BASE="http://127.0.0.1:${PORT}"
EXPECT_TITLE="$(python3 scripts/targets.py title "$EXAM")"
[ -n "$EXPECT_TITLE" ] || { echo "第1引数は対象の ID（$(python3 scripts/targets.py keys)）"; exit 1; }

echo "▶ 対象: ${EXAM}（${BASE}）"

STARTED_BY_US=0
DEV_PID=""
TMP_ROOT="${TMPDIR:-/tmp}"
DEV_LOG="$(mktemp "${TMP_ROOT%/}/audit_wrangler.XXXXXX")"

STARTED=""
descendants_of() {
  local p
  for p in $(pgrep -P "$1" 2>/dev/null); do echo "$p"; descendants_of "$p"; done
}
started_at() {
  { ps -o lstart= -p "$1" 2>/dev/null || true; } | tr -s ' ' '_'
}
remember_started() {
  local p t
  for p in "$1" $(descendants_of "$1"); do
    case " $STARTED " in *" $p@"*) continue ;; esac
    t="$(started_at "$p")"
    if [ -n "$t" ]; then STARTED="$STARTED $p@$t"; fi
  done
}
stop_started() {
  local top="$1" tree="" entry p st alive=""
  remember_started "$top"
  for entry in $STARTED; do
    p="${entry%%@*}"
    if [ "$(started_at "$p")" = "${entry#*@}" ]; then tree="$tree $p"; fi
  done
  if [ -n "$tree" ]; then kill -TERM $tree 2>/dev/null || true; fi
  for _ in $(seq 1 150); do
    alive=""
    for p in $tree; do
      st="$(ps -o stat= -p "$p" 2>/dev/null || true)"
      if [ -n "$st" ] && [ "${st#Z}" = "$st" ]; then alive="$alive $p"; fi
    done
    [ -z "$alive" ] && break
    sleep 0.2
  done
  if [ -n "$alive" ]; then kill -KILL $alive 2>/dev/null || true; fi
  wait "$top" 2>/dev/null || true
}

cleanup() {
  local status=$?
  if [[ "$STARTED_BY_US" == "1" ]]; then
    echo "▶ wrangler dev を止める (pid ${DEV_PID})" >&2
    [[ -n "$DEV_PID" ]] && stop_started "$DEV_PID"
    STARTED_BY_US=0
  fi
  if [[ "$status" -eq 0 ]]; then rm -f "$DEV_LOG"; else echo "▶ この回の記録を残した: ${DEV_LOG}" >&2; fi
}
trap cleanup EXIT INT TERM

running_title() {
  curl -s -m 3 "${BASE}/" 2>/dev/null | tr -d '\n' | sed -n 's/.*<title>\(.*\)<\/title>.*/\1/p'
}

if curl -s -m 3 "${BASE}/api/health" >/dev/null 2>&1; then
  TITLE="$(running_title)"
  if [[ "$TITLE" == *"$EXPECT_TITLE"* ]]; then
    echo "▶ 8787 で ${EXAM} が起動済み。そのまま使う（title: ${TITLE}。まなびばの場所が手元の SSO の偽物でなければ audit_fixtures.mjs が止まる）"
  else
    echo "!! 8787 で別のものが動いている（title: ${TITLE:-不明}）。"
    echo "   ${EXAM} を撮るには止めてから実行するか、そちらを終了させること。"
    exit 1
  fi
else
  echo "▶ フロントをビルド（--mode ${EXAM}）"
  npx vite build --mode "$EXAM" >/dev/null || { echo "ビルドに失敗"; exit 1; }

  echo "▶ wrangler dev を起動（port ${PORT} / env ${EXAM}）"
  npx wrangler dev --env "$EXAM" --port "$PORT" --ip 127.0.0.1 \
    --var "SSO_PORTAL_URL:http://127.0.0.1:8793" \
    --var "SSO_SECRET:audit-screens-local-shared-not-a-secret" \
    --var "JWT_SECRET:audit-screens-local-only-not-a-secret" >"$DEV_LOG" 2>&1 &
  DEV_PID=$!
  STARTED_BY_US=1

  for i in $(seq 1 90); do
    remember_started "$DEV_PID"
    if curl -s -m 2 "${BASE}/api/health" >/dev/null 2>&1; then break; fi
    if ! kill -0 "$DEV_PID" 2>/dev/null; then
      echo "!! wrangler dev が落ちた。ログ:"; tail -30 "$DEV_LOG"; exit 1
    fi
    sleep 1
  done
  if ! curl -s -m 2 "${BASE}/api/health" >/dev/null 2>&1; then
    echo "!! wrangler dev が 90 秒で起動しなかった。ログ:"; tail -30 "$DEV_LOG"; exit 1
  fi
  remember_started "$DEV_PID"
  echo "   起動した（$(running_title)）"
fi

echo "▶ 検査用アカウントを用意する（API 経由。SQL は叩かない）"
node scripts/audit_fixtures.mjs --base "$BASE" || { echo "!! フィクスチャの作成に失敗" >&2; exit 1; }

echo "▶ 採取"
node scripts/audit_screens.mjs --exam "$EXAM" --base "$BASE" "$@"
STATUS=$?

exit $STATUS
