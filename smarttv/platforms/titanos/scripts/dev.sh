#!/usr/bin/env bash
# Serves the built app like a Titan OS hosted app and opens it in Chrome at 1920x1080 as one of its TVs.
#   scripts/dev.sh [FOLDER] [--ua philips|jvc|sharp|saphi] [--https] [--relaxed] [--no-open]
#   scripts/dev.sh stop        stop the server and Chrome this script started
# FOLDER defaults to ../../dist/titanos (npm run build -- titanos).
# --https      open the page over HTTPS (self-signed), to see mixed-content blocking
# --relaxed    Chrome with --disable-web-security, to get past a provider that sends no CORS headers. NOT how a TV behaves
source "$(dirname "$0")/_common.sh"
PIDS="$CACHE/pids"; mkdir -p "$CACHE"
stop() {
  [ -f "$PIDS" ] && while read -r p; do kill "$p" 2>/dev/null || true; done < "$PIDS"; rm -f "$PIDS"
}
if [ "${1:-}" = stop ]; then stop; echo stopped; exit 0; fi
FOLDER="$ROOT/../../dist/titanos"; UA=philips; HTTPS=0; RELAXED=0; OPEN=1
while [ $# -gt 0 ]; do case "$1" in
  --ua) UA="$2"; shift ;; --https) HTTPS=1 ;; --relaxed) RELAXED=1 ;; --no-open) OPEN=0 ;; *) FOLDER="$1" ;; esac; shift; done
AGENT="$(ua_for "$UA")"
[ -f "$FOLDER/index.html" ] || { echo "no index.html in $FOLDER: run npm run build -- titanos first"; exit 1; }
"$HERE/setup.sh" >/dev/null
stop
python3 "$ROOT/../vidaa/scripts/devserver.py" "$FOLDER" --port $HTTP_PORT --https-port $HTTPS_PORT --cert "$CACHE/tls/cert.pem" --key "$CACHE/tls/key.pem" --shim "$HERE/devkeys.js" > "$CACHE/server.log" 2>&1 & echo $! >> "$PIDS"
sleep 1
URL="http://127.0.0.1:$HTTP_PORT/"; [ $HTTPS = 1 ] && URL="https://localhost:$HTTPS_PORT/"
echo "serving $FOLDER at $URL (as $UA)"
[ $OPEN = 1 ] || exit 0
ARGS=(--user-data-dir="$CACHE/chrome-profile" --user-agent="$AGENT" --window-size=1920,1080 --window-position=0,0
  --ignore-certificate-errors --no-first-run --no-default-browser-check
  --autoplay-policy=no-user-gesture-required --remote-debugging-port=$DEBUG_PORT)
[ $RELAXED = 1 ] && ARGS+=(--disable-web-security --disable-site-isolation-trials)
"$CHROME" "${ARGS[@]}" "$URL" >/dev/null 2>&1 & echo $! >> "$PIDS"
echo "Chrome started. DevTools: http://127.0.0.1:$DEBUG_PORT   Stop: scripts/dev.sh stop"
