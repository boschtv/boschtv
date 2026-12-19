# Desktop app (Mac, Windows, Linux)

The same app as on the TVs, in a window: the desktop build of `smarttv/` (`npm run build -- desktop`) inside
[Electron](https://www.electronjs.org/). Electron's Chromium is a desktop browser, so the app plays the way
the browser build does (`MseEngine`: hls.js and mpegts.js), and the keyboard, the mouse and a trackpad work as
in the browser build (`kit/focus`):

- Pointing at a tile selects it where it lies, and a click opens it, like OK.
- The wheel steps like the arrow keys, one row a notch. The selection keeps its fixed place, and the rows move
  under it.
- A row under the pointer shows an arrow at each end. A click turns the row a page, with the remote's own
  steps, and the page around it holds still (`PageArrows` in `src/ui/components/Rows.tsx`).
- A right click is holding OK (a tile's menu). The mouse's back button is Back, as Esc is.
- At a key press the pointer goes to sleep until the mouse really moves again, so rows that slide under it
  take nothing.

LG's pointer remote gets the same, since it is the same web app.

What this folder adds, and nothing more:

| File | What it does |
|---|---|
| `main.js` | The window; serves the page from `boschtv://app/` (never `file://`: see below); keeps the computer awake while a video plays; quits. |
| `transcode.js` | Films with sound Chromium cannot play (Dolby AC-3 and E-AC-3, DTS, TrueHD), or with more than one sound track: ffmpeg copies the picture and makes the chosen sound track AAC, as fragmented MP4 that the page feeds to the video element (`src/player/engine/TranscodingEngine.ts`). The page asks `boschtv-relay://transcode/…`. |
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
(AC-3, E-AC-3) or DTS sound: measured on Electron 45 (Chromium 156) on macOS. It also plays only a file's first
sound track. So a film with other sound, or with more than one track, plays through `transcode.js`: ffmpeg
(from [ffmpeg-static](https://www.npmjs.com/package/ffmpeg-static)) reads the file from the provider, copies the
picture untouched and turns only the chosen sound track into stereo AAC, the way the Google TV app decodes Dolby
in software for Bluetooth headphones. That costs little processor time.

- The page's clock is the film's: ffmpeg starts a copied picture on the keyframe before the asked point, reports
  where that is (`/start`), and the page shifts the stream there (`SourceBuffer.timestampOffset`). A seek inside
  what is loaded is the video element's own; one outside it, or another sound track, starts ffmpeg again there.
- At most a minute is loaded ahead, and 30 seconds kept behind; meanwhile ffmpeg, and the provider's
  connection, wait. Closing the player, or another stream, stops ffmpeg and closes the connection, which matters
  for lines that allow one stream.
- A live channel plays as it is; when Chromium refuses its sound, the engine opens it again through ffmpeg (MPEG-TS
  with AAC sound, for mpegts.js), after closing the first connection. The app remembers such a channel until it
  closes, so the next zap to it goes to ffmpeg at once. That costs about a second more to start.

The tests use "Surround test" from the test provider (`tools/provider/serve.py`): E-AC-3 5.1 and AC-3 tracks,
also as a live channel (`/testmedia/dolby-live.ts`).

ffmpeg is a separate program the app starts, under its own licence (LGPL/GPL, `node_modules/ffmpeg-static/
ffmpeg.LICENSE`); a packaged app carries that licence next to it.
