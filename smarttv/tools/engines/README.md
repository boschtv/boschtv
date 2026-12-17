# Old TV browser engines lab

Runs a web page in the real old Chromium builds that LG webOS and Samsung Tizen TVs use,
on this laptop, so we catch JavaScript and CSS that breaks there. Each engine runs in a
Docker container (linux/amd64, emulated on Apple Silicon: slow to start, wait up to a minute).

## Run one page

```sh
export NODE_EXTRA_CA_CERTS=/etc/ssl/cert.pem   # only for npm/node network use on this Mac
node run.mjs <chromium-major> <url> [--keys "DOWN,DOWN,RIGHT,OK,BACK"] [--wait ms] [--out dir]
                                    [--probe-timeout ms] [--keep]
```

- `<chromium-major>`: 53, 56, 63, 68, 69, 76, 79, 85, 87, 94, 108 or 120.
- `<url>`: `localhost` and `127.0.0.1` are rewritten to `host.docker.internal`, so a dev server
  on this Mac works (it must listen on all interfaces, for example `vite --host`).
- The page opens in a window whose page area is exactly 1920x1080. The origin is treated as a
  secure context (as a packaged TV app is), so `navigator.storage` and similar APIs exist.
- `--keys`: real key events, one per 400 ms. Names: LEFT UP RIGHT DOWN OK (Enter, 13) BACK
  (Backspace, 8) ESCAPE SPACE, or a single character. Arrow keys have keyCodes 37-40.
- `--wait`: pause after load before reading results (default 3000). When the page defines
  `window.__probe`, the run also waits for `window.__probeDone === true` (up to `--probe-timeout`, default 60 s).
- Output in `--out` (default `out/<major>`):
  `console.json` (browser console messages, uncaught errors, `window.__probeErrors`),
  `screen.png`, `probe.json` (only when the page sets `window.__probe`), `run.json` (engine, protocol, user agent, viewport).
- The container is named `boschtv-engine-<major>` and is removed when the run ends
  (also on Ctrl-C), unless `--keep` is given.

It talks to the chromedriver inside the image with the WebDriver protocol over Node's
built-in `fetch`. Old drivers (Chromium 53 to 69) speak the JSON wire protocol, 76 and up
speak W3C: both work. There are no npm dependencies.

Console capture is the browser log of chromedriver. It holds everything the page logs plus
load and network errors. Syntax errors in a script show up there as SEVERE messages.

## Run the feature probe in every engine

```sh
./probe.sh            # all engines, 3 at a time, about 2 minutes
./probe.sh 53 94      # only some
JOBS=2 ./probe.sh
```

It serves `smarttv/probe` on a free port between 18700 and 18800 with a Python web server
(stopped at the end by its process id), runs `run.mjs` for each engine, then `results.mjs`
writes `RESULTS.md`: a table of feature by engine for CSS, JavaScript/DOM/Intl and media.
Per-engine files land in `out/<major>/`. `out/` can be deleted at any time.

`smarttv/probe/index.html` is one self-contained ES5 page. It also runs on a real TV (see the
comment at its top for query parameters such as `?play=`), and then shows the same checks on screen.

## Engines: which build stands in for which TV

Verified on 2026-12-17 against the LG page "Web API and Web Engine" and the Samsung page
"Web Engine Specifications". Your working table was right. Additions: LG 3.x = 38, webOS 26 = 132,
Samsung Tizen 3.0 = 47, Tizen 10.0 (2026) = 130.

| TV platform | Chromium on the TV | Build in this lab | Source |
|---|---|---|---|
| LG webOS 4.x (2018-2019) | 53 | 53.0.2785.143 | `selenoid/chrome:53.0` |
| Samsung Tizen 4.0 (2018) | 56 | 56.0.2924.87 | `selenoid/chrome:56.0` |
| Samsung Tizen 5.0 (2019) | 63 | 63.0.3239.84 | `selenoid/chrome:63.0` |
| LG webOS 5.x (2020) | 68 | 68.0.3440.106 | `selenoid/chrome:68.0` |
| Samsung Tizen 5.5 (2020) | 69 | 69.0.3497.100 | `selenoid/chrome:69.0` |
| Samsung Tizen 6.0 (2021) | 76 | 76.0.3809.87 | `selenoid/chrome:76.0` |
| LG webOS 6.x (2021) | 79 | 79.0.3945.79 | `selenoid/chrome:79.0` |
| Samsung Tizen 6.5 (2022) | 85 | 85.0.4183.121 | `selenoid/chrome:85.0` |
| LG webOS 22 (2022) | 87 | 87.0.4280.66 | `selenoid/chrome:87.0` |
| LG webOS 23, Samsung Tizen 7.0 (2023) | 94 | 94.0.4606.61 | `selenoid/chrome:94.0` |
| LG webOS 24, Samsung Tizen 8.0 (2024) | 108 | 108.0.5359.94 | `selenoid/chrome:108.0` |
| LG webOS 25, Samsung Tizen 9.0 (2025) | 120 | 120.0.6099.129 | `selenoid/chrome:120.0` |
| LG webOS 26 (2026) / Samsung Tizen 10.0 (2026) | 132 / 130 | not run | newest image on Docker Hub is 128.0 (`docker pull --platform linux/amd64 selenoid/chrome:128.0`, then `run.mjs 128 ...`) |

Every major the TVs use exists as a `selenoid/chrome` tag, so no custom image was needed
(`run.mjs` would use an image tagged `boschtv-engine:<major>` first, if you ever build one).
Pull a missing one with `docker pull --platform linux/amd64 selenoid/chrome:<major>.0`.
These are Google Chrome builds, so they match the TV engine in JavaScript and CSS, but the
TV vendors build Chromium themselves and can patch or switch things off. Chrome 53 was
the engine of webOS 4.x's browser app; apps run the same engine.

## What this lab proves, and what it does not

Proves (real engine behaviour):
- JavaScript syntax and library support: does the bundle parse and run, are polyfills needed.
- CSS support and layout: flex gap, grid, aspect-ratio, `inset`, `clamp()` and so on, and how a layout renders at 1920x1080.
- Key handling in the page (real keydown events with the right keyCodes), focus, and console errors.
- Intl, fetch, IndexedDB, observers and other web APIs of that Chromium version.

Does not prove:
- The TV's video player: codecs, DRM, MPEG-TS and HLS handling. The lab browser has no TV decoders
  (HEVC, AC-3, E-AC-3 and DTS show as unsupported here while many TVs play them; Matroska and MPEG-TS are not played by any desktop Chromium).
  `audioTracks` and `videoTracks` are off by default in desktop Chrome and may exist on a TV.
- Speed, memory limits, GPU behaviour and animation smoothness on a TV chip (the lab runs software rendering on an emulated CPU).
- Fonts: the lab has Linux fonts, TVs have their own.
- The remote control itself (colour keys, Back key codes 461 and 10009, media keys). Only arrows, Enter and Backspace are sent.
- Platform APIs (`webOS`, `tizen`, `webapis`), `file://` or packaged-app origins, cross-origin rules of a packaged app.
- Vendor patches: a TV can differ from the same Chromium version by a few features.
