#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
CFG=scripts/pages_projects.json
source scripts/lib/check_account.sh

EXAMS=("$@")
[ $# -gt 0 ] || { echo "対象の ID を 1 つ以上渡す（$(python3 scripts/targets.py keys)）"; exit 1; }
for EXAM in "${EXAMS[@]}"; do
  [ "$(python3 scripts/targets.py has "$EXAM")" = yes ] || { echo "登録簿に無い対象: ${EXAM}（$(python3 scripts/targets.py keys)。先に scripts/new_target.py）"; exit 1; }
done
for EXAM in "${EXAMS[@]}"; do
  read -r PROJECT DB < <(python3 -c "import json;c=json.load(open('$CFG'))['$EXAM'];print(c['project'],c['db'])")
  echo "▶ ${EXAM}: Pages ${PROJECT}"
  PROJECTS=$(npx wrangler pages project list 2>/dev/null || true)
  if grep -q "│ ${PROJECT} " <<< "$PROJECTS"; then
    echo "  既にある"
  elif ! npx wrangler pages project create "$PROJECT" --production-branch main; then
    PROJECT="${PROJECT}-app"
    echo "  名前が取れないので ${PROJECT} にする"
    npx wrangler pages project create "$PROJECT" --production-branch main
    python3 - "$EXAM" "$PROJECT" <<'PY'
import json, sys; p = "scripts/pages_projects.json"; c = json.load(open(p)); c[sys.argv[1]]["project"] = sys.argv[2]
json.dump(c, open(p, "w"), ensure_ascii=False, indent=2); open(p, "a").write("\n")
PY
  fi
  echo "▶ ${EXAM}: マイグレーション（${DB} --remote）"
  npx wrangler d1 migrations apply "$DB" --env "$EXAM" --remote
  echo "▶ ${EXAM}: secret（JWT_SECRET は乱数）"
  python3 -c "import secrets;print(secrets.token_hex(32))" | npx wrangler pages secret put JWT_SECRET --project-name "$PROJECT"
done
echo
echo "完了。次: bash scripts/finish_remote.sh ${EXAMS[*]}（デプロイ → 投入 → 進捗の復元 → 突き合わせ）。pages_projects.json が変わっていたらコミット"
