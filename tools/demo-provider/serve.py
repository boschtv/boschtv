#!/usr/bin/env python3
"""A stand-in IPTV provider with only freely licensed films, to try BoschTV without a subscription
and to take screenshots that show nothing but open content.

    tools/demo-provider/serve.py            listens on port 8089

Log in to BoschTV with server http://10.0.2.2:8089 on the emulator (http://<your computer>:8089 on a
TV), any username and any password. The catalog is catalog.json next to this file: Blender Studio's
open movies, Creative Commons films and films in the public domain, each with its licence. Posters
and descriptions come from TMDB. Films that have a known public download play from there; every
other title plays Big Buck Bunny.

There are also nine generated live channels with a programme guide and catch-up (see README.md). Their
test video is built with ffmpeg into .cache/ on the first start. Pass a port as the first argument.
"""
import json
import os
import select
import socket
import subprocess
import sys
import threading
import time
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import channels
import media

CATALOG = json.loads((Path(__file__).parent / "catalog.json").read_text(encoding="utf-8"))
MOVIES, SERIES = CATALOG["movies"], CATALOG["series"]
FALLBACK = next(m["stream"] for m in MOVIES if m["stream"])
NOW = int(time.time())
DAY = 86400


def categories(titles):
    """Every category name used, in first-seen order, numbered from 1."""
    names = dict.fromkeys(c for t in titles for c in t["categories"])
    return {name: str(i + 1) for i, name in enumerate(names)}


MOVIE_CATS, SERIES_CATS = categories(MOVIES), categories(SERIES)


def listing(titles, cats, id_field, poster_field):
    """One entry per title per category, the way providers repeat a film in every category it fits."""
    out = []
    for n, t in enumerate(titles):
        for c in t["categories"]:
            out.append({
                id_field: t["id"], "name": f'{t["name"]} ({t["year"]})', "category_id": cats[c],
                poster_field: t["poster"], "backdrop_path": [t["backdrop"]] if t["backdrop"] else [],
                "tmdb": str(t["tmdb"]), "rating": str(t["rating"]), "genre": t["genre"], "plot": t["plot"],
                "added": str(NOW - n * DAY), "container_extension": "mp4",
            })
    return out


def info(t):
    return {
        "plot": t["plot"], "genre": t["genre"], "cast": t.get("cast"), "director": t.get("director"),
        "backdrop_path": [t["backdrop"]] if t["backdrop"] else [], "youtube_trailer": t.get("trailer"),
        "duration_secs": t.get("duration_secs", 0), "tmdb_id": str(t["tmdb"]),
    }


def api(q):
    action = q.get("action", [None])[0]
    if action is None:
        return {
            "user_info": {"auth": 1, "status": "Active", "exp_date": str(NOW + 365 * DAY), "is_trial": "0",
                          "max_connections": "1", "allowed_output_formats": ["m3u8", "ts"]},
            "server_info": {"timezone": "Europe/Amsterdam"},
        }
    if action == "get_vod_categories":
        return [{"category_id": i, "category_name": n} for n, i in MOVIE_CATS.items()]
    if action == "get_series_categories":
        return [{"category_id": i, "category_name": n} for n, i in SERIES_CATS.items()]
    if action == "get_vod_streams":
        return listing(MOVIES, MOVIE_CATS, "stream_id", "stream_icon")
    if action == "get_series":
        return listing(SERIES, SERIES_CATS, "series_id", "cover")
    if action == "get_vod_info":
        t = next((m for m in MOVIES if str(m["id"]) == q.get("vod_id", [""])[0]), None)
        return {"info": info(t)} if t else {}
    if action == "get_series_info":
        t = next((s for s in SERIES if str(s["id"]) == q.get("series_id", [""])[0]), None)
        if not t:
            return {}
        seasons = {}
        for e in t["episodes"]:
            seasons.setdefault(str(e["season"]), []).append({
                "id": e["id"], "episode_num": e["episode"], "season": e["season"], "title": e["title"],
                "container_extension": "mp4",
                "info": {"plot": e["plot"], "movie_image": e["image"] or t["backdrop"], "duration_secs": e["duration_secs"]},
            })
        return {"info": info(t), "episodes": seasons}
    if action == "get_live_categories":
        return [{"category_id": i, "category_name": n, "parent_id": 0} for i, n in channels.CATEGORIES.items()]
    if action == "get_live_streams":
        return channels.live_streams(base(), q.get("category_id", [None])[0])
    if action in ("get_short_epg", "get_simple_data_table"):
        ch = channels.BY_ID.get(int(q.get("stream_id", ["0"])[0] or 0))
        if not ch:
            return {"epg_listings": []}
        if action == "get_short_epg":
            return channels.short_epg(ch, int(q.get("limit", ["4"])[0] or 4))
        return channels.full_epg(ch)
    return {}


