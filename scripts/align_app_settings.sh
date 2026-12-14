#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
EXAM="${1:-}"
[ "$(python3 scripts/targets.py has "$EXAM")" = yes ] || { echo "第1引数は対象の ID（$(python3 scripts/targets.py keys)）"; exit 1; }
DB=$(python3 scripts/targets.py db "$EXAM")
WHERE="--remote"; [ "${2:-}" = "--local" ] && WHERE="--local"
if [ "$WHERE" = "--remote" ]; then
  source scripts/lib/check_account.sh
fi
read -r SIZE SEC < <(python3 -c "import sys; sys.path.insert(0,'scripts'); from targets import exam_settings as E; print(*E()['$EXAM'])")
echo "▶ ${DB} ${WHERE}: app_settings を mock_size=${SIZE} / mock_time_limit_sec=${SEC} に"
echo "  変更前:"; npx wrangler d1 execute "$DB" --env "$EXAM" "$WHERE" --json --command "SELECT mock_size, mock_time_limit_sec FROM app_settings WHERE id='default'" | python3 -c "import json,sys;d=json.load(sys.stdin);sys.exit('   D1 エラー: '+json.dumps(d['error'],ensure_ascii=False)[:300]) if isinstance(d,dict) else print('   ', d[0]['results'])"
npx wrangler d1 execute "$DB" --env "$EXAM" "$WHERE" --command "UPDATE app_settings SET mock_size=${SIZE}, mock_time_limit_sec=${SEC}, updated_at=unixepoch() WHERE id='default'" >/dev/null
echo "  変更後:"; npx wrangler d1 execute "$DB" --env "$EXAM" "$WHERE" --json --command "SELECT mock_size, mock_time_limit_sec FROM app_settings WHERE id='default'" | python3 -c "import json,sys;d=json.load(sys.stdin);sys.exit('   D1 エラー: '+json.dumps(d['error'],ensure_ascii=False)[:300]) if isinstance(d,dict) else None;r=d[0]['results'][0];print('   ', r);sys.exit(0 if r['mock_size']==${SIZE} and r['mock_time_limit_sec']==${SEC} else 1)"
echo "✓ 揃った"
