#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
EXAM="${1:-}"
[ "$(python3 scripts/targets.py has "$EXAM")" = yes ] || { echo "第1引数は対象の ID（$(python3 scripts/targets.py keys)）"; exit 1; }
DB=$(python3 scripts/targets.py db "$EXAM")
source scripts/lib/check_account.sh

echo "▶ 1/6 seed 生成と検査"
python3 scripts/build_seed.py --data "data/${EXAM}" >/dev/null
python3 scripts/check_seed.py --data "data/${EXAM}" | tail -1

echo "▶ 2/6 migrations を当てる（--remote。未適用があれば当てる前にバックアップ）"
bash scripts/d1_migrations.sh "$EXAM" apply

echo "▶ 3/6 投入（migrations の確認 → check_seed → backup → --remote 投入 → 突き合わせ）"
bash scripts/seed_remote.sh "$EXAM"

echo "▶ 4/6 デプロイ（migrations の確認 → 描画検査 → 文書の門 → ビルド → Pages）"
bash scripts/deploy-pages.sh "$EXAM"

RESTORE="backups/restore_${EXAM}.sql"
if [ -f "$RESTORE" ]; then
  echo "▶ 5/6 進捗・受験履歴の復元 ← ${RESTORE}"
  npx wrangler d1 execute "$DB" --env "$EXAM" --remote --file="$RESTORE" >/dev/null
  npx wrangler d1 execute "$DB" --env "$EXAM" --remote --json --command "SELECT (SELECT COUNT(*) FROM users) AS users, (SELECT COUNT(*) FROM progress) AS progress, (SELECT COUNT(*) FROM sessions) AS sessions, (SELECT COUNT(*) FROM session_questions) AS session_questions" \
    | python3 -c "import json,sys;d=json.load(sys.stdin);print('  ', d[0]['results'][0] if isinstance(d,list) else d)"
else
  echo "▶ 5/6 復元するバックアップが無いので飛ばす（${RESTORE}）"
fi

echo "▶ 6/6 模試設定を試験に合わせる"
bash scripts/align_app_settings.sh "$EXAM"
echo
echo "完了: $(python3 scripts/targets.py url "$EXAM")"