# Where the server lives as the client of this request sees it (for logo addresses): the request's own Host
# header. A browser on this computer (127.0.0.1) and an Android emulator (10.0.2.2) then each get addresses
# they can reach, also when both use the server at the same time. Kept per thread: a request has its own.
HERE = threading.local()


def base():
    return getattr(HERE, "base", "")


STALLS = {}
LOCK = threading.Lock()
TS_OPEN = {}      # channel id -> number of .ts connections open now
STALL_AFTER = 10  # seconds of video before the stalling channel goes quiet
HLS_WINDOW = 8    # pieces in the live playlist


def playlist(ch_id, first, count, vod=False):
    """An HLS media playlist for pieces first..first+count-1; a loop wrap is marked as a discontinuity."""
    seg = media.SEGMENT_SECONDS
    lines = ["#EXTM3U", "#EXT-X-VERSION:3", f"#EXT-X-TARGETDURATION:{seg}", f"#EXT-X-MEDIA-SEQUENCE:{first}"]
    if vod:
        lines.insert(2, "#EXT-X-PLAYLIST-TYPE:VOD")
    lines.append(f"#EXT-X-DISCONTINUITY-SEQUENCE:{first // media.SEGMENTS}")
    for seq in range(first, first + count):
        if seq % media.SEGMENTS == 0 and seq != first:
            lines.append("#EXT-X-DISCONTINUITY")
        lines += [f"#EXTINF:{seg:.3f},", f"/hls/{ch_id}/{seq}.ts"]
    if vod:
        lines.append("#EXT-X-ENDLIST")
    return ("\n".join(lines) + "\n").encode()


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        if os.environ.get("DEMO_PROVIDER_LOG"):
            super().log_message(fmt, *args)

    def do_GET(self):
        url = urlparse(self.path)
        parts = url.path.strip("/").split("/")
        host = self.headers.get("Host")
        HERE.base = f"http://{host}" if host else ""
        if url.path == "/player_api.php":
            self.send(json.dumps(api(parse_qs(url.query))).encode(), "application/json")
        elif url.path == "/xmltv.php":
            self.send(channels.xmltv(base()), "application/xml")
        elif parts[0] == "logo" and len(parts) == 2:
            self.send_file(media.logo_path(parts[1].split(".")[0]), "image/png")
        elif parts[0] == "live" and len(parts) == 4:
            self.live(parts[3])
        elif parts[0] == "hls" and len(parts) == 3:
            self.piece(parts[1], parts[2])
        elif parts[0] == "timeshift" and len(parts) == 6:
            self.catch_up(parts[3], parts[4], parts[5])
        elif url.path == "/streaming/timeshift.php":
            q = {k: v[0] for k, v in parse_qs(url.query).items()}
            self.catch_up(q.get("duration", "0"), q.get("start", ""), q.get("stream", "") + ".m3u8")
        elif parts[0] in ("movie", "series") and len(parts) == 4:
            stream_id = parts[3].rsplit(".", 1)[0]
            film = next((m for m in MOVIES if str(m["id"]) == stream_id), None)
            self.send_response(302)
            self.send_header("Location", (film or {}).get("stream") or FALLBACK)
            self.end_headers()
        else:
            self.send_error(404)

    do_HEAD = do_GET

    def channel(self, name):
        """The channel a stream address names, or None after answering 404 (unknown, or the broken one)."""
        stem, _, ext = name.rpartition(".")
        ch = channels.BY_ID.get(int(stem)) if stem.isdigit() else None
        if not ch or ch["behaviour"] == "missing" or not ch["source"]:
            self.send_error(404)
            return None
        return ch

    def live(self, name):
        ch = self.channel(name)
        if not ch:
            return
        if name.endswith(".m3u8"):
            if ch["behaviour"] == "single" and TS_OPEN.get(ch["id"]):
                return self.send_error(403)
            now = time.time()
            last = int(now // media.SEGMENT_SECONDS) - 1
            if ch["behaviour"] == "stalls":
                # The playlist stops moving ten seconds after it was first asked for.
                with LOCK:
                    t0 = STALLS.setdefault(ch["id"], now)
                    if now - t0 > 120:
                        STALLS[ch["id"]] = t0 = now
                    last -= max(0, int(now - t0 - STALL_AFTER)) // media.SEGMENT_SECONDS
            return self.send(playlist(ch["id"], last - HLS_WINDOW + 1, HLS_WINDOW), "application/vnd.apple.mpegurl")
        self.stream_ts(ch)

    def stream_ts(self, ch):
        """An endless MPEG-TS stream: the prepared loop replayed in real time with continuous timestamps."""
        with LOCK:
            if ch["behaviour"] == "single" and TS_OPEN.get(ch["id"]):
                return self.send_error(403)
            TS_OPEN[ch["id"]] = TS_OPEN.get(ch["id"], 0) + 1
        proc = None
        try:
            self.send_response(200)
            self.send_header("Content-Type", "video/mp2t")
            self.send_header("Cache-Control", "no-cache")
            self.end_headers()
            if self.command == "HEAD":
                return
            proc = subprocess.Popen(
                ["ffmpeg", "-loglevel", "error", "-re", "-stream_loop", "-1", "-i", str(media.loop_path(ch["id"])),
                 "-c", "copy", "-f", "mpegts", "-flush_packets", "1", "pipe:1"],
                stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
            started = time.time()
            fd = proc.stdout.fileno()
            while True:
                if ch["behaviour"] == "stalls" and time.time() - started > STALL_AFTER:
                    proc.kill()
                    self.hold_open()
                    return
                data = os.read(fd, 188 * 64)
                if not data:
                    return
                self.wfile.write(data)
        except (BrokenPipeError, ConnectionResetError, OSError):
            pass
        finally:
            if proc:
                proc.kill()
                proc.wait()
            with LOCK:
                TS_OPEN[ch["id"]] -= 1

    def hold_open(self):
        """Says nothing more, but keeps the connection until the viewer gives up (or ten minutes pass)."""
        end = time.time() + 600
        while time.time() < end:
            readable, _, _ = select.select([self.connection], [], [], 1)
            if readable and not self.connection.recv(1, socket.MSG_PEEK):
                return

    def piece(self, ch_id, name):
        ch = channels.BY_ID.get(int(ch_id)) if ch_id.isdigit() else None
        seq = name.split(".")[0]
        if not ch or not ch["source"] or ch["behaviour"] == "missing" or not seq.isdigit():
            return self.send_error(404)
        self.send_file(media.segment_path(ch["id"], int(seq)), "video/mp2t")

    def catch_up(self, minutes, start, name):
        """A finished stretch of a channel with an archive, as a seekable (VOD) playlist: .../<minutes>/<yyyy-MM-dd:HH-mm>/<id>.m3u8"""
        ch = self.channel(name)
        if not ch:
            return
        try:
            when = datetime.strptime(start, "%Y-%m-%d:%H-%M").replace(tzinfo=channels.ZONE).timestamp()
            length = int(minutes) * 60
        except ValueError:
            return self.send_error(400)
        now = time.time()
        if not ch["archive"] or when > now or when < now - channels.ARCHIVE_DAYS * 86400:
            return self.send_error(404)
        first = int(when // media.SEGMENT_SECONDS)
        last = int(min(when + length, now) // media.SEGMENT_SECONDS) - 1
        self.send(playlist(ch["id"], first, max(1, last - first + 1), vod=True), "application/vnd.apple.mpegurl")

    def send_file(self, path, content_type):
        if not path.exists():
            return self.send_error(404)
        data = path.read_bytes()
        self.send(data, content_type)

    def send(self, body, content_type):
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8089
    media.ensure(channels.CHANNELS)
    print(f"Demo provider with {len(MOVIES)} films, {len(SERIES)} series and {len(channels.CHANNELS)} live channels on port {port}. Stop with Ctrl-C.", flush=True)
    ThreadingHTTPServer(("", port), Handler).serve_forever()
