# Proof results (Tizen)

Package built here: `BoschTV-tizen-2.31.0.wgt` (from `hello/`, signed with the local author profile). Built with `scripts/package.sh`. The `unzip -l` shows author-signature.xml, signature1.xml, config.xml, icon.png, index.html.

## Samsung TV Simulator: did NOT run the app
- The simulator is NW.js 137 (x86_64) from Tizen Studio. It starts on this Apple Silicon Mac through Rosetta 2 and opens its debugging port.
- Its shell never leaves the loading spinner. The page throws `TypeError: Cannot read properties of undefined (reading 'id')` in `getCurrentDevice` (ripple.js). It happens with the app arguments (`--file` as a folder or as a .wgt) and also with no arguments at all.
- So there is no simulator screenshot and no `webapis.avplay` check from the simulator. `scripts/run-simulator.sh` is kept for a Mac or Linux PC where it may work.

## Fallback: the same hello page in desktop Chrome 159 (headless, 1920x1080, web security off)
Run with `scripts/run-chrome-fallback.sh`. Screenshot: `proof/chrome.png`. Full log: `proof/chrome-log.txt`.
This is NOT a Samsung engine. It shows only that the test page works. Web security is off on purpose, as it is in the simulator, so the (a) result says nothing about CORS on a TV.

| Button | Result in Chrome |
|---|---|
| (a) provider XHR + fetch (plain HTTP, other origin) | 200 for both (web security off) |
| (b) HTTPS TMDB | 401 JSON for both = reachable |
| (c) storage | localStorage ok, 4 MB of 1 MB strings accepted; IndexedDB 5 MB written and read back; storage.estimate quota 10 GB |
| (d1) provider film (302 to an https mp4) | no data within 8 s (the redirect target is a slow public download); not a page fault |
| (d2) HLS sample | plays (1280x720) |
| (d3) MPEG-TS sample | error 4: Chrome cannot play raw .ts. A Samsung TV can (AVPlay and its native video element); only a TV can tell |
| (d4) canPlayType | h264, hevc, vp9, av1, AAC, MP3, opus: yes. mp2t, ac3, eac3, dts: no. audioTracks: no. textTracks: yes |
| (e) Samsung APIs | webapis/tizen: undefined, as expected outside a TV |
| overlay | page text draws over the small video rectangle |
