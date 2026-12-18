# Proof results for webOS (hello page)

Date: 2026-12-17. Package: `nl.boschtv.tv_2.31.0_all.ipk`, built from `hello/` with `scripts/package.sh hello` (checked here). The
package is not kept in git: no package is, because a package of the app carries the build's keys. Make it again with that command.

## What ran where

- **webOS TV Simulators 6.0, 22 and 26** (`scripts/sim.sh hello <version>`): they start on this Apple Silicon Mac (22 and 26 are native arm64, 6.0 is x86_64 under Rosetta), open their windows and keep running with the hello page as the app (checked here: process alive, windows listed).
- **No screenshot and no test-button results from the Simulator.** This Mac's screen was locked during the run, so `screencapture` returned black or failed, and the Simulator's remote-debugging port (9222) accepted connections but never answered. Nothing below is a Simulator result.
- **Stand-in: headless Google Chrome 159** (not a webOS engine) loading `hello/index.html` from `file://`, the same origin type a packaged app has. Made with `node scripts/proof-chrome.mjs`. Screenshot: `proof/chrome-reference.png`. Raw data: `proof/chrome-reference-results.json`.

## What the buttons reported in Chrome (this is Chrome, not webOS)

| Test | Result |
|---|---|
| a provider http://127.0.0.1:8089 XHR | XHR status 0  in 12 ms |
| a provider http://127.0.0.1:8089 fetch | fetch FAILED: TypeError Failed to fetch in 16 ms |
| b TMDB https XHR | XHR status 401 {"status_code":7,"status_message":"Invalid API key: You must be grante in 151 ms |
| b TMDB https fetch | fetch status 401 {"status_code":7,"status_message":"Invalid API key: You must be grante in 253 ms |
| c localStorage | small write/read ok=true (v1797540874008), 512K-char write -> 524288 |
| c storage.estimate | quota 10240 MB, usage 0 MB |
| c IndexedDB 5 MB | wrote and read back 5242880 bytes, content ok=true in 37 ms |
| e tracks API | audioTracks missing, textTracks present, videoTracks missing, MediaSource yes, ManagedMediaSource no |
| d page content over video | video rect 420x236 at 602,422; element on top at overlay point = vover (see screenshot to confirm it is painted) |
| d video demo-provider film (http, redirect) | DID NOT PLAY 0x0 t=0.0s audioTracks=n/a textTracks=0 after 15200 ms |
| d video MP4 H.264+AAC, Range requests | PLAYS 1280x720 t=2.6s audioTracks=n/a textTracks=0 after 2801 ms |
| d video MP4 H.264+EAC3 5.1 | PLAYS 1280x720 t=2.8s audioTracks=n/a textTracks=0 after 2801 ms |
| d video HLS m3u8 | PLAYS 1280x720 t=2.7s audioTracks=n/a textTracks=0 after 2802 ms |
| d video MPEG-TS over http | DID NOT PLAY 0x0 t=0.0s audioTracks=n/a textTracks=0 error code 4 after 402 ms |

### canPlayType in Chrome (reference only)

```
probably   MSE yes   video/mp4; codecs="avc1.640028"    |    probably   MSE yes   video/mp4; codecs="hvc1.1.6.L120.90"
probably   MSE yes   video/mp4; codecs="hev1.1.6.L150.90"    |    probably   MSE yes   video/mp4; codecs="av01.0.08M.08"
no   MSE no   video/mp4; codecs="dvh1.05.06"    |    probably   MSE yes   video/webm; codecs="vp8"
probably   MSE yes   video/webm; codecs="vp9"    |    no   MSE yes   video/mp2t
no   MSE yes   video/mp2t; codecs="avc1.640028,mp4a.40.2"    |    maybe   MSE no   video/x-matroska
probably   MSE no   video/x-matroska; codecs="avc1.640028,mp4a.40.2"    |    maybe   MSE no   application/vnd.apple.mpegurl
maybe   MSE no   application/x-mpegURL    |    no   MSE no   application/dash+xml
probably   MSE yes   audio/mp4; codecs="mp4a.40.2"    |    probably   MSE yes   audio/mpeg
no   MSE no   audio/mp4; codecs="ac-3"    |    no   MSE no   audio/mp4; codecs="ec-3"
no   MSE no   audio/ac3    |    no   MSE no   audio/eac3
no   MSE no   audio/mp4; codecs="dtsc"    |    no   MSE no   audio/mp4; codecs="dtse"
no   MSE no   audio/mp4; codecs="dtsh"    |    probably   MSE yes   audio/webm; codecs="opus"
probably   MSE no   audio/ogg; codecs="vorbis"    |    probably   MSE no   audio/flac
```

## How to read this

- Provider XHR and fetch failed in Chrome because the demo provider sends no CORS headers and the page is another origin. A TV browser engine follows the same rule (docs: https://webostv.developer.lge.com/faq/how-to-solve-the-problem-if-cors-occurs). This is the biggest risk for the shared app, see README Network.
- The demo-provider film did not play because the provider running here redirected the film to an emulator-only address (`10.0.2.2:8090`) that this Mac cannot reach. The same file from `scripts/samples.sh` (MP4 with Range requests) played.
- Raw MPEG-TS failed in Chrome (error code 4). Chrome has no native TS player. LG's TV engine does play TS (docs), so this proves nothing for webOS. Re-run on the Simulator or a TV.
- `audioTracks` is missing in Chrome. webOS reports it differently, so check it on the Simulator or a TV.
- `file://` origin showed `origin file://`; storage and IndexedDB worked here, but the quota (10 GB) is Chrome's, not the TV's.

## To get the real numbers

Unlock the Mac screen, then `bash scripts/samples.sh` (second terminal), `bash scripts/sim.sh hello 22 ` and press the `0` key in the Simulator, or add `auto` as a launch parameter: `ares-launch -s 22 -sp <dir> build/app -p '{"auto":1}'`. Then `bash scripts/screenshot.sh proof/sim22.png`.
