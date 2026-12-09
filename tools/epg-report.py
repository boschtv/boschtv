#!/usr/bin/env python3
"""
How good an IPTV provider's programme guide is, for every live channel it lists.

    python3 -I tools/epg-report.py

Asks for server, username and password (never written anywhere), downloads the channel list and the
provider's XMLTV guide, and prints: how many channels have a guide, how far ahead, how much of it has a
category, description, episode number and picture, the categories used, and per channel group how much
is covered. For channels without a guide it checks the free Dutch guide from epgshare01 as a fallback.
Only counts and channel names are printed.
"""
import collections, datetime, getpass, gzip, io, json, os, re, ssl, sys, time, unicodedata, urllib.parse, urllib.request
import xml.etree.ElementTree as ET

UA = {"User-Agent": "BoschTV-epg-report"}
FALLBACK = "https://epgshare01.online/epgshare01/epg_ripper_NL1.xml.gz"


# Homebrew's Python has no certificate store of its own: use the system's.
CTX = ssl.create_default_context(cafile="/etc/ssl/cert.pem" if os.path.exists("/etc/ssl/cert.pem") else None)


def get(url, timeout=300):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout, context=CTX) as r:
        data = r.read()
    return gzip.decompress(data) if data[:2] == b"\x1f\x8b" else data


QUALITY = re.compile(r"\b(8k|4k|uhd|2160p?|fhd|full ?hd|1080[pi]?|hd|720p?|sd|576[pi]?|hevc|h\.?26[45]|x265|50 ?fps|60 ?fps|raw|hdr|backup|bk)\b")
TAG = re.compile(r"^\s*(?:[┃|\[(][^┃|\])]{1,14}[┃|\])]|[A-Z]{2,5}\s*(?:[:|┃\-]|\s(?=\S)))\s*")


def key(name):
    """One spelling for every copy of a channel: 'NL: NPO 1 FHD', 'NPO1 ᴴᴰ' -> 'npo1'."""
    s = unicodedata.normalize("NFKD", name)
    s = "".join(c for c in s if not unicodedata.combining(c))
    s = TAG.sub("", s).lower().replace("+", " plus ")
    s = QUALITY.sub(" ", s)
    s = re.sub(r"[(\[]\s*b\s*[)\]]", " ", s)
    return re.sub(r"[^a-z0-9]+", "", s)


def ts(s):
    s = s.strip()
    t = datetime.datetime.strptime(s[:14], "%Y%m%d%H%M%S")
    off = s[14:].strip()
    if re.fullmatch(r"[+-]\d{4}", off):
        sign = 1 if off[0] == "+" else -1
        t -= sign * datetime.timedelta(hours=int(off[1:3]), minutes=int(off[3:5]))
    return t.replace(tzinfo=datetime.timezone.utc).timestamp()


def read_guide(raw):
    """Per guide channel id (lower case): programmes as (start, stop, has_desc, has_cat, has_ep, has_icon), plus categories and display names."""
    progs = collections.defaultdict(list)
    cats = collections.Counter()
    names = {}
    for _, el in ET.iterparse(io.BytesIO(raw), events=("end",)):
        if el.tag == "channel":
            n = el.findtext("display-name")
            if n: names[el.get("id", "").lower()] = n
            el.clear()
        elif el.tag == "programme":
            try:
                start, stop = ts(el.get("start", "")), ts(el.get("stop", ""))
            except ValueError:
                el.clear(); continue
            cs = [c.text for c in el.findall("category") if c.text]
            cats.update(cs)
            progs[el.get("channel", "").lower()].append((start, stop, bool(el.findtext("desc")), bool(cs),
                                                         el.find("episode-num") is not None, el.find("icon") is not None))
            el.clear()
    return progs, cats, names


