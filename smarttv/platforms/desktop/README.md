# Desktop app (Mac, Windows, Linux)

The same app as on the TVs, in a window: the desktop build of `smarttv/` (`npm run build -- desktop`) inside
[Electron](https://www.electronjs.org/). Electron's Chromium is a desktop browser, so the app plays the way
the browser build does (`MseEngine`: hls.js and mpegts.js), and the keyboard, the mouse and a trackpad work as
in the browser build (`kit/focus`: hover selects, the wheel steps like the arrow keys, a click opens).

What this folder adds, and nothing more:

| File | What it does |
|---|---|
| `main.js` | The window; serves the page from `boschtv://app/` (never `file://`: see below); keeps the computer awake while a video plays; quits. |
| `relay.js` | Fetches a provider's plain-HTTP addresses for the page and passes the answers on with CORS headers: the same contract as `scripts/dev-proxy.mjs` and LG's `platforms/webos/service/relay.js`. The page asks `boschtv-relay://fetch/?url=<address>` (`src/platform/desktop.ts`). No network port is opened. |
| `preload.js` | The only things the page may ask of the main process (`window.boschtvDesktop`); the page itself runs sandboxed, with context isolation. |

The page's address must never change: what the app keeps (profiles, history, the catalog) belongs to it.

## Running it while developing

```sh
cd smarttv
npm run build -- desktop        # into dist/desktop
cd platforms/desktop
npm install                     # once: Electron
npm start
```

`npm run e2e -- e2e/desktop.spec.ts` (in `smarttv/`) starts the real app against the demo provider on port 8189,
with a profile of its own (`BOSCHTV_USER_DATA`), and checks Home, the relay and a live channel (also that
switching channels lets go of a line that allows one stream). It is skipped when Electron is not installed here
or the desktop build is missing.

## Sound

Electron plays H.264, HEVC (also 10-bit) and AV1 pictures, and AAC, MP3, Opus and FLAC sound, but not Dolby
(AC-3, E-AC-3) or DTS sound: measured on Electron 45 (Chromium 156) on macOS. To do: decode that sound in the
main process (ffmpeg), as the Google TV app does in software for Bluetooth headphones.
