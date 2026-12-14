#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
UA="Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Safari/537.36"
NG=0
SEEN=""
seen() { SEEN="${SEEN}$1 $2"$'\n'; }
PROBLEMS=""
problem() {
  local dep="$1"
  [ "$dep" = まなびば ] && dep=_portal
  PROBLEMS="${PROBLEMS}${dep}"$'\t'"$2"$'\t'"${3:-}"$'\t'"${4:-}"$'\t'"${5:-}"$'\n'
}
emit_problems() {
  PROBLEMS="$PROBLEMS" python3 -c '
import os, sys
sys.path.insert(0, "scripts/lib")
from tool_refusal import tool_error_line
problems = []
for line in os.environ["PROBLEMS"].split("\n"):
    if not line:
        continue
    dep, op, path, route, code = line.split("\t")
    p = {"deployment": dep, "operation": op}
    for key, value in (("path", path), ("route", route), ("code", code)):
        if value:
            p[key] = value
    problems.append(p)
named = [p["code"] for p in problems if "code" in p]
if named:
    print(tool_error_line(named[0], "本番の検査が契約の errors に当たる問題を挙げた", problems=problems))
'
}
check_headers() {
  local url="$1" name="$2" h want code=""
  h="$(curl -s -D - -o /dev/null -A "$UA" "$url/api/health" | tr -d '\r' | tr 'A-Z' 'a-z')" || code=UPSTREAM_UNAVAILABLE
  for want in "content-security-policy:" "strict-transport-security:" "x-frame-options: deny" \
              "x-content-type-options: nosniff" "referrer-policy:"; do
    grep -q "^${want}" <<< "$h" || { echo "  ✘ ${name} の応答に ${want} が無い（secureHeaders）"; NG=1
      problem "$name" readDeploymentHealthHeaders "" "" "$code"; }
  done
}
check_health() {
  local url="$1" name="$2" show="${3:-}" h
  seen "$name" checkDeploymentHealth
  h="$(curl -s -A "$UA" "$url/api/health" || true)"
  [ -z "$show" ] || printf '%-6s %s -> %s\n' "$name" "$url" "$h"
  [ "$h" = '{"ok":true}' ] || { echo "  ✘ ${name} の死活確認（/api/health）が生きている印を返さない"; NG=1
    problem "$name" checkDeploymentHealth "" "" UPSTREAM_UNAVAILABLE; }
}
check_entry() {
  local url="$1" name="$2" path="$3" s
  seen "$name" openDeploymentEntry
  s="$(curl -s -o /dev/null -w '%{http_code}' -A "$UA" "$url$path" || true)"
  [ "$s" = 200 ] || { echo "  ✘ ${name} の ${path} が ${s:-000}（画面が開けない）"; NG=1
    problem "$name" openDeploymentEntry "$path" "" UPSTREAM_UNAVAILABLE; }
}
probe_retired_password_route() {
  local url="$1" name="$2" route="$3" s code=""
  seen "$name" probeRetiredPasswordRoute
  s="$(curl -s -o /dev/null -w '%{http_code}' -A "$UA" -X POST -H 'Content-Type: application/json' -d '{}' "$url/api/auth/$route" || true)"
  case "${s:-000}" in 000) code=UPSTREAM_UNAVAILABLE ;; esac
  [ "$s" = 404 ] || { echo "  ✘ ${name} の学び側のパスワードでの経路 /api/auth/${route} が受け持たない経路の断り（404）でなく ${s:-000}（probeRetiredPasswordRoute）"; NG=1
    problem "$name" probeRetiredPasswordRoute "" "$route" "$code"; }
}
secret_targets() {
  local key
  printf '%s\t%s\t%s\n' まなびば "$(python3 -c "import json;print(json.load(open('scripts/pages_projects.json'))['_portal']['project'])")" "SSO_SECRET"
  for key in $(python3 scripts/targets.py keys); do
    printf '%s\t%s\t%s\n' "$key" "$(python3 scripts/targets.py project "$key")" "SSO_SECRET JWT_SECRET"
  done
}
check_secrets() {
  local name project want s out have expect list
  expect="$(python3 scripts/targets.py account)"
  have="$(npx wrangler whoami 2>/dev/null | grep -oE '[0-9a-f]{32}' | sort -u | tr '\n' ' ' || true)"
  list="$(secret_targets)"
  if [ -n "${have// /}" ] && ! grep -qx "$expect" <<< "$(printf '%s\n' $have)"; then
    while IFS=$'\t' read -r name project want; do
      echo "  ✘ ${name}（${project}）の秘密の一覧を見られない: ログイン中の Cloudflare アカウント（${have% }）のどれも想定（${expect}）でない（npx wrangler login で個人アカウントを選び直す）"
      problem "$name" listDeploymentSecretNames "" "" FORBIDDEN
    done <<< "$list"
    NG=1
    return
  fi
  while IFS=$'\t' read -r name project want; do
    seen "$name" listDeploymentSecretNames
    if ! out="$(npx wrangler pages secret list --project-name "$project" 2>&1 < /dev/null)"; then
      echo "  ✘ ${name}（${project}）の秘密の一覧が取れない: $(printf '%s' "$out" | tail -3 | tr '\n' ' ')"
      NG=1
      problem "$name" listDeploymentSecretNames "" "" UPSTREAM_UNAVAILABLE
      continue
    fi
    for s in $want; do
      grep -qE "(^|[[:space:]-])${s}:" <<< "$out" \
        || { echo "  ✘ ${name}（${project}）に ${s} が設定されていない（SSO_SECRET は bash scripts/set_sso_secret.sh、JWT_SECRET は npx wrangler pages secret put JWT_SECRET --project-name ${project}。置いた後に deploy-pages.sh で出し直す）"; NG=1
          problem "$name" listDeploymentSecretNames; }
    done
    printf '%-6s %-14s 秘密 %s を確認\n' "$name" "$project" "$(printf '%s' "$want" | tr ' ' '・')"
  done <<< "$list"
}
PORTAL="$(python3 -c "import json;print(json.load(open('scripts/pages_projects.json'))['_portal']['url'])")"
check_health "$PORTAL" まなびば show
check_headers "$PORTAL" まなびば
for path in / /app.js /style.css; do
  check_entry "$PORTAL" まなびば "$path"
