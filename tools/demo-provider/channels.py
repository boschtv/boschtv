"""The demo provider's live channels and their programme guide.

The guide is worked out from the clock: every channel always has a programme on now, from three days
back (the catch-up window) to the end of tomorrow. The same day always gives the same schedule.
"""
import base64
import random
import time
from datetime import datetime, timedelta
from xml.sax.saxutils import escape, quoteattr
from zoneinfo import ZoneInfo

ZONE = ZoneInfo("Europe/Amsterdam")   # what the account info calls the server's time zone
ARCHIVE_DAYS = 3

CATEGORIES = {"1": "Entertainment", "2": "News", "3": "Sport", "4": "Films", "5": "Kids", "6": "Documentary"}

# "behaviour": ok | missing (404) | stalls (stops sending after 10 s) | single (one connection at a time).
# "source": the ffmpeg picture generator; none for a channel whose stream is never served.
CHANNELS = [
    dict(id=2001, label="Signal One HD", name="Signal One HD", epg="signal1.demo", cat="2", archive=True, behaviour="ok",
         source="testsrc2=size={size}:rate=25", size=(1280, 720), bitrate="2800k", tone=440, colour=(30, 90, 160),
         mix=["news", "news", "talk", "documentary", "film"]),
    dict(id=2002, label="Signal One SD", name="Signal One SD", epg="signal1.demo", cat="2", archive=True, behaviour="ok",
         source="testsrc2=size={size}:rate=25", size=(640, 360), bitrate="900k", tone=440, colour=(30, 90, 160),
         mix=["news", "news", "talk", "documentary", "film"]),
    dict(id=2003, label="Fractal Sport", name="Fractal Sport", epg="fractal.demo", cat="3", archive=True, behaviour="ok",
         source="mandelbrot=size={size}:rate=25", size=(1280, 720), bitrate="2800k", tone=523, colour=(20, 130, 70),
         mix=["football", "football", "sport", "sport", "talk"]),
    dict(id=2004, label="Bars Kids", name="Bars Kids", epg="bars.demo", cat="5", archive=False, behaviour="ok",
         source="smptebars=size={size}:rate=25", size=(1280, 720), bitrate="2000k", tone=587, colour=(200, 70, 120),
         mix=["kids", "kids", "kids", "film"]),
    dict(id=2005, label="Plasma Film", name="Plasma Film", epg="plasma.demo", cat="4", archive=False, behaviour="ok",
         source="gradients=size={size}:rate=25:speed=0.02", size=(1280, 720), bitrate="2800k", tone=659, colour=(120, 50, 150),
         mix=["film", "film", "film", "talk"]),
    dict(id=2006, label="Triangle Docu", name="Triangle Docu", epg="triangle.demo", cat="6", archive=True, behaviour="ok",
         source="sierpinski=size={size}:rate=25", size=(1280, 720), bitrate="2400k", tone=698, colour=(160, 100, 30),
         mix=["documentary", "documentary", "documentary", "news"]),
    dict(id=2007, label="Lost Signal", name="Lost Signal", epg="lost.demo", cat="1", archive=False, behaviour="missing",
         source=None, size=(1280, 720), bitrate="", tone=0, colour=(90, 90, 90), mix=["talk", "film"]),
    dict(id=2008, label="Stall Channel", name="Stall Channel", epg="stall.demo", cat="1", archive=False, behaviour="stalls",
         source="testsrc=size={size}:rate=25", size=(1280, 720), bitrate="2000k", tone=784, colour=(170, 40, 40),
         mix=["talk", "film", "documentary"]),
    dict(id=2009, label="Single Line", name="Single Line", epg="single.demo", cat="1", archive=False, behaviour="single",
         source="rgbtestsrc=size={size}:rate=25", size=(1280, 720), bitrate="2000k", tone=880, colour=(30, 140, 150),
         mix=["talk", "film", "documentary", "news"]),
]
BY_ID = {c["id"]: c for c in CHANNELS}

_CLUBS = ["Harbour FC", "Valley United", "Northgate", "Riverside Rovers", "Lakeside Athletic", "Hilltop Town", "Coastal City", "Meadow Park"]
_PLACES = ["Alder Bay", "Stonebridge", "Mill Creek", "Highmoor", "Fenwick", "Larkfield"]

