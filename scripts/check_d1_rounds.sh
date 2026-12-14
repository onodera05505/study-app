#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

EXAM="${1:-}"; WHERE="--remote"
[ "${2:-}" = "--local" ] && WHERE="--local"
[ "$(python3 scripts/targets.py has "$EXAM")" = yes ] || { echo "第1引数は対象の ID（$(python3 scripts/targets.py keys)）"; exit 1; }
if [ "$(python3 -c "import sys;sys.path.insert(0,'scripts');from targets import target;print('yes' if target('$EXAM').get('roadmap') else 'no')")" != yes ]; then
  echo "  ${EXAM}: ロードマップ型ではないので回の確認は無い"; exit 0
fi
DB=$(python3 scripts/targets.py db "$EXAM")
HOW="bash scripts/finish_remote.sh ${EXAM}（migrations → 投入 → 配備の順に回す）"
[ "$WHERE" = --local ] && HOW="bash scripts/d1_migrations.sh ${EXAM} apply --local && bash scripts/seed_remote.sh ${EXAM} --local"

UNREADABLE="✘ ${DB}（${WHERE}）の topics から回を読めない（round の列が無いなら migrations が未適用）。先に: ${HOW}"
OUT=$(npx wrangler d1 execute "$DB" --env "$EXAM" "$WHERE" --json \
      --command "SELECT COUNT(*) AS missing, (SELECT COUNT(*) FROM topics WHERE sort_order IS NOT NULL) AS ordered FROM topics WHERE sort_order IS NOT NULL AND round IS NULL" </dev/null 2>&1) || {
  echo "$OUT" | tail -5 >&2
  echo "$UNREADABLE" >&2
  exit 1
}
COUNTS=$(echo "$OUT" | python3 -c "
import json,sys
raw=sys.stdin.read(); d=json.loads(raw[raw.index('['):])
r=d[0]['results'][0]; print(int(r['missing']), int(r['ordered']))") || {
  echo "$OUT" | tail -5 >&2
  echo "$UNREADABLE" >&2
  exit 1
}
read -r MISSING ORDERED <<< "$COUNTS"
if [ "$MISSING" != 0 ]; then
  echo "✘ ${DB}（${WHERE}）: 学ぶ順を持つ論点 ${ORDERED} 件のうち ${MISSING} 件の回（round）が空。回を持つ seed が入っていない" >&2
  echo "    先に: ${HOW}" >&2
  exit 1
fi
echo "  ${DB}（${WHERE}）: 学ぶ順を持つ論点 ${ORDERED} 件すべてに回がある"
