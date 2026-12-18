#!/usr/bin/env bash
# VIDAA hosted apps have no package: the TV loads a URL. This zips the static files (and the launcher icons)
# so you can upload them to a host. Output: ../../dist/vidaa-hosting.zip
#   scripts/package.sh [folder]     default ../../dist/vidaa, falling back to hello/
source "$(dirname "$0")/_common.sh"
SRC="${1:-}"
if [ -z "$SRC" ]; then [ -f "$ROOT/../../dist/vidaa/index.html" ] && SRC="$ROOT/../../dist/vidaa" || SRC="$ROOT/hello"; fi
[ -f "$SRC/index.html" ] || { echo "no index.html in $SRC"; exit 1; }
node "$HERE/make-icons.mjs" >/dev/null
OUTDIR="$ROOT/../../dist"; mkdir -p "$OUTDIR"; ZIP="$OUTDIR/vidaa-hosting.zip"; rm -f "$ZIP"
STAGE="$CACHE/stage"; rm -rf "$STAGE"; mkdir -p "$STAGE"; cp -R "$SRC/." "$STAGE/"; mkdir -p "$STAGE/vidaa-icons"; cp "$ROOT"/icons/*.png "$STAGE/vidaa-icons/"
(cd "$STAGE" && zip -qr "$ZIP" .)
echo "wrote $ZIP (from $SRC). Upload the content to your host, then use the URL in the install form."
