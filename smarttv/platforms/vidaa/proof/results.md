# What the test page reported (checked here, 2026-12-17)

Setup: `hello/index.html` served by `scripts/devserver.py` (plain HTTP, no CORS headers) on port 8195, opened in headless Google Chrome (modern Chromium, about 14x) at 1920x1080 with the VIDAA user agent `u6` (Chromium 88 string). Demo provider on the laptop's LAN address, port 8089. Run with `scripts/results.sh --ua u6 --provider <lan-ip>:8089`. The same results came out with the `u4` user agent and with the page over HTTPS.
**This is a laptop browser, not a TV.** Only the page logic and standard browser behaviour are proven.

| Button | Result here | What it means |
|---|---|---|
| 1 XHR + fetch to the plain-HTTP API on another origin | FAIL (XHR status 0, fetch "Failed to fetch"). A `no-cors` fetch reached the server (opaque response) | This is the CORS block. The demo provider sends no CORS headers, like most real providers. The TV guide says VIDAA applies the same rule. This is the key risk. |
| 2 HTTPS GET to the TMDB API | PASS (HTTP 401 JSON in about 150 ms) | HTTPS to other hosts works in Chrome. |
| 3 localStorage and IndexedDB | PASS. localStorage took about 4 MB, IndexedDB read back a 5 MB record. `storage.estimate` gave a 10 GB quota, `persisted` false | Desktop Chrome limits. A TV has "very limited" storage per the guide. |
| 4 Demo provider film | FAIL (timeout) | The demo provider that is running redirects films to `10.0.2.2:8090` (the Android emulator's address for the host), which does not exist from the laptop. A laptop problem, not a VIDAA result. Button 0 replaces it. |
| 5 HLS sample (ffmpeg, 10 s, H.264 and AAC) | PASS (plays, 640x360) | Desktop Chrome has native HLS now. |
| 6 MPEG-TS sample | FAIL (error code 4) | Desktop Chrome cannot play a raw TS file. VIDAA's player may. Only a TV can say. |
| 7 canPlayType and APIs | See the screenshot. H.264, HEVC, MP3, VP9, Opus: probably. AC3, EAC3, DTS, FLAC: no. `video.audioTracks`: no. `textTracks`: yes. MSE: yes. EME: yes (HTTPS or localhost only) | The AC3 and EAC3 "no" is Chrome's, not the TV's. The VIDAA guide says the TV plays them. |
| 8 Overlay (red label over a 384x216 video) | PASS. The label is the top element, and the screenshot shows it drawn over the video box | Proves nothing for a TV's hardware video layer. |
| 9 window.close | not run (would close the tab) | |
| 0 Local MP4 (H.264 and AAC, faststart) | PASS (plays 2.46 s, 640x360) | Range-capable server, desktop Chrome. |

Not demonstrated: mixed-content blocking (an HTTPS page calling an HTTP host). The call already fails on CORS, and the test page's certificate is self-signed. Treat the guide's statement as the only evidence.

The VIDAA key codes were not tested on a real remote. `scripts/devkeys.js` sends the documented codes from laptop keys.

Screenshots: `screenshot-u6.png` (HTTP), `screenshot-u6-https.png` (HTTPS page), `screenshot-u4.png` (u4 user agent). Hosting zip built by `scripts/package.sh` from `hello/`: `hello-hosting.zip`.
