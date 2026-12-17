#!/usr/bin/env bash
# Serves a folder like a VIDAA hosted app and opens it in Chrome at 1920x1080 with a VIDAA user agent.
#   scripts/dev.sh [FOLDER] [--ua u4|u6|u9] [--https] [--relaxed] [--headless] [--auto] [--no-open]
#   scripts/dev.sh stop        stop the servers and Chrome this script started
# FOLDER defaults to ../../dist/vidaa when it exists, else hello/.
# --https      open the page over HTTPS (self-signed), to see mixed-content blocking
# --relaxed    Chrome with --disable-web-security (headed only; had no effect in headless runs here). NOT how a TV behaves
source "$(dirname "$0")/_common.sh"
PIDS="$CACHE/pids"; mkdir -p "$CACHE"
stop() {
  [ -f "$PIDS" ] && while read -r p; do kill "$p" 2>/dev/null || true; done < "$PIDS"; rm -f "$PIDS"
}
if [ "${1:-}" = stop ]; then stop; echo stopped; exit 0; fi
FOLDER=""; UA=u6; HTTPS=0; RELAXED=0; HEADLESS=0; AUTO=0; OPEN=1; SHOT=""
while [ $# -gt 0 ]; do case "$1" in
  --ua) UA="$2"; shift ;; --https) HTTPS=1 ;; --relaxed) RELAXED=1 ;; --headless) HEADLESS=1 ;;
  --auto) AUTO=1 ;; --no-open) OPEN=0 ;; --shot) SHOT="$2"; shift ;; *) FOLDER="$1" ;; esac; shift; done
if [ -z "$FOLDER" ]; then [ -f "$ROOT/../../dist/vidaa/index.html" ] && FOLDER="$ROOT/../../dist/vidaa" || FOLDER="$ROOT/hello"; fi
"$HERE/setup.sh" >/dev/null
stop
python3 "$HERE/devserver.py" "$CACHE/samples" --port $SAMPLE_PORT > "$CACHE/samples.log" 2>&1 & echo $! >> "$PIDS"
python3 "$HERE/devserver.py" "$FOLDER" --port $HTTP_PORT --https-port $HTTPS_PORT --cert "$CACHE/tls/cert.pem" --key "$CACHE/tls/key.pem" --shim > "$CACHE/server.log" 2>&1 & echo $! >> "$PIDS"
sleep 1
URL="http://127.0.0.1:$HTTP_PORT/"; [ $HTTPS = 1 ] && URL="https://localhost:$HTTPS_PORT/"
[ $AUTO = 1 ] && URL="$URL?auto"
echo "serving $FOLDER at $URL (UA $UA); samples on :$SAMPLE_PORT"
[ $OPEN = 1 ] || exit 0
ARGS=(--user-data-dir="$CACHE/chrome-profile" --user-agent="$(ua_for $UA)" --window-size=1920,1080 --window-position=0,0
  --ignore-certificate-errors --no-first-run --no-default-browser-check
  --autoplay-policy=no-user-gesture-required)
[ $RELAXED = 1 ] && ARGS+=(--disable-web-security --disable-site-isolation-trials)
if [ $HEADLESS = 1 ]; then
  ARGS+=(--headless=new --hide-scrollbars --virtual-time-budget=20000 --screenshot="${SHOT:-$ROOT/proof/screenshot.png}")
  "$CHROME" "${ARGS[@]}" "$URL" 2>&1 | grep -v -E "^\[|DevTools" || true
else
  "$CHROME" "${ARGS[@]}" --remote-debugging-port=$DEBUG_PORT "$URL" >/dev/null 2>&1 &
  echo $! >> "$PIDS"
  echo "Chrome started. DevTools: http://127.0.0.1:$DEBUG_PORT   Stop: scripts/dev.sh stop"
fi
