WRANGLER="$PWD/node_modules/.bin/wrangler"
PINNED_WRANGLER_MISSING="$(python3 - <<'PY'
import json, os

pinned = json.load(open('package-lock.json'))['packages'].get('node_modules/wrangler', {}).get('version', '')
if not pinned:
    print('package-lock.json に wrangler の固定した版が無い')
    raise SystemExit
try:
    have = json.load(open('node_modules/wrangler/package.json')).get('version', '')
except (OSError, ValueError):
    have = None
if have is None or not os.access('node_modules/.bin/wrangler', os.X_OK):
    print(f'固定した版の wrangler（{pinned}）が node_modules に入っていない。npm ci で入れてから回す')
elif have != pinned:
    print(f'node_modules の wrangler（{have or "不明"}）が固定した版（{pinned}）と違う。npm ci で入れ直す')
PY
)"
