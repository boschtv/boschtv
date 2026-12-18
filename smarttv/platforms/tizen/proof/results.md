# Proof results (Tizen)

Package built here: `BoschTV-tizen-2.31.0.wgt` (from `hello/`, signed with the local author profile). Built with `scripts/package.sh`. The `unzip -l` shows author-signature.xml, signature1.xml, config.xml, icon.png, index.html.

## Samsung TV Simulator: runs the app (checked here, 2026-12-18)
- Simulator 10.0.6 (NW.js 137, x86_64) from Tizen Studio, through Rosetta 2 on this Apple Silicon Mac. App: `smarttv/dist/tizen` (2.32.3), staged with `config.xml` by `scripts/run-simulator.sh`.
- Command used: `SIM_DIR=<scratch copy of tools/sec-tv-simulator> scripts/run-simulator.sh` (port 9433). Without `SIM_DIR` it runs the installed simulator, same code.
- On 2026-12-17 it hung because the default profile had a saved `platform: "tv"` and the simulator stops reading its command line after the first start of a profile. A new profile per run fixes it. Details in the README, "Simulator versus a real TV".
- `simulator-login.png`: our login screen inside the simulator.
- `simulator-arrows.png`: after Right, Down, Down sent through the debug port: the app's focus ring is on Password. `simulator-arrows-enter.png`: Enter then puts the caret in Password. `simulator-enter.png` (a later run): Enter on "Log in" with empty fields shows "Enter server, username and password." and moves focus to Server. Keys sent with `cdp.mjs key` reach the app reliably only after the app frame has focus (`document.getElementById("document").contentWindow.focus()`).
- In the app page: `navigator.userAgent` = `Mozilla/5.0 (SMART-TV; Linux; Tizen) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/55.0.2883.75 Safari/537.36 Tizen`. `window.tizen` and `window.webapis` are present (simulator versions): `webapis.avplay` with open/prepare/play/setDrm/...; `tizen.tvinputdevice` with registerKey etc.; `webapis.productinfo.getModel()` = `UKS9000`, firmware `T-HKPAKUC-0000.0`; platform version `5.0`. These are dummy values.
- Console on reload of the app: no app exceptions. Only NW.js's own `Error in event handler: TypeError: Cannot read properties of undefined (reading '0')` (extensions::nw.Window) and a simulator log line `AvInfo.isHdrTvSupport notSupported`.
- Not tested in the simulator: video playback (its AVPlay is simulated with dummy videos), CORS (web security is off).

## Apple Silicon in Samsung's pages (read 2026-12-18)
- https://developer.samsung.com/smarttv/develop/getting-started/using-sdk/tv-simulator.html: no mention of macOS, Apple Silicon or M1/M2/M3. It says to launch the simulator "using the Start menu (in Windows®) or the ${install path}/tools/sec-tv-simulator/simulator.sh shell script (in Ubuntu)".
- https://developer.samsung.com/smarttv/develop/getting-started/using-sdk/tv-emulator.html: no mention of Apple Silicon. It says: "If there is a warning message next to "CPU VT", install Intel® HAXM." HAXM is Intel-only.
- https://developer.samsung.com/tizen/Galaxy-Watch/installation/installation-on-mac.html: a Tizen .NET / Visual Studio 2019 for Mac guide; no mention of Apple Silicon.
- Tizen Studio release notes: docs.tizen.org now redirects to samsungtizenos.com/docs/, a landing page; no release notes found there.
- Package manager (`show-pkgs`, read only): installed `TV-SAMSUNG-Extension-Tools` 10.0.0 and `TV-SAMSUNG-Extension-Resources` 10.0.0; no package marked for update. Not installed but offered: `TV-SAMSUNG-Public-Emulator` 10.0.0, `TIZEN-10.0-Emulator` 0.0.35, `Emulator` (manager) 3.1.3. No other TV simulator is offered.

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
