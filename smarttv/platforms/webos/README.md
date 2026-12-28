# BoschTV on LG webOS

Shell for the shared smart TV app (`smarttv/`). Every claim is marked `(checked here)` (done on this Mac on 2026-12-17) or `(docs: URL)`. Anything with neither mark is a guess and says so.

What is in this folder:

| Path | What it is |
|---|---|
| `appinfo.json` | App manifest. Id `nl.boschtv.tv`, title `BoschTV`, version is copied from `version.properties` when packaging |
| `icons/` | `icon.png` 80x80, `largeIcon.png` 130x130, `splash.png` 1920x1080, made from `app/src/main/res/drawable/ic_logo.xml` by `scripts/make-icons.mjs` |
| `hello/index.html` | One ES5 test page (no build step) |
| `service/` | The JS service packed into the .ipk: the provider relay (`relay.js`), the phone setup (`setup.js`), the app's own update (`update.js`), `service.js`, `services.json`, `package.json` |
| `scripts/` | `setup.sh`, `package.sh`, `sim.sh`, `inspect.sh`, `cdp-sim.mjs`, `screenshot.sh`, `samples.sh`, `tv-install.sh`, `tv-launch.sh`, `proof-chrome.mjs` |
| `proof/` | What the `hello/` page showed: a Chrome stand-in screenshot, Simulator screenshots, `results.md` |

## Develop on a laptop

All commands run from `smarttv/platforms/webos/`. On this Mac every npm/node command needs `export NODE_EXTRA_CA_CERTS=/etc/ssl/cert.pem` first (the scripts set it themselves).

```
bash scripts/setup.sh                 # installs @webos-tools/cli (ares-*) and sharp, makes icons, lists Simulators (checked here)
bash scripts/package.sh [folder]      # folder -> build/app + appinfo + icons -> ../../dist/nl.boschtv.tv_<version>_all.ipk (checked here)
bash scripts/sim.sh [folder] [22]     # runs the folder in a Simulator: 6.0, 22 or 26 (checked here: it starts)
bash scripts/inspect.sh [folder] [22] [port]  # Simulator in the background with a DevTools port (default 9322), then node scripts/cdp-sim.mjs (checked here)
bash scripts/samples.sh               # makes MP4/EAC3/HLS/TS samples with ffmpeg, serves them on :8123 (checked here)
node scripts/proof-chrome.mjs         # stand-in run of hello/ in headless Chrome (checked here)
```

