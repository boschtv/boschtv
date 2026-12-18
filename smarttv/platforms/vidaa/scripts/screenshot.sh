#!/usr/bin/env bash
# Screenshot of the test page after all tests ran (headless Chrome, 1920x1080): scripts/screenshot.sh [out.png] [--ua u4|u6|u9]
source "$(dirname "$0")/_common.sh"
OUT="${1:-$ROOT/proof/screenshot.png}"; shift || true
"$HERE/results.sh" --shot "$OUT" "$@" >/dev/null
echo "screenshot: $OUT"
