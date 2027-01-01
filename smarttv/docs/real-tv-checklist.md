# The first day with a real TV

Nothing of the smart TV app has run on a real LG, Samsung, VIDAA or Titan OS TV. Everything in
[../../FEATURES.md](../../FEATURES.md) marked 🟡 was run on a laptop only: in Chrome, in LG's and Samsung's
simulators, and in old Chromium versions in a container, and compared with the Android app. This page is
what to try first, in order, so the first ten minutes answer the questions that can end the project on
that TV.

How to use it: one list per TV. Do the items in order. Each says what to do, what to look at and what it
decides. Tick the box, write down what you saw (a photo of the screen helps), and open an issue or change
the mark in `FEATURES.md` (the first time a feature really works on a TV, that TV's column may get ✅).
A TV's own README has the longer list: "Only a real TV can prove" in `../platforms/<name>/README.md`.

To get the app on the TV, follow the install guide first:
[LG](../../docs/install/lg.md), [Samsung](../../docs/install/samsung.md), [VIDAA](../../docs/install/vidaa.md),
[Titan OS](../../docs/install/titanos.md).

## LG webOS

- [ ] **1. Install and start (minutes 0 to 5).** Do: build `npm run package -- webos`, install the `.ipk`
  with `ares-install` (the guide's Part 3), start the app. Look at: does it install, does a screen
  appear, is it sharp at full size, do letters show (the font is part of the app). Decides: whether the
  package format and manifest are accepted at all. Note the webOS version and TV model.
- [ ] **2. Can it reach a provider? (minutes 5 to 10)** Do: type your own server, username and password
  on the login screen with the TV's keyboard. Look at: the message under the button. It succeeds directly
  or through the relay service on `127.0.0.1`; the error text says which failed. Decides: the biggest
  unknown for webOS. If both fail, `platforms/webos/service/relay.js` or `services.json` is not running.
- [ ] **3. The TV's keyboard.** Do: type in each field, press Done and Back, use the Speak key in Search.
  Look at: does the keyboard open on OK, does Back close only the keyboard, does the focus ring return.
  Decides whether `src/ui/components/Ime.ts` is right for LG (Enter is 13, Back is 461,
  `keyboardStateChange`).
- [ ] **4. Phone login by QR code.** Do: open the login screen on the TV, scan the code with a phone on
  the same Wi-Fi, send a link or the three fields. Look at: is the address under the code the TV's, does
  the page open, does the form fill the login. Decides: whether webOS runs the packed Node.js service
  (`platforms/webos/service/setup.js`, port 8765), lets it listen on the home network, and accepts
  `services.json`. Also check the cable and Wi-Fi case. If this fails, typing still works.
- [ ] **5. A big catalog.** Do: log in with a provider that has tens of thousands of titles and wait for
  the sync. Look at: time, the progress screen, any freeze or restart, then close and reopen the app.
  Decides: whether IndexedDB holds the catalog (quota, speed) and the app opens at once afterwards.
- [ ] **6. Video and sound.** Do: play a film in MP4, one in MKV, a 4K one, one with Dolby (AC3, EAC3) and
  one with DTS sound. Look at: picture, sound, seeking by 10 seconds and by holding the arrow, the
  subtitle and audio panel (are the file's tracks listed, can you switch). For an MKV with several subtitle
  tracks: are they listed with their languages, does each one show the right language, does it come back after
  Off, after a jump and after switching version (`src/platform/webosText.ts`). Decides: which formats and
  sound the `<video>` engine plays, and whether embedded tracks reach the page. Embedded subtitles and the
  track lists are what the web app cannot get from some TVs.
- [ ] **7. Live TV.** Do: open Live TV, play a channel (MPEG-TS and HLS if the provider has both), zap
  with up and down and with number keys, press OK, hold OK, open the guide and the channel list.
  Look at: start time, picture breaking up, the preview playing silently in the big picture on the Live TV
  page (a video under page content, and two videos at once when a channel is open over it). Decides:
  live playback, and whether a video can sit under the page.
- [ ] **8. Remote keys.** Do: press Back, Exit, number keys, channel up and down, Info, Guide, the
  colour keys, play and pause. Try the Magic Remote pointer. Look at: what the app does and what the key
  does to the app. Decides: the key table in `src/platform/webos.ts` and Back and exit for LG's review
  rules.
- [ ] **9. Text and pictures.** Do: open Home, a film page, Settings, Profiles (avatars with emoji) and
  the live banner. Compare with the Google TV app on the same provider. Look at: text starting at the
  same place and wrapping at the same words (old TVs measure text slightly differently), emoji drawn as
  coloured pictures, tiles not clipped, no tab or button whose label ends in "…" (a label gets its width
  from a measurement, `useTextBox`). Also: after a cold start, is any text missing for a moment on
  the first screen or on a screen opened for the first time, and does the start feel slower than a build
  made with `TEXT_GRID=0` (the app loads about a hundred small font files, one per weight and text size;
  "Text: the width of a line" in `PORTING.md`). Decides whether the text rules and the emoji pictures
  hold on the real engine, and whether the per-size fonts stay on for this TV.
- [ ] **10. Long watching.** Do: let a channel play for hours, then let the TV sleep and wake. Look at:
  the screensaver, standby, a freeze, memory (does the app restart). Decides: keep-awake and memory.
- [ ] **11. Does it keep its data?** Do: reinstall the same version with `ares-install`, open the app.
  Look at: are the login, profiles, My List and history still there. LG's own docs say no. Decides
  whether an update needs a new login.
- [ ] **12. The Developer Mode session.** Do: read Remain Session in the Developer Mode app, press EXTEND,
  try `ares-launch com.palmdts.devmode -p extend=true`. Look at: the hours, and whether the app vanishes at
  expiry. Decides how often you must reinstall (the guide says 1000 hours, from LG staff on the forum).
- [ ] **13. The app's own update.** Do: install an older version, add the Homebrew Channel list
  (`docs/install/lg.json`, or a copy that names a newer test build), open the app, press **Update now**.
  Look at: the progress bar, whether the TV installs it (the service runs `luna-send-pub` on
  `com.webos.appInstallService/dev/install`, as Homebrew Channel does), whether the app closes and comes
  back on the new version, and whether the login is kept. If the TV refuses, the window offers Homebrew
  Channel: check that **Open Homebrew Channel** opens it. Also on a 2018 TV (Node.js 0.12): can the
  service download from GitHub at all, or do its old certificates refuse? Decides whether the app may keep
  installing itself or should only send people to Homebrew Channel (`platforms/webos/service/update.js`).

## Samsung Tizen

- [ ] **1. Install and start (minutes 0 to 5).** Do: turn on Developer mode (Apps, 12345, your computer's
  address), make a distributor certificate with the TV's DUID in Certificate Manager, build with
  `TIZEN_PROFILE=<profile> npm run package -- tizen`, install with `sdb` and `tizen install-permit`
  (the guide's steps), start it. Look at: the install result (error 1010 is usually the signature), a
  screen at full size. Decides whether the signed `.wgt` is accepted. Note the model, year and Tizen version.
- [ ] **2. Is the app still there after a switch-off?** Do: power the TV off completely, on again. Look
  at: the app in the list. Samsung's FAQ says apps installed from Tizen Studio are removed on switch-off.
  Decides whether this route can be used at all for daily watching. Try standby too.
- [ ] **3. Can it reach a provider? (minutes 5 to 10)** Do: log in with your own provider. Look at: the
  message. A direct call may be blocked; the app then asks the Download API (GET only). Decides: the
  biggest unknown for Samsung. If a login needs a POST that is blocked, there is no way around yet.
- [ ] **4. The TV's keyboard.** Do: type in the login fields, Done, Cancel, the Speak key in Search.
  Look at: Done arrives as 65376 and Cancel as 65385, the keyboard closes, the focus ring returns.
  Decides whether `src/ui/components/Ime.ts` is right for Samsung.
- [ ] **5. Video and sound through AVPlay.** Do: play MP4, MKV, a 4K HEVC one, Dolby (AC3, EAC3) and DTS.
  Look at: picture, sound, seeking over HTTP, switching audio tracks, embedded subtitles. Decides what
  the AVPlay engine (`src/player/engine/AvplayEngine.ts`) can do. It has only run against a fake AVPlay.
- [ ] **6. Live TV.** Do: play a live MPEG-TS channel over HTTP for an hour, zap, open the guide.
  Look at: does it end by itself, how long a zap takes. Decides live playback on AVPlay.
- [ ] **7. The preview window.** Do: open the Home page and rest on a title, then the Live TV page.
  Look at: the small video inside the big picture with page content over it, and how many decoders run at
  once (film plus preview). Decides whether previews can exist on Samsung.
- [ ] **8. Remote keys.** Do: Back, Exit, channel keys, the channel list key (10073), Info, Guide, colour
  keys, media keys. Look at: the app's reaction. Decides the key table in `src/platform/tizen.ts` and the
  store's Back and exit rules.
- [ ] **9. Phone login.** Do: open the login screen. Look at: no QR code appears (not built). Type the
  login on the TV instead. Decides nothing yet; if you want the QR login, try a Tizen web service that
  listens on port 8765 (see the header of `src/setup/SetupServer.ts`) and ask Samsung.
- [ ] **10. A big catalog and text.** Do: the same as LG items 5 and 9. Decides IndexedDB, speed on a
  2018 to 2020 TV (Chromium 56 to 69), text positions and emoji pictures.
- [ ] **11. Keeping the data.** Do: reinstall the same version. Look at: login, profiles and history
  still there. Decides whether an update needs a new login. Also find out what happens when the
  certificate expires, and which privilege level the distributor certificate needs (`avplay`,
  `productinfo`, `download`).
- [ ] **12. The new-version note.** Do: install an older version, open the app with a newer version in
  `docs/install/lg.json`. Look at: the window "BoschTV x is here" with only **Later** and the Apps2Samsung
  line, and the dot on Settings. Decides nothing on the TV side; it only reads a list.

## VIDAA (on hold)

Do these only with a VIDAA TV at hand for ten minutes. If item 1 fails, stop: the app cannot work there
without a helper that this project does not have. Read `../platforms/vidaa/README.md` first.

- [ ] **1. Can a page call a provider? (minutes 0 to 10)** Do: open `platforms/vidaa/hello/index.html`
  from any web host in the TV's browser (the README's Owner to-do 2) and press the test buttons.
  Look at: the cross-origin `player_api.php` call (a provider without CORS headers), then the same page
  from an HTTPS address. Decides: the make-or-break question. A provider that sends no CORS headers may
  be blocked outright.
- [ ] **2. Plain-HTTP video.** Do: play a plain-HTTP stream from an HTTP page and from an HTTPS page.
  Look at: does it play or is it blocked as mixed content. Decides whether the app may be hosted over HTTPS.
- [ ] **3. How the app gets on the TV.** Do: try the bookmark, and `hisense://debug` and `Hisense_installApp`
  on current firmware. Look at: what still exists. Decides the install route (see the VIDAA install guide).
- [ ] **4. The engine and the keys.** Do: read the `ui` line of the test page (the user agent), then press
  every remote key. Look at: the Chromium version, and which keys arrive (Subtitle, Info, Menu and Exit
  may not). Decides the build target and the key table in `src/platform/vidaa.ts`.
- [ ] **5. Video and sound.** Do: MPEG-TS and HLS as `video.src`, AC3, EAC3, DTS, MKV, 4K, HDR, several
  audio tracks, embedded subtitles. Decides what the `<video>` engine can play.
- [ ] **6. Previews, memory and data.** Do: a video under page content, two videos at once, a large
  catalog, then restart the TV and update the firmware. Look at: memory kills (about 300 MB for an app),
  speed on a 1 GB chip, and whether the saved data survives. Decides whether the app is usable.
- [ ] **7. Text and pictures.** Same as LG item 9.

## Titan OS (Philips, JVC, Sharp)

Needs a TV with the DevView app and access to it from the Partner Portal. If item 1 fails, stop: the app
cannot work there without a helper that this project does not have. Read `../platforms/titanos/README.md` first.

- [ ] **1. Can a page call a provider?** Do: open the app's address in DevView and log in, once with the
  page on an HTTP address and once on HTTPS. Look at: does the login pass, and does a channel play. Decides:
  the make-or-break question, and whether the app may be hosted over HTTPS.
- [ ] **2. The keys.** Do: open `probe/index.html` from the same host and press every key, on a Philips and
  on a JVC or Sharp if there is one. Look at: Back (8 or 461), channel up and down (33 and 34). Decides the
  key table in `src/platform/titanos.ts`.
- [ ] **3. Leaving.** Do: press Back twice on Home. Look at: does the TV go to its own home screen. Titan OS
  asks for a question before leaving; the app says "Press Back again", as on Google TV.
- [ ] **4. Video and sound.** Do: a channel in H.264 and one in H.265, as MPEG-TS and as HLS; a film in MP4
  and one in MKV; AC3, E-AC3 and DTS sound; several sound tracks; 4K and HDR. Look at: MKV and DTS are not on
  Titan OS's list, and H.265 in MPEG-TS only as part of HLS.
- [ ] **5. What the TV says it is.** Do: read the version page in the app and the user agent in the probe.
  Look at: model, 4K and HDR against what the TV is. Decides `readAgent` in `src/platform/titanos.ts`.
- [ ] **6. Previews, memory and data.** Same as VIDAA item 6.
- [ ] **7. Text and pictures.** Same as LG item 9.

## On every TV

Whatever the TV, also check these once the first questions are answered:

- [ ] The film player: Play, pause, skip, "Skip intro", the next-episode card at the credits, and that the
  position is saved (leave and come back: "Continue").
- [ ] Speed (LG, VIDAA and Titan OS): the Speed button is hidden there until this is known. Play a film at 1.5 times
  (`playbackRate` on the video element, from the inspector) and listen: if the sound plays along at that
  speed, pass `speeds: SPEEDS` (the five speeds of the Android app, from `MseEngine.ts`) where
  `platform/webos.ts` makes its `Html5Engine`, and the button shows. On Samsung
  it stays off: AVPlay plays other speeds without sound.
- [ ] Subtitles drawn by the app: white with a black outline at the bottom, a line at the top when the file
  says so, italic and bold. Compare size and place with the Google TV app.
- [ ] Sport: a goal alert, the match panel and a goal clip, with a provider that has catch-up and a sport
  channel (the demo provider has no matches).
- [ ] Reminders and match alerts arrive only while the app is open. That is expected.
- [ ] Persian or Arabic (a provider in that language): titles, channel names and plots read from the
  right; a long title on one line shows its beginning and ends in … on the left; a short title on a tile
  starts where a Latin one does. Compare with the Google TV app ("Text: Persian, Arabic and Hebrew" in
  PORTING.md). The letters come from the TV's own fonts, as on Android.
