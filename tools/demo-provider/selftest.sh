#!/usr/bin/env bash
# Starts the demo provider on a free port and checks every live endpoint with curl and ffprobe.
#   tools/demo-provider/selftest.sh            about 40 seconds (more on the very first run, which builds the video)
#   LONG=1 tools/demo-provider/selftest.sh     also reads a stream for 70 seconds, across the loop's wrap
set -u
cd "$(dirname "$0")"
PORT=$(python3 -c 'import socket; s = socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1])')
B="http://127.0.0.1:$PORT"
WORK=$(mktemp -d)
FAILS=0
ok()   { echo "  ok    $1"; }
fail() { echo "  FAIL  $1"; FAILS=$((FAILS + 1)); }
check() { if [ "$2" = "$3" ]; then ok "$1"; else fail "$1 (wanted $3, got $2)"; fi; }
probe() { ffprobe -v error "$@" | awk 'NF && !seen[$0]++' | tr '\n' ' ' | sed 's/ $//'; }
code() { curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$@"; }

python3 serve.py "$PORT" > "$WORK/server.log" 2>&1 &
SERVER=$!
cleanup() { kill "$SERVER" 2>/dev/null; wait "$SERVER" 2>/dev/null; rm -rf "$WORK"; }
trap cleanup EXIT

echo "Starting on port $PORT (the first run builds the test video, about a minute)..."
for _ in $(seq 1 600); do
  curl -s -o /dev/null "$B/player_api.php" && break
  kill -0 "$SERVER" 2>/dev/null || { echo "server stopped:"; cat "$WORK/server.log"; exit 1; }
  sleep 0.5
done

echo "Channels and guide"
API="$B/player_api.php?username=demo&password=demo"
check "login answers auth 1" "$(curl -s "$API" | python3 -c 'import json,sys; print(json.load(sys.stdin)["user_info"]["auth"])')" 1
check "live categories" "$(curl -s "$API&action=get_live_categories" | python3 -c 'import json,sys; print(len(json.load(sys.stdin)))')" 6
curl -s "$API&action=get_live_streams" > "$WORK/streams.json"
check "nine live streams" "$(python3 -c 'import json,sys; print(len(json.load(open(sys.argv[1]))))' "$WORK/streams.json")" 9
check "archive flags and logo address" "$(python3 - "$WORK/streams.json" <<'PY'
import json, sys
s = json.load(open(sys.argv[1]))
a = [c for c in s if c["tv_archive"] == 1]
print(len(a) > 0 and all(c["tv_archive_duration"] == 3 for c in a) and all(c["stream_icon"].endswith(".png") and c["epg_channel_id"] for c in s))
PY
)" True
check "two copies share one guide id" "$(python3 - "$WORK/streams.json" <<'PY'
import json, sys
s = {c["stream_id"]: c for c in json.load(open(sys.argv[1]))}
print(s[2001]["epg_channel_id"] == s[2002]["epg_channel_id"] and s[2001]["name"] != s[2002]["name"])
PY
)" True
check "logo is a png" "$(curl -s "$B/logo/2001.png" | head -c 4 | tail -c 3)" PNG
check "short guide: now and next" "$(curl -s "$API&action=get_short_epg&stream_id=2003&limit=2" | python3 -c '
import json,sys,time
l = json.load(sys.stdin)["epg_listings"]
print(len(l) == 2 and l[0]["now_playing"] == 1 and int(l[0]["start_timestamp"]) <= time.time() < int(l[0]["stop_timestamp"]) and l[1]["now_playing"] == 0)')" True
check "full guide covers three days back to tomorrow" "$(curl -s "$API&action=get_simple_data_table&stream_id=2001" | python3 -c '
import json,sys,time
l = json.load(sys.stdin)["epg_listings"]
print(int(l[0]["start_timestamp"]) < time.time() - 2.5 * 86400 and int(l[-1]["stop_timestamp"]) > time.time() + 3600)')" True
curl -s "$B/xmltv.php?username=demo&password=demo" > "$WORK/guide.xml"
check "xmltv has a programme on now for every channel" "$(python3 - "$WORK/guide.xml" <<'PY'
import sys, time, json
import xml.etree.ElementTree as ET
from datetime import datetime
root = ET.parse(sys.argv[1]).getroot()
now = time.time()
on = {}
kinds = set()
for p in root.iter("programme"):
    f = "%Y%m%d%H%M%S %z"
    if datetime.strptime(p.get("start"), f).timestamp() <= now < datetime.strptime(p.get("stop"), f).timestamp():
        on[p.get("channel")] = p.findtext("title")
    kinds.add(p.findtext("category"))
chans = {c.get("id") for c in root.iter("channel")}
print(len(chans) == 8 and set(on) == chans and {"Sport", "Film", "News", "Children", "Documentary"} <= kinds)
PY
)" True

