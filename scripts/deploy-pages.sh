#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

EXAM="${1:-ip}"
[ "$(python3 scripts/targets.py has "$EXAM")" = yes ] || { echo "第1引数は対象の ID（$(python3 scripts/targets.py keys)）"; exit 1; }
PROJECT=$(python3 -c "import json;print(json.load(open('scripts/pages_projects.json'))['$EXAM']['project'])")
URL=$(python3 -c "import json;print(json.load(open('scripts/pages_projects.json'))['$EXAM'].get('url','https://${PROJECT}.pages.dev'))")

source scripts/lib/pinned_wrangler.sh

ACCOUNT_WRANGLER="$WRANGLER"
ACCOUNT_WRANGLER_MISSING="$PINNED_WRANGLER_MISSING"
source scripts/lib/check_account.sh

echo "▶ 対象: ${EXAM}（Pages: ${PROJECT}）"

stop_unless_gates_pass() {
  if [ "$1" = after-build ]; then
    echo "▶ 描画検査（実データ全件を jsdom で描いて見る。配信する dist の版の印も見る。落ちたらデプロイしない）"
    bash scripts/check_render.sh "$EXAM"
    return
  fi

  echo "▶ D1 に migrations が全部当たっているか（未適用のまま出すと、新しい列を読む SQL が 500 になる）"
  bash scripts/d1_migrations.sh "$EXAM" check

  echo "▶ ロードマップ型なら、D1 の論点が回を持っているか（migrations だけ当てて seed が古いまま出さない。資格型は素通り）"
  bash scripts/check_d1_rounds.sh "$EXAM"

  echo "▶ ソースの静的な門（PBKDF2 の反復回数の上限・一覧の空配列初期化。不変条件 O5 / D11）"
  python3 scripts/check_source.py

  echo "▶ ロードマップ型の回の語・印の語が登録簿に揃っているか（BR-037。資格型は素通り）"
  python3 scripts/check_roadmap_registry.py "$EXAM"

  echo "▶ 文書の索引と「不変条件と門」の対応表が現物と合っているか"
  python3 scripts/check_docs.py
}

stop_unless_gates_pass before-build

echo "▶ フロントをビルド"
npx vite build --mode "$EXAM"
printf '{"build": "%s", "at": "%s"}\n' "$(git rev-parse --short HEAD 2>/dev/null || echo unknown)" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > dist/version.json

stop_unless_gates_pass after-build

echo "▶ Worker を1ファイルにまとめる（Pages の advanced mode 用）"
"$WRANGLER" deploy --dry-run --outdir=".worker-build-$EXAM" --env "$EXAM" >/dev/null
cp ".worker-build-$EXAM/index.js" dist/_worker.js

echo "▶ Pages へデプロイ"
PAGES_DIR=$(mktemp -d)
trap 'rm -rf "$PAGES_DIR"' EXIT
cp -R dist "$PAGES_DIR/dist"

python3 - wrangler.jsonc "$EXAM" "$PROJECT" > "$PAGES_DIR/wrangler.jsonc" <<'PY'
import json, re, sys

src, exam, project = sys.argv[1], sys.argv[2], sys.argv[3]
raw = open(src, encoding='utf-8').read()
raw = re.sub(r'(?m)^\s*//.*$', '', raw)
raw = re.sub(r'(?<!:)//(?![^\n"]*").*$', '', raw, flags=re.M)
cfg = json.loads(raw)
env = (cfg.get('env') or {}).get(exam) or {}

bound = [{k: v for k, v in d.items() if k != 'migrations_dir'}
         for d in (env.get('d1_databases') or [])]
if not bound:
    sys.exit(f"{exam} の保存先が wrangler.jsonc の env.{exam}.d1_databases に結んでいない。配信しない")

print(json.dumps({
    'name': project,
    'compatibility_date': cfg['compatibility_date'],
    'compatibility_flags': cfg.get('compatibility_flags', []),
    'pages_build_output_dir': 'dist',
    'd1_databases': bound,
    'vars': env['vars'],
}, indent=2, ensure_ascii=False))
PY

echo "  D1: $(python3 -c "import json,sys; print(', '.join(d.get('database_name', '?') for d in json.load(open(sys.argv[1]))['d1_databases']))" "$PAGES_DIR/wrangler.jsonc")"
COMMIT_ARGS=()
COMMIT_HASH=$(git rev-parse HEAD 2>/dev/null || true)
if [ -n "$COMMIT_HASH" ]; then
  COMMIT_ARGS=(--commit-hash "$COMMIT_HASH" --commit-message "$(git log -1 --format=%s 2>/dev/null || true)")
fi
( cd "$PAGES_DIR" && "$WRANGLER" pages deploy dist --project-name "$PROJECT" --branch main --commit-dirty=true ${COMMIT_ARGS[@]+"${COMMIT_ARGS[@]}"} )

echo
echo "完了: ${URL}"
echo "※ 描画検査だけ単独で回すなら: bash scripts/check_render.sh ${EXAM}"
echo "※ D1 のデータを更新した場合は、別途これも実行する:"
echo "   python3 scripts/build_seed.py --data data/${EXAM}"
echo "   bash scripts/seed_remote.sh ${EXAM}   # check_seed → backup → --remote 投入 → 投入後の突き合わせ"
