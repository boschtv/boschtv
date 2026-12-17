#!/bin/bash
# Builds smarttv/dist/tizen/BoschTV.wgt from a folder of static files (index.html + assets).
# Usage: package.sh [folder]   default ../../dist/tizen, falling back to hello/
set -e
. "$(dirname "$0")/env.sh"
SRC="${1:-$SMARTTV_DIR/dist/tizen}"
[ -f "$SRC/index.html" ] || SRC="$PLATFORM_DIR/hello"
SRC="$(cd "$SRC" && pwd)"
STAGE="$PLATFORM_DIR/.cache/stage"; OUT="$SMARTTV_DIR/dist"
rm -rf "$STAGE"; mkdir -p "$STAGE" "$OUT"
cp -R "$SRC"/. "$STAGE"/
sed "s/@VERSION@/$VERSION/" "$PLATFORM_DIR/config.xml.template" > "$STAGE/config.xml"
cp "$PLATFORM_DIR/icons/icon.png" "$STAGE/icon.png"
# webapis.js is the TV's own script (AVPlay, product info, screensaver). The TV fills in $WEBAPIS; it
# must load before the app's scripts, so it goes first in <head>.
if ! grep -q 'webapis.js' "$STAGE/index.html"; then
  sed 's|<head>|<head><script src="$WEBAPIS/webapis/webapis.js"></script>|' "$STAGE/index.html" > "$STAGE/index.html.new" && mv "$STAGE/index.html.new" "$STAGE/index.html"
fi
rm -f "$STAGE"/*.wgt
tizen package -t wgt -s "$PROFILE" -o "$OUT" -- "$STAGE" >/dev/null
mv "$OUT/BoschTV.wgt" "$OUT/BoschTV-tizen-$VERSION.wgt" 2>/dev/null || true
ls -l "$OUT"/*.wgt
echo "source: $SRC"
