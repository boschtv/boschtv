#!/bin/bash
# Runs a folder (or the hello page) in Samsung's TV Web Simulator (NW.js; Chromium inside).
# Usage: run-simulator.sh [folder] [debug-port]   default folder: ../../dist/tizen or hello/
# With a debug port the inspector is at http://localhost:<port> (see inspect.sh).
#
# Two things make it load (checked here, 2026-12-18):
# - A new, empty profile on every run (--user-data-dir). The simulator reads its command line only on
#   the first start of a profile ("first_startup" flag); later starts reuse the saved "startup_param".
#   A profile that once saved a wrong platform (e.g. "tv") makes getCurrentDevice throw
#   "Cannot read properties of undefined (reading 'id')" and the shell hangs on its spinner.
# - --file must name an .html (or .wgt) file, not a folder, and config.xml must sit next to the .html.
# SIM_DIR=<copy of tools/sec-tv-simulator> runs a copy instead. The simulator copies the app into
# its own app.nw/appLauncher/app/ folder, so the installed one writes inside ~/tizen-studio.
set -e
. "$(dirname "$0")/env.sh"
SRC="${1:-$SMARTTV_DIR/dist/tizen}"
[ -f "$SRC/index.html" ] || SRC="$PLATFORM_DIR/hello"
SRC="$(cd "$SRC" && pwd)"
PORT="${2:-9433}"
if [ -n "$SIM_DIR" ]; then
  SIM_BIN="$SIM_DIR/nwjs.app/Contents/MacOS/nwjs"
  SIM_APP="$SIM_DIR/nwjs.app/Contents/Resources/app.nw"
fi
STAGE="$PLATFORM_DIR/.cache/sim-app"
PROFILE_DIR="$PLATFORM_DIR/.cache/sim-profile"
rm -rf "$STAGE" "$PROFILE_DIR"; mkdir -p "$STAGE" "$PROFILE_DIR"; cp -R "$SRC"/. "$STAGE"/
sed "s/@VERSION@/$VERSION/" "$PLATFORM_DIR/config.xml.template" > "$STAGE/config.xml"
cp "$PLATFORM_DIR/icons/icon.png" "$STAGE/icon.png"
cd "$PLATFORM_DIR/.cache"
"$SIM_BIN" "$SIM_APP" --user-data-dir="$PROFILE_DIR" --remote-debugging-port="$PORT" \
  --platform=tizentv --tizentvversion=9.0 --resolution=1920X1080 --file="$STAGE/index.html" \
  >"$PLATFORM_DIR/.cache/simulator.log" 2>&1 &
echo $! > "$PLATFORM_DIR/.cache/simulator.pid"
echo "${SIM_BIN%/Contents/MacOS/nwjs}" > "$PLATFORM_DIR/.cache/simulator.app"
echo "simulator pid $(cat "$PLATFORM_DIR/.cache/simulator.pid"), inspector port $PORT, log .cache/simulator.log"
echo "first start under Rosetta can take a minute before the port opens"