# kind -> (category word the guide uses, [(title, description, minutes)])
_KINDS = {
    "news": ("News", [
        ("Evening News", "The day's main stories, with reports from around the country.", 30),
        ("Morning Headlines", "A quick look at what happened overnight and what to expect today.", 20),
        ("Weather Now", "The forecast for the coming days.", 10),
        ("News at Noon", "Headlines, traffic and weather at midday.", 30),
    ]),
    "talk": ("Talk", [
        ("The Late Hour", "Guests and conversation late in the evening.", 50),
        ("Kitchen Table", "Three guests talk about the week over coffee.", 45),
        ("Open Studio", "Viewers call in and the host answers.", 60),
    ]),
    "documentary": ("Documentary", [
        ("Rivers of the North", "Follows a river from its spring to the sea and the people who live along it.", 50),
        ("Inside the Workshop", "A look at how everyday things are made by hand.", 45),
        ("Night Sky", "What can be seen above the city on a clear night.", 55),
        ("Tracks and Trains", "The story of a small railway and the volunteers who keep it running.", 50),
    ]),
    "film": ("Film", [
        ("The Last Lighthouse", "A keeper and a stranded sailor wait out a storm.", 105),
        ("Summer in Fenwick", "A family comedy about a house that is far too small.", 95),
        ("Paper Moons", "Two friends build a rocket out of old newspapers.", 110),
        ("Midnight Express Line", "A night train, a missing ticket and a long ride home.", 100),
    ]),
    "kids": ("Children", [
        ("Bobbin the Robot", "Bobbin learns how to share his toys.", 15),
        ("Captain Crumb", "A pirate duck looks for the lost cookie island.", 20),
        ("Little Explorers", "Three friends find out where rain comes from.", 25),
        ("Pip and Pop", "Colours, shapes and songs for the youngest.", 10),
    ]),
    "sport": ("Sport", [
        ("Tennis: Open Final", "The final of the open, live from the centre court.", 150),
        ("Cycling: Stage {n}", "A hilly stage with a summit finish.", 180),
        ("Darts Night", "The best eight players of the season play for the title.", 120),
        ("Sports Weekly", "Results, interviews and the week ahead.", 45),
    ]),
    "football": ("Football", [
        ("Football: {a} - {b}", "League match, live. Round {n}.", 120),
        ("Football: {a} - {b}", "Cup tie, live from the home ground.", 135),
        ("Matchday Highlights", "Every goal from today's games.", 45),
        ("Pitch Side", "Analysis and talk about the weekend's matches.", 60),
    ]),
}


def _day_start(day):
    return datetime(day.year, day.month, day.day, tzinfo=ZONE)


def _fill_day(ch, day):
    """The programmes of one local day, from midnight to midnight, the same every time."""
    rng = random.Random(f"{ch['epg']}-{day.isoformat()}")
    t = _day_start(day)
    end = _day_start(day + timedelta(days=1))
    out = []
    while t < end:
        kind = rng.choice(ch["mix"])
        word, pool = _KINDS[kind]
        title, desc, minutes = rng.choice(pool)
        a, b = rng.sample(_CLUBS, 2)
        n = rng.randint(3, 34)
        title, desc = title.format(a=a, b=b, n=n), desc.format(a=a, b=b, n=n)
        stop = min(t + timedelta(minutes=minutes), end)
        out.append(dict(start=int(t.timestamp()), stop=int(stop.timestamp()), title=title, desc=desc,
                        cat=word, season=rng.randint(1, 4) if kind in ("news", "talk", "kids", "documentary") else None,
                        episode=rng.randint(1, 60) if kind in ("news", "talk", "kids", "documentary") else None,
                        year=rng.randint(1998, 2025) if kind == "film" else None, place=rng.choice(_PLACES)))
        t = stop
    return out


_cache = {}


