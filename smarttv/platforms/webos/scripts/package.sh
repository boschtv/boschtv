#!/usr/bin/env bash
# Builds the installable .ipk (app + provider relay service) into smarttv/dist/. Usage: package.sh [folder]
# `npm run package -- webos` in smarttv/ builds the app first and then runs this.
set -e
. "$(dirname "$0")/_common.sh"
src="$(pick_folder "$1")"
app="$(stage_app "$src")"
out="$SMARTTV_DIR/dist"; mkdir -p "$out"
# -n: do not minify, the files are already built.
# The second folder is the JS service (the provider relay) that runs on the TV next to the page.
"$ARES/ares-package" -n "$app" "$WEBOS_DIR/service" -o "$out"
ls -la "$out"/*.ipk
