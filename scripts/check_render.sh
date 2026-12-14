#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

main() {
  local EXAM="${1:-ip}"
  python3 "$ROOT/scripts/material_generations.py" --data "data/${EXAM//\//_}" --registered --refusal-only || exit 1

  local DATA
  DATA="$(pwd)/data/${EXAM}"
  cd "$ROOT"
  npx tsx scripts/lib/check_render.tsx --data "$DATA"
}

main "$@"
