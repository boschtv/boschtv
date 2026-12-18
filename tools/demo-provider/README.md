# Demo provider

A stand-in IPTV provider for trying BoschTV (the Android app and the web app) without a subscription, and for tests and screenshots. It speaks the Xtream Codes API and serves only content made here or freely licensed.

- Films and one series from `catalog.json` (Blender Studio, Creative Commons, public domain).
- Nine generated live channels with a programme guide and catch-up.

Python 3 standard library and ffmpeg (with libx264) only.

## Run it

    tools/demo-provider/serve.py            # port 8089
    tools/demo-provider/serve.py 8189       # another port

The first start builds the test video into `tools/demo-provider/.cache/` (about 190 MB, a minute or so; git-ignored). Later starts are instant. Delete `.cache/` to rebuild.

Log in with:

| Where | Server address |
| --- | --- |
| Android emulator | `http://10.0.2.2:8089` |
| A TV or phone on your network | `http://<your computer's address>:8089` |
| Web app in a browser on this computer | `http://127.0.0.1:8089` |

Any username and any password work. The account has one connection and the server time zone is Europe/Amsterdam.

## Live channels

The pictures are made by ffmpeg (test patterns, a fractal, colour bars). Each shows the channel name and a clock in the top left corner, and plays a tone. The clock is the position in the 60-second loop, not the time of day. Video is H.264 + AAC, 25 fps, a keyframe every 2 seconds, 1280x720 (the SD copy is 640x360). All channels are categories Entertainment, News, Sport, Films, Kids or Documentary.

| Id | Name | What it does |
| --- | --- | --- |
| 2001 | Signal One HD | Works. News. Catch-up for 3 days. |
| 2002 | Signal One SD | A lower quality copy of 2001 (same guide id, same name apart from HD/SD). The app groups the two. Catch-up. |
| 2003 | Fractal Sport | Works. Football and other sport. Catch-up. |
| 2004 | Bars Kids | Works. Children's programmes. No catch-up. |
| 2005 | Plasma Film | Works. Films. No catch-up. |
| 2006 | Triangle Docu | Works. Documentaries. Catch-up. |
| 2007 | Lost Signal | Listed, but every stream address answers 404. |
| 2008 | Stall Channel | Plays for 10 seconds, then stops sending without closing the connection. The HLS playlist stops moving after 10 seconds. |
| 2009 | Single Line | Allows one connection. A second .ts connection, or the playlist while a .ts is open, answers 403. |

## What it answers

Same shapes as real providers, so no client needs a special case.

| Address | Answer |
| --- | --- |
| `/player_api.php?username=u&password=p` | Account info |
| `...&action=get_live_categories` | Six categories |
| `...&action=get_live_streams[&category_id=3]` | The channels: `stream_id`, `name`, `stream_icon`, `epg_channel_id`, `tv_archive`, `tv_archive_duration`, `category_id` |
| `...&action=get_short_epg&stream_id=2003&limit=4` | Now and next (title and description in base64, as Xtream does) |
| `...&action=get_simple_data_table&stream_id=2003` | Every programme of the channel |
| `/xmltv.php?username=u&password=p` | XMLTV guide for all channels |
| `/live/u/p/2001.ts` | Endless MPEG-TS |
| `/live/u/p/2001.m3u8` | Live HLS, a sliding window of 8 pieces of 2 seconds |
| `/timeshift/u/p/<minutes>/<yyyy-MM-dd:HH-mm>/2001.m3u8` | Catch-up as a finished (VOD) playlist; the start time is in Europe/Amsterdam. 404 if the channel has no archive, or the start is older than 3 days or in the future. The old `/streaming/timeshift.php?stream=&start=&duration=` form works too. |
| `/logo/2001.png` | A generated channel logo |

The guide runs from three days back to the end of tomorrow, worked out from the clock, so there is always a programme on now: news, talk, documentaries, films, children's shows, sport and football (made-up clubs). The same day always gives the same schedule. Programmes and descriptions are invented.

## How the video is served

Each channel has one prepared 60-second loop, cut into thirty pieces of 2 seconds. Live HLS and catch-up number the pieces by the clock and play them in order, marking each wrap of the loop as a discontinuity. The .ts stream runs `ffmpeg -re -stream_loop -1 -c copy` on the loop for each viewer: it only copies packets, so it costs about 1% of a core. Nothing is encoded while people watch.

Because a loop repeats, catch-up shows the same pictures whatever start time you ask for.

## Self-test

    tools/demo-provider/selftest.sh             # about 45 seconds
    LONG=1 tools/demo-provider/selftest.sh      # also 70 seconds across the loop's wrap

It starts the server on a free port, checks every endpoint with curl (including that a .ts stream keeps delivering for 15 seconds and that ffprobe reads it) and stops the server again. It prints one line per check and exits with the number of failures.