def main():
    server = input("Server (e.g. http://example.com:8080): ").strip().rstrip("/")
    user = input("Username: ").strip()
    pw = getpass.getpass("Password: ")
    q = urllib.parse.urlencode({"username": user, "password": pw})
    print("\nFetching channel list…", file=sys.stderr)
    cats = {c["category_id"]: c["category_name"] for c in json.loads(get(f"{server}/player_api.php?{q}&action=get_live_categories"))}
    streams = json.loads(get(f"{server}/player_api.php?{q}&action=get_live_streams"))
    print(f"Fetching the provider's guide (xmltv.php)…", file=sys.stderr)
    t0 = time.time()
    raw = get(f"{server}/xmltv.php?{q}", timeout=900)
    print(f"  {len(raw) / 1e6:.1f} MB in {time.time() - t0:.0f} s", file=sys.stderr)
    progs, catcount, _ = read_guide(raw)
    del raw

    now = time.time()
    all_p = [p for ps in progs.values() for p in ps]
    print("\n=== Provider guide ===")
    print(f"guide channels with programmes: {len(progs)}   programmes: {len(all_p)}")
    if all_p:
        last = max(p[1] for p in all_p)
        print(f"reaches until: {datetime.datetime.fromtimestamp(last):%a %d %b %H:%M}  ({(last - now) / 86400:.1f} days ahead)")
        for i, what in enumerate(["description", "category", "episode number", "picture"], start=2):
            print(f"  with {what:<15} {100 * sum(p[i] for p in all_p) / len(all_p):5.1f}%")
        print("top categories:", ", ".join(f"{c} ({n})" for c, n in catcount.most_common(25)) or "none")

    def coverage(epg):
        ps = progs.get((epg or "").lower(), [])
        ahead = max((p[1] for p in ps), default=0) - now
        return ps, ahead

    print("\n=== Your channels ===")
    merged = collections.defaultdict(list)
    for s in streams:
        merged[(cats.get(str(s.get("category_id")), "?").split()[0][:6], key(s.get("name") or ""))].append(s)
    with_id = [s for s in streams if (s.get("epg_channel_id") or "").strip()]
    covered = [s for s in streams if coverage(s.get("epg_channel_id"))[0]]
    day2 = [s for s in streams if coverage(s.get("epg_channel_id"))[1] > 36 * 3600]
    # A channel counts as covered when any of its copies has a guide (the app borrows it).
    m_cov = sum(1 for copies in merged.values() if any(coverage(c.get("epg_channel_id"))[0] for c in copies))
    print(f"streams listed: {len(streams)}   as channels after merging copies: {len(merged)}")
    print(f"streams with a guide id: {len(with_id)}   with programmes in the guide: {len(covered)}   reaching past tomorrow: {len(day2)}")
    print(f"merged channels with a guide (from any copy): {m_cov} of {len(merged)} ({100 * m_cov / max(1, len(merged)):.0f}%)")

    print("\n=== Per group (largest 40) ===")
    groups = collections.defaultdict(list)
    for s in streams: groups[cats.get(str(s.get("category_id")), "?")].append(s)
    print(f"{'group':<38} {'streams':>7} {'guide':>6} {'days':>5}")
    for g, ss in sorted(groups.items(), key=lambda kv: -len(kv[1]))[:40]:
        cov = [coverage(s.get("epg_channel_id")) for s in ss]
        n = sum(1 for ps, _ in cov if ps)
        days = max((a for _, a in cov), default=0) / 86400
        print(f"{g[:38]:<38} {len(ss):>7} {100 * n / len(ss):>5.0f}% {max(days, 0):>5.1f}")

    missing = sorted({copies[0].get("name", "") for copies in merged.values()
                      if not any(coverage(c.get("epg_channel_id"))[0] for c in copies)})
    print(f"\n=== Channels without any guide: {len(missing)} ===")
    print(", ".join(missing[:80]) + (" …" if len(missing) > 80 else ""))

    print("\nChecking the free Dutch guide (epgshare01) for those…", file=sys.stderr)
    try:
        fprogs, fcats, fnames = read_guide(get(FALLBACK))
        fkeys = {key(n): cid for cid, n in fnames.items() if fprogs.get(cid)}
        fkeys.update({key(cid.replace(".", " ").removesuffix(" nl")): cid for cid in fprogs})
        found = [m for m in missing if key(m) in fkeys]
        fl = [p for ps in fprogs.values() for p in ps]
        print("\n=== Free Dutch guide (epgshare01 NL1) ===")
        print(f"channels: {len(fprogs)}   reaches {(max(p[1] for p in fl) - now) / 86400:.1f} days ahead   "
              f"with category {100 * sum(p[3] for p in fl) / len(fl):.0f}%   with picture {100 * sum(p[5] for p in fl) / len(fl):.0f}%")
        print(f"of your channels without a guide, it has: {len(found)}")
        print(", ".join(found[:60]))
    except Exception as e:  # the fallback is optional
        print(f"(free guide not reachable: {e})")


if __name__ == "__main__":
    main()