def programmes(ch, now=None):
    """Every programme from the start of the day [ARCHIVE_DAYS] ago to the end of tomorrow."""
    now = now or time.time()
    today = datetime.fromtimestamp(now, ZONE).date()
    out = []
    for d in range(-ARCHIVE_DAYS, 2):
        day = today + timedelta(days=d)
        key = (ch["epg"], day)
        if key not in _cache:
            if len(_cache) > 200:
                _cache.clear()
            _cache[key] = _fill_day(ch, day)
        out += _cache[key]
    return out


def _stamp(ts):
    t = datetime.fromtimestamp(ts, ZONE)
    return t.strftime("%Y%m%d%H%M%S ") + t.strftime("%z")


def xmltv(base):
    """The whole guide for all channels, as one XMLTV file."""
    now = time.time()
    out = ['<?xml version="1.0" encoding="UTF-8"?>', '<tv generator-info-name="boschtv demo provider">']
    seen = set()
    for ch in CHANNELS:
        if ch["epg"] in seen:
            continue
        seen.add(ch["epg"])
        name = ch["name"].rsplit(" ", 1)[0] if ch["name"].endswith((" HD", " SD")) else ch["name"]
        out.append(f'<channel id={quoteattr(ch["epg"])}><display-name>{escape(name)}</display-name>'
                   f'<icon src={quoteattr(f"{base}/logo/{ch["id"]}.png")}/></channel>')
    seen.clear()
    for ch in CHANNELS:
        if ch["epg"] in seen:
            continue
        seen.add(ch["epg"])
        for p in programmes(ch, now):
            parts = [f'<programme start="{_stamp(p["start"])}" stop="{_stamp(p["stop"])}" channel={quoteattr(ch["epg"])}>',
                     f'<title lang="en">{escape(p["title"])}</title>', f'<desc lang="en">{escape(p["desc"])}</desc>',
                     f'<category lang="en">{escape(p["cat"])}</category>']
            if p["year"]:
                parts.append(f'<date>{p["year"]}</date>')
            if p["episode"]:
                parts.append(f'<episode-num system="xmltv_ns">{p["season"] - 1}.{p["episode"] - 1}.</episode-num>')
            parts.append("</programme>")
            out.append("".join(parts))
    out.append("</tv>")
    return "\n".join(out).encode()


def _b64(s):
    return base64.b64encode(s.encode()).decode()


def _listing(ch, p, now):
    start, stop = p["start"], p["stop"]
    return {
        "id": str(start), "epg_id": "1", "title": _b64(p["title"]), "lang": "en",
        "start": datetime.fromtimestamp(start, ZONE).strftime("%Y-%m-%d %H:%M:%S"),
        "end": datetime.fromtimestamp(stop, ZONE).strftime("%Y-%m-%d %H:%M:%S"),
        "description": _b64(p["desc"]), "channel_id": ch["epg"],
        "start_timestamp": str(start), "stop_timestamp": str(stop),
        "now_playing": 1 if start <= now < stop else 0,
        "has_archive": 1 if ch["archive"] and stop <= now and start >= now - ARCHIVE_DAYS * 86400 else 0,
    }


def short_epg(ch, limit=4):
    """What is on now and next (get_short_epg)."""
    now = time.time()
    upcoming = [p for p in programmes(ch, now) if p["stop"] > now][:limit]
    return {"epg_listings": [_listing(ch, p, now) for p in upcoming]}


def full_epg(ch):
    """Everything the guide has for the channel (get_simple_data_table)."""
    now = time.time()
    return {"epg_listings": [_listing(ch, p, now) for p in programmes(ch, now)]}


def live_streams(base, category=None):
    now = int(time.time())
    out = []
    for n, ch in enumerate(CHANNELS):
        if category and ch["cat"] != category:
            continue
        out.append({
            "num": n + 1, "name": ch["name"], "stream_type": "live", "stream_id": ch["id"],
            "stream_icon": f"{base}/logo/{ch['id']}.png", "epg_channel_id": ch["epg"], "added": str(now - 30 * 86400),
            "category_id": ch["cat"], "category_ids": [int(ch["cat"])], "custom_sid": "", "tv_archive": 1 if ch["archive"] else 0,
            "direct_source": "", "tv_archive_duration": ARCHIVE_DAYS if ch["archive"] else 0,
        })
    return out
