#!/usr/bin/env python3
"""The provider the smart TV app's tests and workbench log in to: the repository's demo provider
(tools/demo-provider) plus two generated films: "Subtitle test", that has an English and a Dutch subtitle
track, and "Surround test", with Dolby sound a desktop browser cannot play (E-AC-3 5.1 and AC-3). ("Dolby" is
not in its name: the catalog drops that word from titles as a quality tag.) With that film the look of subtitles can be put next to the Android app's, line by line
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
import time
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
# "Surround test": sound a desktop browser does not play (E-AC-3 5.1, and AC-3 as a second track), for the
# desktop app's software decoding (platforms/desktop/transcode.js), with subtitles in the file (English, Dutch). The clock in the picture shows where it is.
DOLBY = HERE / ".cache" / "dolby-test-2.mkv"
DOLBY_PATH = "/testmedia/dolby-test.mkv"
DOLBY_LIVE_PATH = "/testmedia/dolby-live.ts"
DOLBY_ID = 1098
DOLBY_SECONDS = 120
serve.MOVIES.append({
    "id": DOLBY_ID, "tmdb": 0, "name": "Surround test", "year": 2026, "licence": "generated test pattern",
    "categories": ["Test"], "genre": "Test", "rating": 0, "poster": "", "backdrop": "",
    "plot": "A test pattern with Dolby sound: English E-AC-3 5.1 (a low tone) and Dutch AC-3 stereo (a higher one), "
            "with English and Dutch subtitles in the file.",
    "duration_secs": DOLBY_SECONDS, "cast": "", "director": "", "trailer": None, "stream": None,
})
serve.MOVIE_CATS = serve.categories(serve.MOVIES)

# A race with its cameras, named the way providers name them: the broadcast, the track map, the data channel
# and the drivers. They play the ordinary channels' loops in turn (nothing extra is made), so a switch shows.
RACE_CAT = "7"
RACE = ["F1 TV┃ F1 TV PRO HD", "F1 TV┃ DATA CHANNEL", "F1 TV┃ MAP TRACKER"] + [f"F1 TV┃ {d} ┃ {t}" for d, t in [
    ("VER VERSTAPPEN", "RED BULL RACING"), ("HAD HADJAR", "RED BULL RACING"), ("LEC LECLERC", "FERRARI"), ("HAM HAMILTON", "FERRARI"),
    ("RUS RUSSELL", "MERCEDES"), ("ANT ANTONELLI", "MERCEDES"), ("NOR NORRIS", "MCLAREN"), ("PIA PIASTRI", "MCLAREN"),
    ("ALO ALONSO", "ASTON MARTIN"), ("STR STROLL", "ASTON MARTIN"), ("GAS GASLY", "ALPINE"), ("COL COLAPINTO", "ALPINE"),
    ("ALB ALBON", "WILLIAMS"), ("SAI SAINZ", "WILLIAMS"), ("OCO OCON", "HAAS"), ("BEA BEARMAN", "HAAS"),
    ("LAW LAWSON", "RACING BULLS"), ("LIN LINDBLAD", "RACING BULLS"), ("HUL HULKENBERG", "AUDI"), ("BOR BORTOLETO", "AUDI"),
    ("PER PEREZ", "CADILLAC"), ("BOT BOTTAS", "CADILLAC")]] + [
    # The same broadcast with other commentary, said in brackets only.
    "F1 TV┃ F1 TV PRO HD [JAN JANSEN]", "F1 TV┃ F1 TV PRO HD [DE]", "F1 TV┃ F1 TV PRO HD [FX]", "F1 TV┃ F1 TV PRO INTERNATIONAL"]
LOOPS = [serve.channels.BY_ID[i] for i in (2003, 2006, 2001, 2005)]
PLAYS = {}
serve.channels.CATEGORIES[RACE_CAT] = "F1 TV"
for n, name in enumerate(RACE):
    loop = LOOPS[n % len(LOOPS)]
    ch = dict(loop, id=2101 + n, label=name.split("┃")[1].strip()[:12], name=name, epg="", cat=RACE_CAT, archive=False)
    PLAYS[ch["id"]] = loop["id"]
    serve.channels.BY_ID[ch["id"]] = ch
_streams = serve.channels.live_streams
_segment, _loop = serve.media.segment_path, serve.media.loop_path
serve.media.segment_path = lambda i, index: _segment(PLAYS.get(i, i), index)
serve.media.loop_path = lambda i: _loop(PLAYS.get(i, i))


def live_streams(base, category=None):
    """The demo provider's channels and, after them, the race's; without a guide or a logo."""
    out = _streams(base, category)
    if category in (None, RACE_CAT):
        first = len(serve.channels.CHANNELS) + 1
        now = str(int(time.time()) - 30 * 86400)
        out += [{"num": first + n, "name": name, "stream_type": "live", "stream_id": 2101 + n, "stream_icon": "", "epg_channel_id": "", "added": now,
                 "category_id": RACE_CAT, "category_ids": [int(RACE_CAT)], "custom_sid": "", "tv_archive": 0, "direct_source": "", "tv_archive_duration": 0}
                for n, name in enumerate(RACE)]
    return out


serve.channels.live_streams = live_streams

# No guide for the race's channels: a borrowed one would say there is cycling or tennis on an F1 channel.
_programmes = serve.channels.programmes
serve.channels.programmes = lambda ch, now=None: [] if ch["cat"] == RACE_CAT else _programmes(ch, now)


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


def make_dolby():
    """A 720p clock with two Dolby sound tracks: E-AC-3 5.1 (English, 440 Hz) and AC-3 stereo (Dutch, 660 Hz)."""
    if DOLBY.exists():
        return
    DOLBY.parent.mkdir(exist_ok=True)
    part = DOLBY.with_suffix(".part.mkv")
    # A line every 5 seconds that says when it starts; every fourth at the top of the picture.
    texts, top = [], "{\\an8}"
    for name, word in (("en", "English"), ("nl", "Nederlands")):
        file = DOLBY.with_suffix(f".{name}.srt")
        file.write_text("".join(
            f"{i + 1}\n00:{s // 60:02d}:{s % 60:02d},000 --> 00:{(s + 4) // 60:02d}:{(s + 4) % 60:02d},000\n"
            f"{top if i % 4 == 3 else ''}{word} <i>{s}</i>\n\n"
            for i, s in enumerate(range(0, DOLBY_SECONDS - 5, 5))), encoding="utf-8")
        texts.append(file)
    command = [
        "ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
        "-f", "lavfi", "-i", f"testsrc=size=1280x720:rate=25:duration={DOLBY_SECONDS}",
        "-f", "lavfi", "-i", f"sine=frequency=440:sample_rate=48000:duration={DOLBY_SECONDS}",
        "-f", "lavfi", "-i", f"sine=frequency=660:sample_rate=48000:duration={DOLBY_SECONDS}",
        "-i", str(texts[0]), "-i", str(texts[1]),
        "-map", "0:v", "-map", "1:a", "-map", "2:a", "-map", "3:s", "-map", "4:s",
        "-c:s", "srt", "-metadata:s:s:0", "language=eng", "-metadata:s:s:1", "language=dut",
        "-c:v", "libx264", "-preset", "medium", "-crf", "30", "-pix_fmt", "yuv420p", "-g", "50",
        "-c:a:0", "eac3", "-ac:a:0", "6", "-b:a:0", "192k", "-metadata:s:a:0", "language=eng", "-metadata:s:a:0", "title=English 5.1",
        "-c:a:1", "ac3", "-ac:a:1", "2", "-b:a:1", "96k", "-metadata:s:a:1", "language=dut", "-metadata:s:a:1", "title=Nederlands",
        str(part),
    ]
    try:
        subprocess.run(command, check=True)
        part.rename(DOLBY)
    except (OSError, subprocess.CalledProcessError) as e:
        print(f"The surround test film could not be made ({e}); it is listed but will not play.", flush=True)


def send_live(h, path):
    """[path] played on as a live MPEG-TS stream, the way a provider sends a channel, until the player stops."""
    if not path.exists():
        h.send_error(404, "The test film was not made (ffmpeg missing?).")
        return
    h.send_response(200)
    h.send_header("Content-Type", "video/mp2t")
    h.send_header("Cache-Control", "no-cache")
    h.send_header("Access-Control-Allow-Origin", "*")
    h.end_headers()
    if h.command == "HEAD":
        return
    proc = subprocess.Popen(
        ["ffmpeg", "-loglevel", "error", "-re", "-stream_loop", "-1", "-i", str(path),
         "-map", "0:v", "-map", "0:a", "-c", "copy", "-f", "mpegts", "-flush_packets", "1", "pipe:1"],
        stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    try:
        while True:
            data = proc.stdout.read1(188 * 64)
            if not data:
                return
            h.wfile.write(data)
    except (BrokenPipeError, ConnectionResetError, OSError):
        pass
    finally:
        proc.kill()
        proc.wait()


def send_file(h, path, content_type):
    """The file, or the part of it a Range header asks for: a player seeks with those."""
    if not path.exists():
        h.send_error(404, "The test film was not made (ffmpeg missing?).")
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
    if url.path == DOLBY_PATH:
        return send_file(self, DOLBY, "video/x-matroska")
    # The same as a live channel with Dolby sound (the player lab, e2e/desktop.spec.ts).
    if url.path == DOLBY_LIVE_PATH:
        return send_live(self, DOLBY)
    # /movie/<user>/<password>/1099.mkv: a test film's address in the catalog.
    films = {str(ID): FILM_PATH, str(DOLBY_ID): DOLBY_PATH}
    if parts[0] == "movie" and len(parts) == 4 and parts[3].rsplit(".", 1)[0] in films:
        self.send_response(302)
        self.send_header("Location", f"http://{self.headers.get('Host')}{films[parts[3].rsplit('.', 1)[0]]}")
        self.end_headers()
        return None
    return _get(self)


serve.Handler.do_GET = do_GET
serve.Handler.do_HEAD = do_GET

if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8189
    serve.media.ensure(serve.channels.CHANNELS)
    make_film()
    make_dolby()
    print(f"Demo provider with the subtitle and surround test films on port {port}.", flush=True)
    ThreadingHTTPServer(("", port), serve.Handler).serve_forever()