done
for k in $(python3 scripts/targets.py keys); do
  U="$(python3 scripts/targets.py url "$k")"
  check_health "$U" "$k"
  check_entry "$U" "$k" /
  check_headers "$U" "$k"
  seen "$k" getAuthConfig
  C="$(curl -s -A "$UA" "$U/api/auth/config" || true)"
  printf '%-6s %s -> %s\n' "$k" "$U" "$C"
  grep -q '"sso":true' <<< "$C" || { echo "  ✘ ${k} の sso が有効でない（SSO_PORTAL_URL が env に無い）"; NG=1
    problem "$k" getAuthConfig; }
  for route in login register; do
    probe_retired_password_route "$U" "$k" "$route"
  done
done
echo "▶ 本番の秘密の一覧（名前だけを見る。値は読まない）"
check_secrets
echo "▶ 見た項目"
for name in まなびば $(python3 scripts/targets.py keys); do
  ops="$(printf '%s' "$SEEN" | awk -v n="$name" '$1 == n && !s[$2]++ { printf "%s ", $2 }')"
  echo "${name} 見た項目: ${ops% }"
done
[ "$NG" = 0 ] && echo "✓ SSO の門: まなびばと学び $(python3 scripts/targets.py keys | wc -w | tr -d " ") つすべて有効（画面も 200・秘密も設定済み）" || { echo "✘ SSO の門に問題あり"; emit_problems; exit 1; }
