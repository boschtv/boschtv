#!/bin/bash
# Builds smarttv/dist/BoschTV-tizen-<version>.wgt from a folder of static files (index.html + assets).
# Usage: package.sh [folder] [--unsigned]   default ../../dist/tizen, falling back to hello/
#   --unsigned  no signature: BoschTV-tizen-<version>-unsigned.wgt, the file a release carries. It needs
#               no Tizen Studio to make. A TV does not install it as it is: whoever installs it signs it
#               first, for their own TV (`tizen package -t wgt -s <profile> -- <file>`).
set -e
. "$(dirname "$0")/env.sh"
UNSIGNED=""; FOLDER=""
for a in "$@"; do case "$a" in --unsigned) UNSIGNED=1 ;; *) FOLDER="$a" ;; esac; done
SRC="${FOLDER:-$SMARTTV_DIR/dist/tizen}"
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
if [ -n "$UNSIGNED" ]; then
  # A .wgt is a zip with config.xml at its top. No signature files, no files of this Mac.
  FILE="$OUT/BoschTV-tizen-$VERSION-unsigned.wgt"
  rm -f "$FILE"
  find "$STAGE" -name .DS_Store -delete
  (cd "$STAGE" && zip -qrX "$FILE" .)
else
  FILE="$OUT/BoschTV-tizen-$VERSION.wgt"
  rm -f "$FILE" "$OUT/BoschTV.wgt"
  tizen package -t wgt -s "$PROFILE" -o "$OUT" -- "$STAGE" >/dev/null
  mv "$OUT/BoschTV.wgt" "$FILE"
fi
ls -l "$FILE"
echo "source: $SRC"
