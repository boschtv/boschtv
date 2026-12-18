#!/usr/bin/env bash
# Checks the tools for the VIDAA dev loop and makes the sample media. Safe to run twice.
source "$(dirname "$0")/_common.sh"
ok() { echo "ok   $1"; }; bad() { echo "MISSING $1"; MISSING=1; }
MISSING=0
[ -x "$CHROME" ] && ok "Google Chrome" || bad "Google Chrome at $CHROME"
command -v python3 >/dev/null && ok python3 || bad python3
command -v ffmpeg >/dev/null && ok ffmpeg || bad "ffmpeg (brew install ffmpeg)"
command -v openssl >/dev/null && ok openssl || bad openssl
command -v node >/dev/null && ok node || bad node
[ -d "$ROOT/node_modules/sharp" ] || (cd "$ROOT" && npm install --no-audit --no-fund >/dev/null 2>&1 && echo "installed sharp (icons)") || bad "npm install"
[ "$MISSING" = 0 ] || exit 1
mkdir -p "$CACHE/samples/hls" "$CACHE/tls"
if [ ! -f "$CACHE/samples/sample.ts" ]; then
  # 10 s test pictures with AAC audio: MPEG-TS and a short HLS playlist.
  ffmpeg -loglevel error -y -f lavfi -i testsrc2=size=640x360:rate=25 -f lavfi -i sine=frequency=440 -t 10 \
    -c:v libx264 -pix_fmt yuv420p -c:a aac -f mpegts "$CACHE/samples/sample.ts"
  ffmpeg -loglevel error -y -i "$CACHE/samples/sample.ts" -c copy -f hls -hls_time 4 -hls_list_size 0 \
    -hls_segment_filename "$CACHE/samples/hls/seg%d.ts" "$CACHE/samples/hls/index.m3u8"
  ffmpeg -loglevel error -y -i "$CACHE/samples/sample.ts" -c copy -movflags +faststart "$CACHE/samples/sample.mp4"
  echo "made samples"
fi
if [ ! -f "$CACHE/tls/cert.pem" ]; then
  openssl req -x509 -newkey rsa:2048 -nodes -days 30 -subj "/CN=localhost" \
    -keyout "$CACHE/tls/key.pem" -out "$CACHE/tls/cert.pem" >/dev/null 2>&1 && echo "made self-signed certificate (30 days, local use only)"
fi
node "$HERE/make-icons.mjs"
echo "setup done"