echo "HLS and catch-up"
curl -s "$B/live/demo/demo/2001.m3u8" > "$WORK/live.m3u8"
check "live playlist" "$(head -1 "$WORK/live.m3u8")" "#EXTM3U"
check "live playlist has no end tag (it slides)" "$(grep -c ENDLIST "$WORK/live.m3u8")" 0
PIECE=$(grep '^/hls/' "$WORK/live.m3u8" | tail -1)
curl -s -o "$WORK/piece.ts" "$B$PIECE"
check "live piece decodes as H.264 720p" "$(probe -select_streams v:0 -show_entries stream=codec_name,height -of csv=p=0 "$WORK/piece.ts")" "h264,720"
check "live playlist read by ffprobe" "$(probe -select_streams a:0 -show_entries stream=codec_name -of csv=p=0 "$B/live/demo/demo/2001.m3u8")" aac
START=$(TZ=Europe/Amsterdam date -v-3H +%Y-%m-%d:%H-%M 2>/dev/null || TZ=Europe/Amsterdam date -d '3 hours ago' +%Y-%m-%d:%H-%M)
curl -s "$B/timeshift/demo/demo/30/$START/2001.m3u8" > "$WORK/cu.m3u8"
check "catch-up playlist is VOD and 30 minutes long" "$(grep -c EXTINF "$WORK/cu.m3u8") $(grep -c ENDLIST "$WORK/cu.m3u8")" "900 1"
check "catch-up read by ffprobe" "$(probe -select_streams v:0 -show_entries stream=height -of csv=p=0 "$B/timeshift/demo/demo/2/$START/2001.m3u8")" 720
check "catch-up on a channel without archive" "$(code "$B/timeshift/demo/demo/30/$START/2004.m3u8")" 404
check "catch-up older than three days" "$(code "$B/timeshift/demo/demo/30/2020-01-01:10-00/2001.m3u8")" 404
check "catch-up in the future" "$(code "$B/timeshift/demo/demo/30/2099-01-01:10-00/2001.m3u8")" 404

echo "Endless MPEG-TS (15 seconds)"
curl -s --max-time 15 -o "$WORK/live.ts" "$B/live/demo/demo/2001.ts" ; check "ts keeps streaming until stopped (curl timed out)" "$?" 28
SIZE=$(wc -c < "$WORK/live.ts")
[ "$SIZE" -gt 3500000 ] && ok "15 s of ts delivered $SIZE bytes" || fail "ts delivered only $SIZE bytes in 15 s"
check "ffprobe reads the ts" "$(probe -show_entries stream=codec_name,width,height,r_frame_rate -of csv=p=0 "$WORK/live.ts")" "h264,1280,720,25/1 aac,0/0"
check "ts copies: the SD one is smaller" "$(curl -s --max-time 3 "$B/live/demo/demo/2002.ts" | wc -c | awk '{print ($1 > 100000 && $1 < 700000) ? "yes" : "no"}')" yes

echo "Channels that misbehave"
check "missing channel: ts" "$(code "$B/live/demo/demo/2007.ts")" 404
check "missing channel: m3u8" "$(code "$B/live/demo/demo/2007.m3u8")" 404
curl -s --max-time 12 -o "$WORK/stall12.ts" "$B/live/demo/demo/2008.ts" &
P1=$!
curl -s --max-time 17 -o "$WORK/stall17.ts" "$B/live/demo/demo/2008.ts" &
P2=$!
curl -s --max-time 8 -o "$WORK/single1.ts" "$B/live/demo/demo/2009.ts" &
P3=$!
sleep 2
check "single-connection channel: second at once" "$(code "$B/live/demo/demo/2009.ts")" 403
check "single-connection channel: playlist while ts open" "$(code "$B/live/demo/demo/2009.m3u8")" 403
wait $P3
sleep 1
check "single-connection channel: free again after the first left" "$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "$B/live/demo/demo/2009.ts")" 200
wait $P1 $P2
A=$(wc -c < "$WORK/stall12.ts"); Z=$(wc -c < "$WORK/stall17.ts")
[ "$A" -gt 500000 ] && [ $((Z - A)) -lt 300000 ] && ok "stalling channel: $A bytes by 12 s, $Z by 17 s (silent after 10 s)" || fail "stalling channel sent $A bytes by 12 s and $Z by 17 s"

if [ "${LONG:-}" = 1 ]; then
  echo "Across the loop's wrap (70 seconds)"
  curl -s --max-time 70 -o "$WORK/long.ts" "$B/live/demo/demo/2003.ts"
  check "timestamps keep rising for 64+ seconds" "$(ffprobe -v error -show_entries packet=stream_index,dts_time -of csv=p=0 "$WORK/long.ts" | python3 -c '
import sys
last = {}; bad = 0
for line in sys.stdin:
    s, d = line.strip().split(",")[:2]
    if d == "N/A": continue
    d = float(d)
    if s in last and d <= last[s]: bad += 1
    last[s] = d
print(bad == 0 and max(last.values()) - min(last.values()) >= 0 and max(last.values()) > 64)')" True
fi

echo
[ "$FAILS" = 0 ] && echo "All checks passed." || echo "$FAILS check(s) failed."
exit "$FAILS"
