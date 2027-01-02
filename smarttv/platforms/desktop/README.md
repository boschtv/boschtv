# Desktop app (Mac, Windows, Linux)

The same app as on the TVs, in a window: the desktop build of `smarttv/` (`npm run build -- desktop`) inside
[Electron](https://www.electronjs.org/). Electron's Chromium is a desktop browser, so the app plays the way
the browser build does (`MseEngine`: hls.js and mpegts.js). The screen fills the window, whatever its shape
(`fitStage` with fill, `src/kit/stage.ts`): it stays 1920 wide and grows taller in a taller window. The mouse
and a trackpad work as on a computer (`focusEngine.mouse = 'computer'`, set in `src/main.tsx`):

- Pointing at a tile only lights it up. A click selects it and opens it, like OK. So the selection, the big
  title above the rows and the page never move because the mouse passes over something.
- The wheel steps like the arrow keys: one row for each swipe of a trackpad or each notch of a wheel,
  however far the swipe goes (`WheelSteps` per swipe, `src/kit/focus/react.tsx`). The selection keeps its
  fixed place, and the rows move under it.
- A row under the pointer shows an arrow at each end. A click moves one tile along, exactly as the left and
  right arrow keys, and the page around it holds still (`RowArrows` in `src/ui/components/Rows.tsx`).
- A right click is holding OK (a tile's menu). The mouse's back button is Back, as Esc is.
- In a film or on a channel, moving the mouse brings the controls; a click on the picture pauses or plays;
  a double click fills the screen or gives it back (`src/player/mouse.ts`).
- At a key press the pointer goes to sleep (its arrow goes) until the mouse really moves again.

LG's pointer remote keeps the TV's way: pointing selects, the wheel steps as long as it turns.

The window opens filling the screen the first time, and after that as it was left (`window.json` in the
app's data folder).

What this folder adds, and nothing more:

| File | What it does |
|---|---|
| `main.js` | The window; serves the page from `boschtv://app/` (never `file://`: see below); keeps the computer awake while a video plays; quits. |
| `transcode.js` | Films with sound Chromium cannot play (Dolby AC-3 and E-AC-3, DTS, TrueHD), with more than one sound track, or with subtitles in the file: ffmpeg copies the picture, makes the chosen sound track AAC and writes the subtitles as text, as fragmented MP4 that the page feeds to the video element (`src/player/engine/TranscodingEngine.ts`). The page asks `boschtv-relay://transcode/…`. |
| `relay.js` | Fetches a provider's plain-HTTP addresses for the page and passes the answers on with CORS headers: the same contract as `scripts/dev-proxy.mjs` and LG's `platforms/webos/service/relay.js`. The page asks `boschtv-relay://fetch/?url=<address>` (`src/platform/desktop.ts`). No network port is opened. |
| `preload.js` | The only things the page may ask of the main process (`window.boschtvDesktop`); the page itself runs sandboxed, with context isolation. |
| `scripts/package.mjs` | The packages people install, with electron-builder (below). |
| `scripts/make-icon.mjs`, `icons/icon.png` | The app's icon, made from the app's own logo (`app/src/main/res/drawable/ic_logo.xml`). |
| `scripts/make-dmg-background.mjs`, `icons/dmg-background*.png` | The picture in the Mac's install window, made from the website's pictures. Where the icons stand in it is in `scripts/dmg-layout.mjs`. |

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

## Sound and subtitles

Electron plays H.264, HEVC (also 10-bit) and AV1 pictures, and AAC, MP3, Opus and FLAC sound, but not Dolby
(AC-3, E-AC-3) or DTS sound: measured on Electron 45 (Chromium 156) on macOS. It also plays only a file's first
sound track. So a film with other sound, or with more than one track, plays through `transcode.js`: ffmpeg
(from [ffmpeg-static](https://www.npmjs.com/package/ffmpeg-static)) reads the file from the provider, copies the
picture untouched and turns only the chosen sound track into stereo AAC, the way the Google TV app decodes Dolby
in software for Bluetooth headphones. That costs little processor time.

Chromium reads no subtitles from a film's file either. So a film that has them goes the same way: the same ffmpeg,
over the same connection, writes every text track (SRT, ASS, MP4 text) as SRT to a pipe of its own, and the page
gets the lines as they come (`/text`) and draws them itself. Picture subtitles (PGS from Blu-rays, VobSub from
DVDs) are left out of the player's list; subtitles found online stand in for those.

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

ffmpeg is a separate program the app starts, under its own licence (GPL: `ffmpeg.LICENSE` next to it, in
`node_modules/ffmpeg-static/` while developing and among a packaged app's resources).

## Packages

```sh
cd smarttv
npm run package -- desktop      # builds the page, checks the bundle, then scripts/package.mjs
```

That makes, in `smarttv/dist/desktop-release/`, the files a release carries (`tools/release.sh` runs
`npm run package -- release`, which includes them):

| File | For | Checked |
| --- | --- | --- |
| `boschtv-mac-apple-silicon.dmg` | Macs with an M chip | started from the package; Home, and the Dolby film with sound |
| `boschtv-mac-intel.dmg` | Intel Macs | the same, on an M-chip Mac through Rosetta |
| `boschtv-windows.exe` | Windows 10 and 11, installed for one user, without an administrator | made only; never started on Windows |
| `boschtv-linux.AppImage` | any 64-bit Linux | started in Ubuntu 24.04 (container, virtual screen) as far as the login screen |
| `boschtv-linux.deb` | Debian, Ubuntu (it also installs the AppArmor rule newer Ubuntu needs for Chromium's sandbox) | made only |

How they are made:

- All five are made on a Mac: electron-builder edits the Windows program's icon and details itself, without
  Wine, and makes the Linux packages too.
- `overrides` in `package.json` moves packages that electron-builder asks for in an old, vulnerable version to
  a patched one. Leave out what a newer electron-builder no longer needs, and make all five packages after a
  change there.
- Each carries ffmpeg for its own computer as a plain file among its resources: `main.js` gives that one to
  `transcode.js`. `scripts/package.mjs` fetches it with ffmpeg-static's own installer, for that platform, from
  where ffmpeg-static fetches its own (kept in `node_modules/ffmpeg-static/.boschtv/`). So ffmpeg-static is
  only a developer's tool here, and nothing has to be unpacked from the app's archive.
- None is signed with a certificate (Apple's and Windows' cost money every year). The Mac app is signed "ad
  hoc", which an M-chip Mac needs to run it at all. The first start asks the user to allow it
  (`docs/install/desktop.md`).
- Electron's fuses, as its security checklist asks: no running as plain Node, no Node options or inspector
  flags from outside, the app only from its archive, no extra rights for `file://` pages, and on the Mac the
  archive checked against what was signed. Cookie encryption stays off: the app keeps no cookies, and on a Mac
  signed ad hoc it would ask for the keychain after every update. With these fuses Playwright cannot drive a
  packaged app (it needs the inspector); start one with `--remote-debugging-port` and connect over CDP to
  look inside.
- The app updates itself (`update.js`), without Electron's own updater, which needs Apple's paid certificate on
  a Mac. A release carries `desktop.json` with the sha256 of each package; the app downloads its package, checks
  it and replaces itself. Only a packaged app looks, at the releases of the repo in `local.properties`'
  `update.url`; `UPDATE_BASE=http://127.0.0.1:8000/releases node scripts/package.mjs mac` makes one that looks
  elsewhere, for a test. A new version keeps what the app
  stored (`~/Library/Application Support/BoschTV`, `%APPDATA%\BoschTV`, `~/.config/BoschTV`).
