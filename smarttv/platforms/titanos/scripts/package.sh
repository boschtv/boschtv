#!/usr/bin/env bash
# A Titan OS app has no package: the TV loads a URL. This zips the static files to put on a host.
# Output: ../../dist/titanos-hosting.zip. The store pictures (store/) go to the Partner Portal, not on the host.
#   scripts/package.sh [folder]     default ../../dist/titanos
source "$(dirname "$0")/_common.sh"
SRC="${1:-$ROOT/../../dist/titanos}"
[ -f "$SRC/index.html" ] || { echo "no index.html in $SRC"; exit 1; }
OUTDIR="$(cd "$ROOT/../.." && pwd)/dist"; mkdir -p "$OUTDIR"; ZIP="$OUTDIR/titanos-hosting.zip"; rm -f "$ZIP"
(cd "$SRC" && zip -qr "$ZIP" . -x '*.DS_Store')
echo "wrote $ZIP (from $SRC). Upload the content to your host; its address is the app's URL in the Partner Portal."
