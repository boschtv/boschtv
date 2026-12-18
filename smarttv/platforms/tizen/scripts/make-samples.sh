#!/bin/bash
# Makes a short HLS and MPEG-TS sample with ffmpeg and serves them on port 8095.
# Usage: make-samples.sh [start|stop]   (default start). Samples land in .cache/samples (git-ignored).
set -e
here="$(cd "$(dirname "$0")/.." && pwd)"
dir="$here/.cache/samples"; pid="$here/.cache/samples.pid"
case "${1:-start}" in
stop) [ -f "$pid" ] && kill "$(cat "$pid")" 2>/dev/null; rm -f "$pid"; exit 0;;
esac
mkdir -p "$dir/hls"
if [ ! -f "$dir/sample.ts" ]; then
  src="testsrc2=size=1280x720:rate=25,format=yuv420p"
  ffmpeg -loglevel error -y -f lavfi -i "$src" -f lavfi -i "sine=frequency=440:sample_rate=48000" -t 20 \
    -c:v libx264 -preset veryfast -g 50 -c:a aac -b:a 128k -f mpegts "$dir/sample.ts"
  ffmpeg -loglevel error -y -i "$dir/sample.ts" -c copy -f hls -hls_time 4 -hls_list_size 0 \
    -hls_segment_filename "$dir/hls/seg%d.ts" "$dir/hls/index.m3u8"
fi
if [ -f "$pid" ] && kill -0 "$(cat "$pid")" 2>/dev/null; then echo "samples already served on :8095"; exit 0; fi
(cd "$dir" && nohup python3 -m http.server 8095 --bind 127.0.0.1 >/dev/null 2>&1 & echo $! > "$pid")
echo "serving $dir on http://127.0.0.1:8095"
