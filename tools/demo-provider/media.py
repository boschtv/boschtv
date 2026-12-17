"""Builds the demo channels' test video, HLS segments and logos with ffmpeg.

Each channel gets one prepared 60-second loop (H.264 + AAC, a keyframe every 2 seconds), cut into thirty
2-second pieces. The server then replays the loop for ever, so no encoding happens while people watch.
The channel name and a clock are burnt in: ffmpeg here has no text filter, so the letters are drawn by
the small bitmap font below and laid over the picture.
"""
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

LOOP_SECONDS = 60
SEGMENT_SECONDS = 2
SEGMENTS = LOOP_SECONDS // SEGMENT_SECONDS
CACHE = Path(__file__).parent / ".cache"
VERSION = "1"   # bump to rebuild everything after changing how the media is made

# A 5x7 bitmap font: capitals, digits and a little punctuation. "#" is a lit dot.
_FONT = {
    "A": [" ### ", "#   #", "#   #", "#####", "#   #", "#   #", "#   #"],
    "B": ["#### ", "#   #", "#   #", "#### ", "#   #", "#   #", "#### "],
    "C": [" ####", "#    ", "#    ", "#    ", "#    ", "#    ", " ####"],
    "D": ["#### ", "#   #", "#   #", "#   #", "#   #", "#   #", "#### "],
    "E": ["#####", "#    ", "#    ", "#### ", "#    ", "#    ", "#####"],
    "F": ["#####", "#    ", "#    ", "#### ", "#    ", "#    ", "#    "],
    "G": [" ####", "#    ", "#    ", "# ###", "#   #", "#   #", " ####"],
    "H": ["#   #", "#   #", "#   #", "#####", "#   #", "#   #", "#   #"],
    "I": ["#####", "  #  ", "  #  ", "  #  ", "  #  ", "  #  ", "#####"],
    "J": ["  ###", "   # ", "   # ", "   # ", "   # ", "#  # ", " ##  "],
    "K": ["#   #", "#  # ", "# #  ", "##   ", "# #  ", "#  # ", "#   #"],
    "L": ["#    ", "#    ", "#    ", "#    ", "#    ", "#    ", "#####"],
    "M": ["#   #", "## ##", "# # #", "# # #", "#   #", "#   #", "#   #"],
    "N": ["#   #", "##  #", "# # #", "#  ##", "#   #", "#   #", "#   #"],
    "O": [" ### ", "#   #", "#   #", "#   #", "#   #", "#   #", " ### "],
    "P": ["#### ", "#   #", "#   #", "#### ", "#    ", "#    ", "#    "],
    "Q": [" ### ", "#   #", "#   #", "#   #", "# # #", "#  # ", " ## #"],
    "R": ["#### ", "#   #", "#   #", "#### ", "# #  ", "#  # ", "#   #"],
    "S": [" ####", "#    ", "#    ", " ### ", "    #", "    #", "#### "],
    "T": ["#####", "  #  ", "  #  ", "  #  ", "  #  ", "  #  ", "  #  "],
    "U": ["#   #", "#   #", "#   #", "#   #", "#   #", "#   #", " ### "],
    "V": ["#   #", "#   #", "#   #", "#   #", "#   #", " # # ", "  #  "],
    "W": ["#   #", "#   #", "#   #", "# # #", "# # #", "## ##", "#   #"],
    "X": ["#   #", "#   #", " # # ", "  #  ", " # # ", "#   #", "#   #"],
    "Y": ["#   #", "#   #", " # # ", "  #  ", "  #  ", "  #  ", "  #  "],
    "Z": ["#####", "    #", "   # ", "  #  ", " #   ", "#    ", "#####"],
    "0": [" ### ", "#   #", "#  ##", "# # #", "##  #", "#   #", " ### "],
    "1": ["  #  ", " ##  ", "  #  ", "  #  ", "  #  ", "  #  ", " ### "],
    "2": [" ### ", "#   #", "    #", "   # ", "  #  ", " #   ", "#####"],
    "3": ["#### ", "    #", "    #", " ### ", "    #", "    #", "#### "],
    "4": ["   # ", "  ## ", " # # ", "#  # ", "#####", "   # ", "   # "],
    "5": ["#####", "#    ", "#### ", "    #", "    #", "#   #", " ### "],
    "6": [" ### ", "#    ", "#    ", "#### ", "#   #", "#   #", " ### "],
    "7": ["#####", "    #", "   # ", "  #  ", " #   ", " #   ", " #   "],
    "8": [" ### ", "#   #", "#   #", " ### ", "#   #", "#   #", " ### "],
    "9": [" ### ", "#   #", "#   #", " ####", "    #", "    #", " ### "],
    ":": ["     ", "  #  ", "  #  ", "     ", "  #  ", "  #  ", "     "],
    "-": ["     ", "     ", "     ", "#####", "     ", "     ", "     "],
    ".": ["     ", "     ", "     ", "     ", "     ", " ##  ", " ##  "],
    " ": ["     "] * 7,
}


class Canvas:
    """A flat RGB picture you can write capital letters on."""

    def __init__(self, w, h, bg):
        self.w, self.h = w, h
        self.px = bytearray(bytes(bg) * (w * h))

    def text(self, x, y, s, k, fg):
        """Draws [s] with the top-left corner at x,y; every font dot is a k-by-k square."""
        dot = bytes(fg) * k
        for i, ch in enumerate(s.upper()):
            rows = _FONT.get(ch, _FONT[" "])
            gx = x + i * 6 * k
            for r, line in enumerate(rows):
                for c, bit in enumerate(line):
                    if bit != "#":
                        continue
                    for dy in range(k):
                        o = ((y + r * k + dy) * self.w + gx + c * k) * 3
                        self.px[o:o + 3 * k] = dot

    def png(self, out):
        subprocess.run(
            ["ffmpeg", "-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{self.w}x{self.h}",
             "-i", "pipe:0", "-frames:v", "1", str(out)], input=bytes(self.px), check=True)


