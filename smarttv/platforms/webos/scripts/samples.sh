#!/usr/bin/env bash
# Makes a 10 s HLS sample and an MPEG-TS sample with ffmpeg and serves them on port 8123.
# The hello page plays http://<this Mac>:8123/hls/index.m3u8 and /sample.ts. Stop with Ctrl-C.
set -e
d="$(cd "$(dirname "$0")/.." && pwd)/build/samples"; mkdir -p "$d/hls"; cd "$d"
src="-f lavfi -i testsrc2=size=1280x720:rate=25 -f lavfi -i sine=frequency=440:sample_rate=48000 -t 10"
enc="-c:v libx264 -pix_fmt yuv420p -profile:v high -level 4.0 -g 50 -c:a aac -b:a 96k"
[ -f sample.ts ] || ffmpeg -loglevel error -y $src $enc -f mpegts sample.ts
[ -f hls/index.m3u8 ] || ffmpeg -loglevel error -y $src $enc -f hls -hls_time 2 -hls_list_size 0 -hls_playlist_type vod hls/index.m3u8
[ -f sample.mp4 ] || ffmpeg -loglevel error -y $src $enc -movflags +faststart sample.mp4
[ -f eac3.mp4 ] || ffmpeg -loglevel error -y $src -c:v libx264 -pix_fmt yuv420p -c:a eac3 -b:a 192k -ac 6 -movflags +faststart eac3.mp4
# CORS header so a page from another origin can load them (a TV browser needs this for HLS over XHR).
cat > serve.py <<'PY'
import http.server, os, re
class H(http.server.SimpleHTTPRequestHandler):
    # Adds CORS and HTTP Range support (206), as film servers have.
    def end_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*"); self.send_header("Accept-Ranges", "bytes"); super().end_headers()
    def do_GET(self):
        m = re.match(r"bytes=(\d*)-(\d*)", self.headers.get("Range", ""))
        path = self.translate_path(self.path)
        if not m or not os.path.isfile(path):
            return super().do_GET()
        size = os.path.getsize(path)
        a = int(m.group(1) or 0); b = int(m.group(2)) if m.group(2) else size - 1
        b = min(b, size - 1)
        self.send_response(206)
        self.send_header("Content-Type", self.guess_type(path)); self.send_header("Content-Length", str(b - a + 1))
        self.send_header("Content-Range", "bytes %d-%d/%d" % (a, b, size)); self.end_headers()
        with open(path, "rb") as f:
            f.seek(a); self.wfile.write(f.read(b - a + 1))
http.server.ThreadingHTTPServer(("0.0.0.0", 8123), H).serve_forever()
PY
echo "serving $d on :8123"; exec python3 serve.py
