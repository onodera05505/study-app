#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

PORT=8791
BASE="http://127.0.0.1:${PORT}"
SECRET="portalcheck-secret"
TMP_ROOT="${TMPDIR:-/tmp}"
LOG="$(mktemp "${TMP_ROOT%/}/check_portal_api.XXXXXX")"
PID=""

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
  if [ -n "$PID" ]; then
    stop_started "$PID"
  fi
  if [ "$status" -eq 0 ]; then rm -f "$LOG"; else echo "▶ この回の記録を残した: $LOG" >&2; fi
}
trap cleanup EXIT

if [ ! -f portal/dist/index.html ]; then
  echo "▶ portal/dist が無いので組み立て"
  python3 scripts/build_portal.py
fi

echo "▶ ローカル D1（${PWD}/portal/.wrangler）にマイグレーション"
( cd portal && npx wrangler d1 migrations apply manabiba-db --local )

if curl -fsS --max-time 3 "${BASE}/api/health" >/dev/null 2>&1; then
  echo "▶ すでに ${PORT} で動いているのでそれを使う（SSO_SECRET が違うと交換の検査で落ちる）"
else
  echo "▶ wrangler dev を起動（port ${PORT}）"
  ( cd portal && exec npx wrangler dev --port "$PORT" --ip 127.0.0.1 --var "SSO_SECRET:${SECRET}" \
      --show-interactive-dev-session=false ) >"$LOG" 2>&1 &
  PID=$!

  for _ in $(seq 1 90); do
    remember_started "$PID"
    if curl -fsS --max-time 2 "${BASE}/api/health" >/dev/null 2>&1; then break; fi
    if ! kill -0 "$PID" 2>/dev/null; then
      echo "wrangler dev が起動せずに終了した。$LOG を見ること"; tail -20 "$LOG"; exit 1
    fi
    sleep 1
  done
  if ! curl -fsS --max-time 2 "${BASE}/api/health" >/dev/null 2>&1; then
    echo "90 秒待っても ${BASE} が応答しない。$LOG を見ること"; tail -20 "$LOG"; exit 1
  fi
  remember_started "$PID"
fi

python3 scripts/check_portal_api.py --base "$BASE" --secret "$SECRET"
