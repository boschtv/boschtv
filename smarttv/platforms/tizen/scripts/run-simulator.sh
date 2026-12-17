#!/bin/bash
# Runs a folder (or the hello page) in Samsung's TV Web Simulator (NW.js; Chromium inside).
# Usage: run-simulator.sh [folder] [debug-port]   default folder: ../../dist/tizen or hello/
# With a debug port the inspector is at http://localhost:<port> (see inspect.sh).
set -e
. "$(dirname "$0")/env.sh"
SRC="${1:-$SMARTTV_DIR/dist/tizen}"
[ -f "$SRC/index.html" ] || SRC="$PLATFORM_DIR/hello"
SRC="$(cd "$SRC" && pwd)"
PORT="${2:-9433}"
STAGE="$PLATFORM_DIR/.cache/sim-app"
rm -rf "$STAGE"; mkdir -p "$STAGE"; cp -R "$SRC"/. "$STAGE"/
sed "s/@VERSION@/$VERSION/" "$PLATFORM_DIR/config.xml.template" > "$STAGE/config.xml"
cp "$PLATFORM_DIR/icons/icon.png" "$STAGE/icon.png"
cd "$PLATFORM_DIR/.cache"
"$SIM_BIN" "$SIM_APP" --platform=tizentv --tizentvversion=9.0 --resolution=1920x1080 --file="$STAGE" \
  --remote-debugging-port="$PORT" --disableInspector >"$PLATFORM_DIR/.cache/simulator.log" 2>&1 &
echo $! > "$PLATFORM_DIR/.cache/simulator.pid"
echo "simulator pid $(cat "$PLATFORM_DIR/.cache/simulator.pid"), inspector port $PORT, log .cache/simulator.log"