def text_width(s, k):
    return len(s) * 6 * k - k


def make_logo(name, colour, out):
    initials = "".join(w[0] for w in name.split()[:2])
    c = Canvas(256, 256, colour)
    k = 14
    c.text((256 - text_width(initials, k)) // 2, (256 - 7 * k) // 2, initials, k, (255, 255, 255))
    c.png(out)


def _label_frames(label, k):
    """One picture per second of the loop: the channel name above the loop's clock (minutes:seconds)."""
    w = text_width(label, k) + 4 * k
    w = max(w, text_width("00:00", 2 * k) + 4 * k)
    h = 7 * k + 2 * k + 7 * 2 * k + 4 * k
    for sec in range(LOOP_SECONDS):
        c = Canvas(w, h, (0, 0, 0))
        c.text(2 * k, 2 * k, label, k, (255, 214, 0))
        c.text(2 * k, 2 * k + 9 * k, f"{sec // 60:02d}:{sec % 60:02d}", 2 * k, (255, 255, 255))
        yield c.px
    return


def _label_size(label, k):
    w = max(text_width(label, k) + 4 * k, text_width("00:00", 2 * k) + 4 * k)
    return w, 7 * k + 2 * k + 7 * 2 * k + 4 * k


def build_loop(ch, folder):
    """Encodes the channel's 60-second loop and cuts it into 2-second pieces."""
    w, h = ch["size"]
    k = max(2, w // 160)
    lw, lh = _label_size(ch["label"], k)
    loop = folder / "loop.ts"
    src = ch["source"].format(size=f"{w}x{h}")
    cmd = [
        "ffmpeg", "-loglevel", "error", "-y",
        "-f", "lavfi", "-i", src,
        "-f", "lavfi", "-i", f"sine=frequency={ch['tone']}:sample_rate=48000",
        "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{lw}x{lh}", "-framerate", "1", "-i", "pipe:0",
        "-filter_complex", f"[0:v]format=yuv420p[v];[2:v]fps=25,format=yuv420p[t];[v][t]overlay={2 * k}:{2 * k}:format=yuv420[o]",
        "-map", "[o]", "-map", "1:a", "-t", str(LOOP_SECONDS), "-r", "25",
        "-c:v", "libx264", "-preset", "veryfast", "-profile:v", "main", "-b:v", ch["bitrate"], "-maxrate", ch["bitrate"],
        "-bufsize", "2M", "-g", "50", "-keyint_min", "50", "-sc_threshold", "0",
        "-c:a", "aac", "-b:a", "96k", "-ac", "2", "-ar", "48000",
        "-metadata", f"service_name={ch['label']}", "-f", "mpegts", str(loop),
    ]
    p = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    try:
        for frame in _label_frames(ch["label"], k):
            p.stdin.write(frame)
        p.stdin.close()
    except BrokenPipeError:
        pass
    if p.wait() != 0:
        raise RuntimeError(f"ffmpeg failed for {ch['label']}")
    subprocess.run(
        ["ffmpeg", "-loglevel", "error", "-y", "-i", str(loop), "-c", "copy", "-f", "segment",
         "-segment_time", str(SEGMENT_SECONDS), "-segment_format", "mpegts", "-reset_timestamps", "0",
         str(folder / "seg%02d.ts")], check=True)
    pieces = len(list(folder.glob("seg*.ts")))
    if pieces != SEGMENTS:
        raise RuntimeError(f"{ch['label']}: expected {SEGMENTS} pieces, got {pieces}")


def ensure(channels, log=print):
    """Builds whatever the cache lacks. The first run takes a minute or two."""
    jobs = []
    stamp = f"{VERSION}\n" + "\n".join(f"{c['id']}|{c['label']}|{c['source']}|{c['size']}|{c['bitrate']}|{c['tone']}" for c in channels if c.get("source"))
    if not (CACHE / "stamp").exists() or (CACHE / "stamp").read_text() != stamp:
        import shutil
        shutil.rmtree(CACHE, ignore_errors=True)
    CACHE.mkdir(exist_ok=True)
    (CACHE / "logos").mkdir(exist_ok=True)
    for c in channels:
        logo = CACHE / "logos" / f"{c['id']}.png"
        if not logo.exists():
            make_logo(c["label"], c["colour"], logo)
        if not c.get("source"):
            continue
        folder = CACHE / str(c["id"])
        if not (folder / "done").exists():
            jobs.append((c, folder))
    if jobs:
        log(f"Building test video for {len(jobs)} channels (first run only)...")

        def run(job):
            c, folder = job
            folder.mkdir(exist_ok=True)
            build_loop(c, folder)
            (folder / "done").write_text("ok")
            log(f"  built {c['label']}")

        with ThreadPoolExecutor(max_workers=4) as pool:
            list(pool.map(run, jobs))
    (CACHE / "stamp").write_text(stamp)


def segment_path(channel_id, index):
    return CACHE / str(channel_id) / f"seg{index % SEGMENTS:02d}.ts"


def loop_path(channel_id):
    return CACHE / str(channel_id) / "loop.ts"


def logo_path(channel_id):
    return CACHE / "logos" / f"{channel_id}.png"


if __name__ == "__main__":
    print("run serve.py instead", file=sys.stderr)
