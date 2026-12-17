#!/bin/bash
# UNTESTED (no Samsung TV available). Starts the app on a connected TV, optionally with the web inspector.
# Usage: tv-launch.sh <tv-ip> [debug]   (debug prints the inspector port; open http://localhost:<port> in Chrome)
set -e
. "$(dirname "$0")/env.sh"
TV="${1:?usage: tv-launch.sh <tv-ip> [debug]}"
sdb connect "$TV"
TARGET="$(sdb devices | awk -v ip="$TV" '$1 ~ ip {print $3; exit}')"
if [ "$2" = "debug" ]; then
  OUT="$(sdb -s "$TARGET" shell 0 debug BoschTV001.BoschTV 2>&1 || true)"; echo "$OUT"   # how Tizen Studio starts a debug run (docs: web inspector)
  PORT="$(echo "$OUT" | grep -o 'port: [0-9]*' | grep -o '[0-9]*' | head -1)"
  [ -n "$PORT" ] && { sdb -s "$TARGET" forward tcp:"$PORT" tcp:"$PORT" 2>/dev/null || true; echo "inspector: http://localhost:$PORT"; }
else
  tizen run -p BoschTV001.BoschTV -t "$TARGET"
fi