- Default folder is `../../dist/webos` when it has an `index.html`, else `hello/` (checked here).
- `package.sh` runs `ares-package -n`: `-n` means "do not minify", because the shared build is already built (checked here: `ares-package --help` and the run). Without `-n` it would re-minify the JS and CSS.
- The tools are `ares-package`, `ares-launch`, `ares-install`, `ares-setup-device`, `ares-novacom`, `ares-inspect`, `ares-device` from `@webos-tools/cli` 3.2.6 (checked here). Simulator 26 is version 1.5.0; 22 and 6.0 are 1.4.1.
- The Simulators were downloaded earlier into `~/webOS_TV_SDK/Simulator/<name>/` (docs: https://webostv.developer.lge.com/develop/tools/simulator-installation). `setup.sh` only checks they are there.
- `ares-launch -s <version> -sp <folder with the .app> <app dir>` is what `sim.sh` runs. `-sp` must point at the version's own folder, not the parent (checked here: the parent gives "No existing simulator executable file").
- `ares-launch -H <dir>` (hosted app, needs a real TV) and `ares-inspect` talk to a TV, not the Simulator.

### Patched versions under `@webos-tools/cli`

`@webos-tools/cli` ships a lock file of its own (`npm-shrinkwrap.json`) with versions that have known security
holes, and npm lets that file win from the `overrides` in our `package.json`. So our `package-lock.json` leaves
out its `"hasShrinkwrap": true`: npm then picks the versions itself, `overrides` included. `npm ci` keeps it that
way. Updating `@webos-tools/cli` brings the line back, and the old versions with it. Then:

1. In `package-lock.json`, delete that line and every `node_modules/@webos-tools/cli/node_modules/...` entry.
2. Run `npm install --package-lock-only`, `npm ci` and `npm audit`. Leave out overrides that are no longer needed.
3. Make a package (`npm run package -- webos` in `smarttv/`) and compare what is inside with the last release.

## How provider calls are made

A provider's API is plain HTTP on another host and sends no CORS headers. A packaged app is a `file://` page, so LG's engine is expected to block the answer (not settled: only a TV can show it). The shell (`src/platform/webos.ts`) therefore tries the direct call first. If it fails the way a blocked call fails (a `TypeError` while the TV is online), it goes through the **relay** and remembers, per host, to keep doing so for the session. Streams (`<video>`) never use the relay: a media element needs no CORS.

The relay is a JS service packaged in the same .ipk (`service/`, id `nl.boschtv.tv.relay`). The page starts it with the Luna call `luna://nl.boschtv.tv.relay/start` through `PalmServiceBridge` (no webOSTV.js needed), sending a random token made at that start, and keeps the call open (`subscribe: true`). The service listens on `127.0.0.1` on a free port and answers `http://127.0.0.1:<port>/<token>/?url=<address>`: it fetches the address and passes the answer on with permissive CORS headers, streaming, with `Range`, and keeps redirects inside itself. It refuses any request without the token, and refuses local addresses. webOS ends a service when nobody holds a subscription on it (about 5 seconds, docs: https://webostv.developer.lge.com/develop/guides/js-service-faq), so the relay goes away when the app closes or the page is killed. The code is plain ES5 with core modules, because 2018 TVs (webOS 4) run Node.js 0.12 and webOS 5 and 6 run Node.js 8.12 (docs: js-service-basics page).
Proven here: the relay code against a stand-in provider (CORS headers, token, Range, redirect, 502, local addresses refused, start and stop of the service object with a fake `webos-service`), and the page side with a fake Luna bridge. Not proven: that a real TV runs the service, that `services.json` is accepted as written, that the `cancel` event of a subscription exists in `webos-service` (the code guards for it and otherwise relies on the idle exit), and whether the relay is needed at all.

## Simulator versus a real TV

- The Simulator is an Electron app (bundle id `com.electron.webostv22simulator`) that loads your folder in a Chromium window and (my reading, not tested) fakes the `webOSSystem`/`PalmSystem` object (checked here: bundle id and `app.asar` exist). Version 22 is native arm64, version 26 is native arm64, version 6.0 is x86_64 and runs under Rosetta 2 (checked here: `file` on the binaries, and all three kept running for 10 s or more with the hello page).
- The Simulator's Chromium is the Electron one, not LG's build of Chromium. Expect different media: LG's TV decoders (hardware H.264/HEVC/AC3/EAC3/DTS, TS and MKV demuxing, HLS player) are not in the Simulator. LG itself says the Simulator does not support everything the TV does (docs: https://webostv.developer.lge.com/develop/specifications/streaming-protocol-drm: "Emulator 1.0-4.0 does not support" HLS; the Simulator list there is for older tools, treat as a warning).
- It cannot show: real video decoding limits, HDR, 4K, DTS/AC3 sound, Luna services beyond a few fakes, the screensaver, the Magic Remote pointer, memory limits, speed on the real CPU, and CORS exactly as the TV does it.
- The Simulator offers a Chromium debugging port, and it works (checked here, 2026-12-17). The earlier "the port listens but never answers" had one cause: the Simulator takes its **first argument as the app folder**, so `--remote-debugging-port=9222 <folder>` made it look for `appinfo.json` in the flag, and it showed a modal "App launch error" box. A modal box blocks the whole process, so the port listened and nothing answered. The flag must come **last**: `<Simulator binary> <folder> '{}' --remote-debugging-port=9322`. A second Simulator of the same version while one runs ends in the same box. `scripts/inspect.sh` now starts it that way, in the background, and prints the process id.
- Simulator 26 (1.5.0) runs the shared app too (checked here, 2026-12-18): user agent `Web0S ... Chrome/132`, Home logged in to the test provider, and a film plays. `inspect.sh` once looked for its program under the 22 name (`webOS_TV_26_Simulator`); version 26 keeps its version in the name (`webOS_TV_26_Simulator_1.5.0`), so it now takes the one program in `Contents/MacOS`. Until the app's first picture is drawn the window shows only the page colour (dark blue).
- The Simulator's own pages (remote control, settings, app list) and the app are separate targets on the same port. The app is the one whose URL is not inside `app.asar`. The app's inspector port is the same port, not a different one. `ares-inspect` is for a TV, not the Simulator.
- `node scripts/cdp-sim.mjs --port 9322 --shot out.png --keys 39,39,40 --eval "<js>"` takes a screenshot, sends key presses (`Input.dispatchKeyEvent`, so the app's key handling sees keyCode 39 etc.) and runs JavaScript in the app. It works with the Mac screen locked (checked here: screenshots `proof/sim22-app.png` and `proof/sim22-keys-right-right-down.png`, focus moved from tile 1.1 to 2.3 after Right, Right, Down). Two details: the screenshot needs `Emulation.setFocusEmulationEnabled` first (without it `fromSurface: false` gives a white picture), and `screencapture -l <window id>` of the Simulator window also works while locked.
- In the Simulator the page has `webOSSystem`, `PalmSystem` and `PalmServiceBridge` (checked here), user agent `Web0S ... Chrome/87`. A Luna call to the packaged relay answers "Service does not exist": the Simulator does not run the app's own JS service when the app is started from a folder (the Simulator has a "JS service" page of its own, not tried). So the relay is tested on this Mac as plain Node.js code (`src/platform/webosRelay.test.ts`), not inside the Simulator.
- A full-screen `screencapture` of a locked Mac is black (checked here). Use `cdp-sim.mjs` (above), or `screencapture -l <window id>` for the one window; both gave a real picture while the screen was locked. `screenshot.sh` is the click-a-window version.
- Real TV: `ares-install`, `ares-launch --inspect` (DevTools URL on the TV) (docs: https://webostv.developer.lge.com/develop/tools/cli-introduction).

## TV engine by model year

(docs: https://webostv.developer.lge.com/develop/specifications/web-api-and-web-engine)

| webOS TV | Model year | Chromium |
|---|---|---|
| 26 | 2026 | 132 |
| 25 | 2025 | 120 |
| 24 | 2024 | 108 |
| 23 | 2023 | 94 |
| 22 | 2022 | 87 |
| 6.x | 2021 | 79 |
| 5.x | 2020 | 68 |
| 4.x | 2018-2019 | 53 |
| 3.x | 2016-2017 | 38 |
| 2.x | 2015 | WebKit 538.2 |
| 1.x | 2014 | WebKit 537.41 |

Suggested floor for BoschTV: webOS 6 (2021, Chromium 79). Chromium 68 (2020) and older lack things a React 18 build normally needs (optional chaining, `??`, `fetch` streams) unless the build transpiles for them; 4.x and older is not worth it (opinion, not checked).

## Remote keys

(docs: https://webostv.developer.lge.com/develop/guides/magic-remote and https://webostv.developer.lge.com/develop/guides/back-button)

| Key | keyCode | Note |
|---|---|---|
| Left / Up / Right / Down | 37 / 38 / 39 / 40 | |
| OK | 13 | |
| Back | 461 | Only delivered to the page when `disableBackHistoryAPI` is `true` (set in our `appinfo.json`) |
| Red / Green / Yellow / Blue | 403 / 404 / 405 / 406 | The docs page marks these for the MR26GB remote; other remotes may have no colour keys |
| Play / Pause / FF / Rewind / Stop | 415 / 19 / 417 / 412 / 413 | The docs say "conventional remote only": the Magic Remote has no media keys |
| Numbers 0-9 | 48-57 | Standard (not on the LG page; guess from the DOM standard) |
| Channel up / down | 427 / 428 | Not on the LG page; community value, unverified |
| Info / Guide / Menu | 457 / 458 / none | Not on the LG page; community values, unverified. webOS keeps Home and Settings for itself |

- There is nothing to register: keys reach the page as normal `keydown` events (docs: magic-remote page lists no registration step). The hello page logs `keyCode`, `key` and `code` for every key so a real TV can confirm the table.
- Back: with `disableBackHistoryAPI: true` the app handles key 461 itself (go up one screen). At the first screen call `webOS.platformBack()` (webOSTV.js) so webOS shows its own exit behaviour: a popup "exit?" on webOS 6+, the launcher on 5 and older. A custom exit dialog may instead call `window.close()` (docs: back-button page).
- Exit: the user leaves with Back at the root or the system X button. An app cannot draw its own close button (docs: https://webostv.developer.lge.com/develop/guides/app-lifecycle-management).
- Store review wants Back to behave as above and the app to be fully usable in 5-way mode (docs: magic-remote page: apps "MUST also support 5-way mode"). The self-checklist itself is behind the seller login (see Getting it on a TV).

## App life cycle

(docs: https://webostv.developer.lge.com/develop/guides/app-lifecycle-management)

- Launch: the page loads and gets `webOSLaunch`. Launch parameters are in `webOSSystem.launchParams` (or `PalmSystem.launchParams` on older TVs) as a JSON string.
- Relaunch: if the app is already running and is launched again (from the launcher, voice, or `ares-launch -p`), the page gets `webOSRelaunch` with `event.detail` holding the parameters, instead of a restart. With `handlesRelaunch: false` the system shows the app at once. With `true` (our setting) the app does its work first and must call `webOSSystem.activate()` (`PalmSystem.activate()` before webOS 5) to come to the front. If the app forgets, it stays hidden. Our shared app must therefore call `activate()` in its `webOSRelaunch` handler.
- Hide and show: when another app takes over, the page gets `visibilitychange` with `document.hidden === true` and is suspended. Coming back gives `webOSRelaunch` or a visible `visibilitychange`. Pause playback when hidden.
- Memory: a hidden app can be killed by the system when memory runs low and there is no API to prevent it (docs: forum https://forum.webostv.developer.lge.com/t/sending-http-requests-in-background/3849, community, not official). `requiredMemory` in `appinfo.json` is set to 400 MB (our guess).
- Screensaver: it starts after a while without key presses and does **not** appear while a video plays full screen (docs: https://webostv.developer.lge.com/develop/guides/screensaver). Our player must therefore be a full-screen `<video>`, not a small preview, for long sessions. A page with only UI (menus) will get the screensaver. There is no documented Luna call or API to switch it off (forum search, community). For OLED sets on webOS 5+, `"screenSaverProperties": {"preferredType": 2}` dims only the UI area and extends the timeout to 30 minutes (docs: screensaver page); we do not set it yet.
- Leaving the app: Back at root, the X button, or `ares-launch --close nl.boschtv.tv` (docs).
- Our `appinfo.json` sets `enablePigScreenSaver: true` (default): a small, not full-screen video gets the "PIG" screensaver, not the full one (docs: appinfo page).

## Pointer

(docs: magic-remote page)

- The Magic Remote has a cursor. In pointer mode the cursor is shown and normal mouse events (`mouseover`, `click`) arrive. Pressing an arrow key switches to 5-way mode and hides the cursor. Shaking the remote switches back.
- The page gets `cursorStateChange` when this changes (`event.detail.visibility`).
- The app must work with 5-way keys alone, and may add hover and click. While Launcher or Settings overlays are open the page gets no pointer events and `blur`/`focus` fire.
- The hello page shows hover on buttons and logs clicks; not tried on a real remote.

## Storage

- Packaged app (file://) data is deleted when the user updates or removes the app, according to LG's sample docs (docs: https://github.com/webOS-TV-app-samples/WebStorage; LG recommends a remote server for data that must last). One third-party article says on webOS 6 it survived reinstall (anecdote). This conflicts with the owner's rule that user data must survive updates. **Needs a real TV.** If it is true, the shared app has to keep data in something that an update does not wipe. webOS has DB8 (`luna://com.webos.service.db`) for this, which needs an ACG entry (docs: https://webostv.developer.lge.com/develop/guides/acg-guide). Do not rely on it before testing.
- No quota number for localStorage or IndexedDB is published by LG (searched; nothing found). The hello page writes a 512K-character localStorage value and a 5 MB IndexedDB record and prints `storage.estimate()`. Chrome stand-in: both worked, quota 10 GB (checked here, not representative).
- Cookies are not supported in packaged (file://) apps (docs: LG sample docs, as above).
- Whether the system clears storage under low disk space: not documented; assume yes.

## Network

- The engine follows CORS: "webOS TV follows the CORS standard. We only provide the method to control the access in the server" (docs: https://webostv.developer.lge.com/faq/how-to-solve-the-problem-if-cors-occurs). Our provider API is plain HTTP on another host without CORS headers. In Chrome from a `file://` page, XHR and fetch to the demo provider **failed** (checked here: `XHR status 0`, `fetch ... Failed to fetch`). The same is expected on a TV. **Direct provider calls from the page will not work.**
- Media elements are different: `<video src="http://...">` loads from another origin without CORS headers and played from `file://` (checked here, Chrome). So only the JSON API calls are the problem, not the streams.
- Ways around it (none checked on a TV):
  1. A **JS service** packaged with the app (`services.json`, Node.js runs on the TV). The page calls it with a Luna call (`webOS.service.request`) and the service does the HTTP request with no CORS rule. LG documents JS services (docs: https://webostv.developer.lge.com/develop/guides/js-service-faq). This is the best fit: no hosted backend. Needs an ACG entry in `requiredACG`, and `ares-package` builds services from a `services/` folder. I would give the shared app one `fetch`-like interface with a webOS Luna implementation behind it.
  2. JSONP: LG's FAQ suggests it, but Xtream APIs do not offer it.
  3. A CORS proxy on the owner's network or a hosted one: breaks the "no backend" rule.
- Mixed content: a page loaded from `file://` may call `http://` (checked here, Chrome: the video over `http://` played). A hosted `https://` page could not. Another reason to stay packaged.
- TMDB over HTTPS works with CORS: a 401 JSON reply came back to both XHR and fetch (checked here, Chrome).
- Manifest: nothing to declare for plain network access. `requiredACG` must exist (an empty array `[]` is enough if no Luna API is used; `ares-package` warns otherwise) (checked here: warning text). Luna calls need entries.
- HTTP/2 only works on webOS 5+ (docs: streaming-protocol-drm page).

## Video

(docs: https://webostv.developer.lge.com/develop/specifications/video-audio-220 and neighbouring pages for other years; streaming-protocol-drm page)

- Use the standard HTML5 `<video>` element (webOS has no separate player API for web apps; Luna `media` service exists but the docs steer to `<video>`). MSE (`MediaSource`) exists in the TV Chromium, so a JS player like hls.js can run on webOS 5+ (not checked on a TV).
- Containers on webOS 22: MP4/M4V/MOV, MKV, TS/MTS, AVI, ASF, 3GP, MPEG-PS. Video: H.264 (1080p60 up to 40 Mbit/s, 4K30 up to 50), HEVC (4K60 up to 60 Mbit/s), VP9 and AV1 (4K up to 50 Mbit/s). No GMC or Qpel MPEG-4.
- Audio on webOS 22: AAC, MP3, AC-3 and E-AC-3 in MP4, MKV, TS. **DTS only in MKV** (on 22), and for newer years "models only". The 6.0 page lists no DTS in MKV at all. Opus is not listed on 22; MKV Opus appears from 25. So DTS films may play without sound on some TVs; the app must tell the user (and ideally pick another audio track).
- HLS: version 7 on webOS 5, 6, 22 to 26; version 5 on 4.x; version 3 on 3.x. Not supported: `EXT-X-PROGRAM-DATE-TIME`, `EXT-X-DISCONTINUITY-SEQUENCE`, `EXT-X-I-FRAMES-ONLY`, `EXT-X-DATERANGE`, `EXT-X-INDEPENDENT-SEGMENTS`, `EXT-X-MEDIA` with TYPE=VIDEO; only PTS discontinuities. DASH and Smooth Streaming: "not supported or not recommended" (docs).
- MPEG-TS over HTTP (the usual live channel) is a supported container (docs). Chrome desktop cannot play it (checked here), so only a TV or a library that remuxes TS (mpegts.js with MSE) can test it. I did not check mpegts.js on a TV.
- MP4 and MKV with Range requests: the TV media stack seeks with HTTP Range; our sample server answers 206 (checked here: `curl -r` gives 206). Not tested on a TV. Many providers redirect (302) to another host: the hello page tests that path.
- Several audio tracks: `video.audioTracks` is the standard way. The hello page prints its length. It is missing in desktop Chrome (checked here) and LG's docs page does not say which years have it; I could not check. Fall back: the `webOS.mediaOption` / `mediaOption` URL parameters on webOS 5+ are mentioned in community posts (unverified).
- Subtitles: the docs list **WebVTT only** for external subtitles (webOS 22 page). Embedded subtitles in MKV/MP4 are exposed through `video.textTracks` on some years (unverified); where they are not, `src/platform/webosText.ts` asks the TV's media service (`luna://com.webos.media`: `subscribe`, `setSubtitleEnable`, `selectTrack`), and the TV draws them itself, so our letter size and timing do not apply. LG does not document that service for apps; other apps report it working on webOS 4.4 to 6.5 (not tried here on a TV). Without an answer within 4 seconds the app goes on as if the file has none. Picture subtitles (PGS, VobSub) and HLS are left out. Our OpenSubtitles SRT files must be converted to VTT in the app.
- 4K and HDR: needs a UHD model. HDR is "not covered" on the page. Dolby Vision in MKV is reported unsupported (forum, community).
- Seeking and speed: `currentTime` and `playbackRate` are standard; speed range and smoothness on the TV are not documented (to test).
- Small preview with page content on top: standard CSS over a `<video>` is the normal way. The hello page draws a label over a 420x236 video and `elementFromPoint` returns the label (checked here, Chrome). webOS renders video on a hardware plane; whether text drawn over it shows on every TV year **needs a real TV** (LG documents `transparent` for the system background, not this).
- How many videos at once: not documented on the pages I read. Plan for one. A second `<video>` (preview plus player) may fail on older TVs.
- Known traps: no documented DTS fallback; 4096-wide 4K only with H.264/HEVC in MKV/MP4/TS with AC3/EAC3/AAC; `video.play()` may need a user key press first (standard); TS and HLS behave differently between Simulator and TV (docs warn).

## Getting it on a TV

**(a) Developer / sideload route**

1. Make a free LG Developer account at https://webostv.developer.lge.com (docs: developer-mode-app page).
2. On the TV: open the LG Content Store, search "Developer Mode", install it, run it, sign in with that account, press "Dev Mode Status". The TV restarts.
3. In the app turn on "Key Server". Note the 6-character passphrase (case-sensitive) shown at the bottom left.
4. On the Mac (same network): `npx ares-setup-device` -> add -> name, TV IP, port `9922`, user `prisoner`, set as default.
5. `npx ares-novacom --device <name> --getkey`, type the passphrase. Check with `npx ares-device --system-info -d <name>`.
6. `bash scripts/package.sh`, then `bash scripts/tv-install.sh <name>`, then `bash scripts/tv-launch.sh <name>` (**untested**: no TV here).
- Expiry: Developer Mode is time-limited. The app shows "Remain Session"; press **EXTEND** while the TV is online. After it runs out you cannot extend: you must start again. Developer Mode is also switched off after 10 reboots without internet, and then developer apps are removed (docs: https://webostv.developer.lge.com/develop/getting-started/developer-mode-app). The docs page I read gave no number of hours; community posts say 50 hours, unverified.
- Account type: free LG Developer account. No fee found.

**(b) Store route (LG Content Store, "LG Apps")**

- Register on the LG Seller Lounge (http://seller.lgappstv.com) as an individual seller or a corporate seller. Individual shows your name as "Seller ID" (docs: https://webostv.developer.lge.com/distribute/app-ecosystem).
- Submit: the IPK, images, a UX scenario document and a **mandatory self-checklist** with real test results; a wrong checklist gets the app rejected. LG tests in three steps: pretest of the documents, a function test, a content test for inappropriate content (docs: https://webostv.developer.lge.com/distribute/app-approval-process). New versions need approval too.
- Registration cost, countries where a seller may register, and review time: **not found in LG's public pages**. The store itself is open in 36 countries (docs: app-ecosystem page). Owner has to read the seller registration guide while signed in.
- For an IPTV player with no content: the pages I could read have no IPTV rule. Expect LG's content test to ask that the app ships no channels, has a privacy policy and a way to sign out (guess, from other stores). Keep the demo provider's free films for the reviewer.

**(c) Other routes**

- Homebrew Channel and webOS Dev Manager (community, not LG) are now the easy route in `docs/install/lg.md`: Dev Manager puts Homebrew Channel on a Developer Mode TV, and Homebrew Channel installs BoschTV from the list `docs/install/lg.json` (written by `tools/release.sh` via `tools/lg-homebrew.py`). Homebrew Channel also works on a TV that is not rooted; only its extra features need root (docs: https://github.com/webosbrew/webos-homebrew-channel). Not tried on a real TV.
- Hosting the app as a normal web page that the TV opens: the TV browser has no remote key support like an app and CORS blocks the provider; not a real route for this app.

## The app's own update

`service/update.js`, called as `luna://nl.boschtv.tv.relay/update` with { token, url, sha256, subscribe: true }, downloads the new .ipk to `/tmp`, checks its sha256 and runs `luna-send-pub -i luna://com.webos.appInstallService/dev/install {"id":"testing","ipkUrl":<file>,"subscribe":true}`, which is what Homebrew Channel's service does on a TV that is not rooted (docs: services/service.ts and services/webos-service-remote/execbus.js in https://github.com/webosbrew/webos-homebrew-channel, read 2026-12-18). `statusValue` 30 is installed; `returnValue: false` or `details.errorCode` is refused. webOS ends the running app and its services while it installs (a comment in that code). The page side is `createSelfUpdate` in `src/platform/webos.ts` and `src/system/Updater.ts`; when the TV refuses, the window opens Homebrew Channel (`luna://com.webos.applicationManager/launch` with id `org.webosbrew.hbchannel`).

Unproven (no TV here): that a dev-mode app's service may call the installer this way, that Node.js 0.12 on 2018 TVs accepts GitHub's certificates (Homebrew Channel ships its own CA list for that), and whether the login survives the update. Item 13 of `docs/real-tv-checklist.md`.

## Only a real TV can prove

- Whether provider JSON calls work from a packaged app (expected: blocked, see Network) and whether a JS service fixes that.
- Whether localStorage and IndexedDB survive an app update (LG's docs say no).
- Audio: AC3, EAC3 and DTS on the TV model in use; track switching; `audioTracks` support.
- MPEG-TS and HLS live playback, seeking in MKV/MP4 over HTTP, 4K, HDR.
- A video preview with page content over it; two videos at once.
- Magic Remote pointer behaviour, key codes for number, channel, info and guide keys.
- Screensaver and standby behaviour over hours of playback.
- Speed and memory on older TVs (2021 is the target floor).
- Real Back key and exit behaviour for review.
- Everything the Simulator cannot show (see "Simulator versus a real TV"). Screenshots and key presses of the app in the Simulator are done (`proof/sim22-*.png`).

## Owner to-do

1. Unlock the Mac, run `bash scripts/samples.sh` in one terminal and `bash scripts/sim.sh hello 22` in another (versions 6.0 and 26 too). Press `0` in the Simulator window for all tests, or click the buttons. Save a screenshot with `bash scripts/screenshot.sh proof/sim22.png`.
2. Make a free LG Developer account (https://webostv.developer.lge.com).
3. On an LG TV (webOS 6 or newer): install **Developer Mode** from the Content Store, sign in, enable it, start the Key Server.
4. Follow "Getting it on a TV (a)" and run the hello page on the TV; send back the on-screen results (key codes, provider test, storage, codecs).
5. Decide the answer to the CORS problem (JS service) and the "data survives update" question after step 4.
6. Before a release: register on the LG Seller Lounge, read the registration terms (fee, countries), and fill the self-checklist from a real TV run.
