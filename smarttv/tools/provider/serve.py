#!/usr/bin/env python3
"""The provider the smart TV app's tests and workbench log in to: the repository's demo provider
(tools/demo-provider) plus one generated film, "Subtitle test", that has an English and a Dutch subtitle
track. With that film the look of subtitles can be put next to the Android app's, line by line
(#bench/subtitles?case=l1 ... l7, #bench/vod?name=Subtitle&subs=1).

    python3 tools/provider/serve.py          # port 8189, the port the tests expect
    python3 tools/provider/serve.py 8190

`npm run e2e` starts it by itself when nothing answers on port 8189 (playwright.config.ts). Log in with
server http://127.0.0.1:8189 (from the Android emulator: http://10.0.2.2:8189), any user, any password.

Needs Python 3 and ffmpeg with libx264, like the demo provider. The film is made on the first start into
tools/provider/.cache/ (git-ignored, under 3 MB); delete that folder to make it again. Without ffmpeg the
film is still listed, and playing it answers 404.
"""
import re
import subprocess
import sys
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[2] / "tools" / "demo-provider"))
import serve  # noqa: E402  (the demo provider itself)

FILM = HERE / ".cache" / "subtitle-test.mkv"
FILM_PATH = "/testmedia/subtitle-test.mkv"
ID = 1099
SECONDS = 180

serve.MOVIES.append({
    "id": ID, "tmdb": 0, "name": "Subtitle test", "year": 2026, "licence": "generated test pattern",
    "categories": ["Test"], "genre": "Test", "rating": 0, "poster": "", "backdrop": "",
    "plot": "A test pattern with an English and a Dutch subtitle track. Every minute: a plain line, two lines, a long "
            "line, italic, bold and underlined words, yellow words, a line at the top, and two speakers.",
    "duration_secs": SECONDS, "cast": "", "director": "", "trailer": None, "stream": None,
})
serve.MOVIE_CATS = serve.categories(serve.MOVIES)


def make_film():
    """A 720p test pattern with a tone and the two subtitle files next to this script as tracks."""
    if FILM.exists():
        return
    FILM.parent.mkdir(exist_ok=True)
    part = FILM.with_suffix(".part.mkv")
    command = [
        "ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
        "-f", "lavfi", "-i", f"testsrc=size=1280x720:rate=25:duration={SECONDS}",
        "-f", "lavfi", "-i", f"sine=frequency=440:sample_rate=48000:duration={SECONDS}",
        "-i", str(HERE / "en.srt"), "-i", str(HERE / "nl.srt"),
        "-map", "0:v", "-map", "1:a", "-map", "2", "-map", "3",
        "-c:v", "libx264", "-preset", "medium", "-crf", "30", "-pix_fmt", "yuv420p", "-g", "50",
        "-c:a", "aac", "-ac", "2", "-b:a", "32k", "-c:s", "srt",
        "-metadata:s:a:0", "language=eng",
        "-metadata:s:s:0", "language=eng", "-metadata:s:s:0", "title=English", "-disposition:s:0", "default",
        "-metadata:s:s:1", "language=dut", "-metadata:s:s:1", "title=Nederlands", "-disposition:s:1", "0",
        str(part),
    ]
    try:
        subprocess.run(command, check=True)
        part.rename(FILM)
    except (OSError, subprocess.CalledProcessError) as e:
        print(f"The subtitle test film could not be made ({e}); it is listed but will not play.", flush=True)


def send_file(h, path, content_type):
    """The file, or the part of it a Range header asks for: a player seeks with those."""
    if not path.exists():
        h.send_error(404, "The subtitle test film was not made (ffmpeg missing?).")
        return
    size = path.stat().st_size
    start, end, status = 0, size - 1, 200
    m = re.match(r"bytes=(\d*)-(\d*)$", h.headers.get("Range") or "")
    if m and (m.group(1) or m.group(2)):
        if m.group(1):
            start = int(m.group(1))
            end = int(m.group(2)) if m.group(2) else size - 1
        else:
            start = max(0, size - int(m.group(2)))
        end = min(end, size - 1)
        status = 206
        if start > end:
            h.send_response(416)
            h.send_header("Content-Range", f"bytes */{size}")
            h.end_headers()
            return
    h.send_response(status)
    h.send_header("Content-Type", content_type)
    h.send_header("Accept-Ranges", "bytes")
    h.send_header("Content-Length", str(end - start + 1))
    if status == 206:
        h.send_header("Content-Range", f"bytes {start}-{end}/{size}")
    h.send_header("Access-Control-Allow-Origin", "*")
    h.end_headers()
    if h.command != "HEAD":
        try:
            with open(path, "rb") as f:
                f.seek(start)
                h.wfile.write(f.read(end - start + 1))
        except (BrokenPipeError, ConnectionResetError):
            pass


_get = serve.Handler.do_GET


def do_GET(self):
    url = urlparse(self.path)
    parts = url.path.strip("/").split("/")
    if url.path == FILM_PATH:
        return send_file(self, FILM, "video/x-matroska")
    # /movie/<user>/<password>/1099.mkv: the film's address in the catalog.
    if parts[0] == "movie" and len(parts) == 4 and parts[3].rsplit(".", 1)[0] == str(ID):
        self.send_response(302)
        self.send_header("Location", f"http://{self.headers.get('Host')}{FILM_PATH}")
        self.end_headers()
        return None
    return _get(self)


serve.Handler.do_GET = do_GET
serve.Handler.do_HEAD = do_GET

if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8189
    serve.media.ensure(serve.channels.CHANNELS)
    make_film()
    print(f"Demo provider with the subtitle test film on port {port}.", flush=True)
    ThreadingHTTPServer(("", port), serve.Handler).serve_forever()
