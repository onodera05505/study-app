#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

case "${1:-all}" in
  all) EXAMS=$(python3 scripts/targets.py keys) ;;
  *) [ "$(python3 scripts/targets.py has "$1")" = yes ] || { echo "第1引数は対象の ID か all"; exit 1; }; EXAMS=$1 ;;
esac
source scripts/lib/check_account.sh

STAMP=$(date +%Y-%m-%d_%H%M)
OUT=backups
mkdir -p "$OUT"

backup_one () {
  local exam=$1 db=$2
  local file="$OUT/${db}_${STAMP}.sql"
  echo "▶ ${exam}: ${db} → ${file}"
  npx wrangler d1 export "$db" --env "$exam" --remote --output "$file"
  local n
  n=$(grep -c "INSERT INTO" "$file" || true)
  echo "  INSERT 文 ${n} 行 / $(du -h "$file" | cut -f1)"
  if [ "$n" -lt 100 ]; then
    echo "  [警告] 行数が少なすぎます。エクスポートを確認してください" >&2
  fi
}

for k in $EXAMS; do backup_one "$k" "$(python3 scripts/targets.py db "$k")"; done

echo
echo "完了。${OUT}/ は .gitignore 済み（git 管理外）。"
echo "戻すときは、対象の DB を空にしてから流す。進捗も一緒に戻る点に注意:"
echo "  npx wrangler d1 execute <DB> --env <試験> --remote --file=${OUT}/<ファイル>"
