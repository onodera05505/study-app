#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

run_seed() {
  local db="$1" exam="$2" where="$3" seed="$4" log="$5"
  if npx wrangler d1 execute "$db" --env "$exam" "$where" --file="$seed" >"$log" 2>&1; then return 0; fi
  tail -5 "$log" >&2
  echo "  投入が失敗。10秒おいて1回だけやり直す" >&2
  sleep 10
  if npx wrangler d1 execute "$db" --env "$exam" "$where" --file="$seed" >"$log" 2>&1; then return 0; fi
  tail -20 "$log" >&2
  echo "  投入が2回失敗。ログ: ${log}" >&2
  exit 1
}

refuse() {
  echo "$2"
  python3 scripts/lib/tool_refusal.py "$1" "$3"
  exit 1
}

main() {
  local exam="${1:-}" where="--remote"
  case "${2:-}" in
    "") ;;
    --local) where="--local" ;;
    *) refuse INVALID_INPUT "第2引数は空か --local（渡された値: ${2}）" "第 2 引数が空でも --local でもない（${2}）" ;;
  esac
  [ "$(python3 scripts/targets.py has "$exam")" = yes ] ||
    refuse INVALID_INPUT "第1引数は対象の ID（$(python3 scripts/targets.py keys)）" "登録簿に無い学び『${exam}』"
  local db seed="data/${exam}/seed.sql"
  db=$(python3 scripts/targets.py db "$exam")
  [ -f "$seed" ] ||
    refuse NOT_FOUND "seed が無い: ${seed}（先に python3 scripts/build_seed.py --data data/${exam}）" "その学びの投入が書き出されていない: ${seed}"

  echo "▶ 0/4 D1 に migrations が全部当たっているか（未適用だと seed の新しい列の INSERT が落ちる）"
  bash scripts/d1_migrations.sh "$exam" check "$where"

  echo "▶ 1/4 seed の中身を検査"
  python3 scripts/check_seed.py --data "data/${exam}"

  if [ "$where" = "--remote" ]; then
    echo "▶ 2/4 本番 D1 をバックアップ"
    bash scripts/backup_d1.sh "$exam"
  else
    echo "▶ 2/4 バックアップは省略（--local）"
  fi

  echo "▶ 3/4 投入: ${db} ${where} ← ${seed}"
  local log
  log=$(mktemp -t "seed_${exam}").log
  run_seed "$db" "$exam" "$where" "$seed" "$log"
  echo "  投入 OK（文の数 $(grep -c '"success": true' "$log" || true) / ログ: ${log}）"

  echo "▶ 4/4 入った中身を seed と突き合わせ"
  if [ "$where" = "--local" ]; then
    python3 scripts/verify_seed_remote.py --data "data/${exam}" --exam "$exam" --local
  else
    python3 scripts/verify_seed_remote.py --data "data/${exam}" --exam "$exam"
  fi

  echo
  echo "完了: ${db}（${where}）"
}

main "$@"
