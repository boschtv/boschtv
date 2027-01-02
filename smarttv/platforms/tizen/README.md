# BoschTV on Samsung Tizen TV

Status: the package builds and signs on this Mac. The Samsung TV Simulator runs the app here (login screen, remote keys) since 2026-12-18; see "Simulator versus a real TV". The simulator is not a Samsung TV engine, so nothing has run on a real Samsung engine yet. Notes marked `(checked here)` were tried on this Mac (2026-12-17 unless a date is given). Notes marked `(docs: URL)` come from the page named. Notes marked `(community: ...)` are forum or project reports and are less reliable.

The AVPlay player API is covered in [AVPLAY.md](AVPLAY.md) (desk research, not verified on a TV). Test results are in [proof/results.md](proof/results.md).

Files: `config.xml.template` (the app manifest), `hello/` (test page), `icons/`, `scripts/`, `proof/`.

## Develop on a laptop

```sh
cd smarttv/platforms/tizen
scripts/setup.sh                 # checks Tizen Studio CLI, JDK 17, simulator; makes a local author certificate profile
scripts/package.sh               # builds ../../dist/BoschTV-tizen-<version>.wgt from ../../dist/tizen (or hello/)
scripts/package.sh path/to/dir   # same, from any folder with index.html
scripts/make-samples.sh          # makes and serves an HLS and a TS sample on :8095 (needs the demo provider on :8089)
scripts/run-chrome-fallback.sh   # runs hello/ in desktop Chrome, writes proof/chrome.png and proof/chrome-log.txt
scripts/run-simulator.sh [dir] [port]   # Samsung TV Simulator, inspector on port 9433 (see "Simulator versus a real TV")
scripts/inspect.sh [port]        # opens the simulator's inspector in Chrome
scripts/screenshot.sh [png]      # screenshot of the simulator window through its debug port
scripts/stop-simulator.sh
```

- Tizen Studio CLI 2.5.25 and the TV Extension 10.0 tools are installed in `~/tizen-studio` (checked here). The CLI needs `JAVA_HOME` set to JDK 17; `scripts/env.sh` does that (checked here).
- `scripts/package.sh` signs with the profile `boschtv-local` (an author certificate made by `tizen certificate`, password only for this local file). The result is a valid, signed .wgt (checked here). A real TV will refuse it (see "Getting it on a TV").
- `package.sh` copies the folder, writes `config.xml` (version from `version.properties`) and `icon.png` next to `index.html`, and runs `tizen package -t wgt`.
- `npm run package -- tizen --unsigned` (in `smarttv/`) writes `dist/BoschTV-tizen-<version>-unsigned.wgt` without a signature and without Tizen Studio. This is the file a release carries as `boschtv-samsung.wgt`; the owner signs it for their own TV with `tizen package -t wgt -s <profile> -- boschtv-samsung.wgt` (see `docs/install/samsung.md`).
- Port 9433 is used for the simulator inspector because 9333 belongs to the webOS flow.
- Node needs `export NODE_EXTRA_CA_CERTS=/etc/ssl/cert.pem` on this Mac for any network use; the scripts set it.

## How the app keeps itself up to date

A Samsung TV installs only a package its owner signed for it, so the package stays and the app keeps newer versions itself:

- `index.html` of the package loads only `files.js` (what is in the package, with sha256) and `boot.js`, the starter (`src/boot/`). The starter opens the newest version that works: a downloaded one (IndexedDB `boschtv-versions`, opened as `blob:` scripts, fonts and pictures) or the one in the package. `scripts/tizen-versions.mjs` makes both files during `npm run build -- tizen`.
- A minute after the app opened, and every six hours, `src/platform/tizenUpdate.ts` reads `https://boschtv.github.io/boschtv/samsung/update.json` and downloads what this TV does not have, checked by sha256. It opens at the next start.
- The website gets those files from `boschtv-samsung-update.zip` of the release that `docs/install/lg.json` names (`.github/workflows/website.yml`).
- A version that does not say that it opened is tried three times, or given up after a minute when it hangs; then the one before it is back, and the app waits for the next release (`src/boot/versions.ts`).
- Changes to `config.xml`, the icon or `src/boot/` reach a TV only with a new package. When a version needs such a change, raise `BOOT` in `src/boot/versions.ts`: TVs with an older package then ask for it to be installed by hand.

Tried in desktop Chrome, in Chromium 63 and 85 (`tools/engines`, from `file://`) and in the simulator (2027-01-02). `e2e/samsung-update.spec.ts` goes through it with the built app. **Not on a real Samsung TV yet.**

## How provider calls are made

The shell (`src/platform/tizen.ts`) tries the direct call first. If it fails the way a blocked cross-origin call fails (a `TypeError` while the TV is online), a **GET** goes through the TV's **Download API** and the shell remembers, per host, to keep doing so for the session. The Download API fetches with the platform's own HTTP client, so it has no CORS rule. It needs the privilege `http://tizen.org/privilege/download`, which Samsung lists as public level (docs: https://developer.samsung.com/smarttv/develop/api-references/tizen-web-device-api-references/download-api.html), and the two public file privileges to read the file back (`filesystem.read`, `filesystem.write`); all three are in `config.xml.template`. The shell starts the download into `downloads`, opens the file when it completes, reads it as UTF-8 text, deletes it, and hands the text back as a normal `Response` (status 200). A failed download becomes the original `TypeError`.

Limits, plainly: only GET (the Download API cannot carry a POST body, which stays a direct call); the answer is read as one string, so a very large catalog uses that much memory once; the status code and headers of the provider are not visible (a refusal such as a full line arrives as a failed download); the TV must have the `download` feature (`tizen.systeminfo.getCapability('http://tizen.org/feature/download')`, not checked in code). **Nothing of this was run on a Samsung TV.** The unit tests use fakes of `tizen.download` and `tizen.filesystem`; the reading step (`File.openStream` with `read(bytesAvailable)`) is written from the docs.

`webapis.js` (product info, AVPlay, screensaver) is the TV's own script: `scripts/package.sh` puts `<script src="$WEBAPIS/webapis/webapis.js">` first in `<head>` of the packaged `index.html`.

## Simulator versus a real TV

| Tool | Runs here? | Engine | What it cannot show |
|---|---|---|---|
| TV Web Simulator (`tools/sec-tv-simulator`, version 10.0.6) | Yes, with a new profile per run and `--file=<dir>/index.html` (checked here, 2026-12-18; `proof/simulator-login.png`) | NW.js 137 (Chromium 137), x86_64 only, through Rosetta 2; reports itself as Chrome/55 (checked here: package.json) | No real AVPlay: HLS is "simulated with dummy videos", no DRM, some APIs return dummy values; web security is off, so it cannot prove CORS behaviour (docs: https://developer.samsung.com/smarttv/develop/getting-started/using-sdk/tv-simulator.html) |
| TV Emulator (`TV-SAMSUNG-Public-Emulator`) | No. Not installed; it is an x86 QEMU image needing HAXM/KVM/WHPX, which an Apple Silicon Mac lacks | Real Tizen TV image | Samsung staff told developers on the forum it is not supported on M1 Macs (community: https://forum.developer.samsung.com/t/tizen-studio-and-mac-os-issues/9279). I did not install it. |
| Desktop Chrome (fallback, `run-chrome-fallback.sh`) | Yes (checked here) | Chrome 159 | Everything Samsung: no `webapis`, no `tizen`, different codecs (no AC3/EAC3, no raw .ts) |
| A real TV | Not available | The TV's own Chromium + AVPlay | Nothing; it is the only real test |

Why the simulator hung on 2026-12-17, and the fix (checked here, 2026-12-18, read in its `ripple.js` and reproduced):
- The simulator reads its command line only on the first start of a profile. After that a saved `first_startup` flag makes it reuse the saved `startup_param`. A second launch while one is running also sets that flag ("Opening in existing browser session").
- The default profile (`~/Library/Application Support/tizen tv web simulator`) had saved `platform: "tv"`. The simulator only knows `tizentv`, so `platform.current()` is undefined and `getCurrentDevice` throws `Cannot read properties of undefined (reading 'id')`. A copy of that profile gives the same error; a new empty profile does not.
- `--file` must name an `.html` or `.wgt` file. A folder gives "Please use wgt or html file". The `.html` needs `config.xml` next to it.
- `run-simulator.sh` now stages the app with `config.xml`, makes a new profile in `.cache/sim-profile` on each run, and passes `--file=<stage>/index.html`. It then opens our app directly. The first start under Rosetta 2 takes up to a minute before port 9433 answers.
- The simulator copies the app into its own `app.nw/appLauncher/app/` folder, so it writes inside `~/tizen-studio`. `SIM_DIR=<copy of tools/sec-tv-simulator>` runs a copy instead (the check on 2026-12-18 used such a copy, byte-identical, made with `cp -c`).
- It ignores a plain `kill`; `stop-simulator.sh` follows with `kill -9` and stops left-over helper processes.
- What the app sees in it: user agent `Mozilla/5.0 (SMART-TV; Linux; Tizen) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/55.0.2883.75 Safari/537.36 Tizen`; `window.tizen` and `window.webapis` are simulator objects (`webapis.avplay`, `tizen.tvinputdevice` present); `webapis.productinfo.getModel()` gives `UKS9000`, firmware `T-HKPAKUC-0000.0`; `tizen.systeminfo` platform version `5.0`. These are dummy values, not a real TV.
- Keys sent through the debug port (`cdp.mjs key`) reach the app after the app frame has focus (`document.getElementById("document").contentWindow.focus()`): arrows move the app's focus ring (`proof/simulator-arrows.png`), Enter on "Log in" with empty fields shows "Enter server, username and password." (`proof/simulator-enter.png`).
- Samsung's simulator page only describes Windows and Ubuntu; none of the Samsung pages read on 2026-12-18 mention Apple Silicon (see `proof/results.md`).
- Films play there (checked here, 2026-12-18: the test provider's film, `#bench/vod`). Its `webapis.avplay` is a stand-in that plays through a desktop `<video>` element: at the first `open()` it takes our `<object type="application/avplayer">` off the page (or adds its video to the page's end) and positions that video with `setDisplayRect`. `AvplayEngine` measures the picture's place from its holder when the object is gone, so the film shows full size (it was 1 by 1 pixel before). The stand-in's `open()` throws `InvalidStateError` when it finds our object on the page while closed; the engine's retry then opens it. A real TV keeps the object and draws the video behind the page. The white patch in the top left of the letterbox is the desktop browser drawing that object; a TV does not.

## TV engine by model year

From Samsung's web engine page (docs: https://developer.samsung.com/smarttv/develop/specifications/web-engine-specifications.html):

| Model year | Tizen | Web engine |
|---|---|---|
| 2026 | 10.0 | Chromium M130 |
| 2025 | 9.0 | Chromium M120 |
| 2024 | 8.0 | Chromium M108 |
| 2023 | 7.0 | Chromium M94 |
| 2022 | 6.5 | Chromium M85 |
| 2021 | 6.0 | Chromium M76 |
| 2020 | 5.5 | Chromium M69 |
| 2019 | 5.0 | Chromium M63 |
| 2018 | 4.0 | Chromium M56 |
| 2017 | 3.0 | Chromium M47 |
| 2016 | 2.4 | WebKit r152340 |
| 2015 | 2.3 | old WebKit |

From 2023 models on, TVs can get OS upgrades, so the year no longer fixes the Tizen version. Detect features. The simulator README says the 2025 target is Chromium 130, which disagrees with the table above; I could not settle which is right (checked here: simulator README).

The shared app is built as a classic-script bundle. For Chromium 56 (2018) the build target must be ES2015 or lower, with polyfills for `fetch`/`Promise` pieces that are missing. Service Workers exist only from Tizen 10.0 (docs: web engine page).

`config.xml` uses `required_version="5.0"` (2019 and newer). I chose it because the 2018 and 2017 engines (Chromium 56 and 47) are old enough to make a React 18 build risky. Lower it to `4.0` to include 2018 TVs; the store lets the version go down to the model groups Samsung supports (docs: https://developer.samsung.com/smarttv/develop/distribute/launch-checklist.html says API version selects model years).

## Remote keys

Auto-detected, no registration: arrows 37 to 40, Enter 13, Back 10009. Everything else must be registered with `tizen.tvinputdevice.registerKey(name)` or `registerKeyBatch([...])`, best in `onload` (docs: https://developer.samsung.com/smarttv/develop/guides/user-interaction/remote-control.html).

| Key | Name: code |
|---|---|
| Numbers | 0..9: 48..57, Minus 189 |
| Channel | ChannelUp 427, ChannelDown 428, ChannelList 10073, PreviousChannel 10190 |
| Volume | VolumeUp 447, VolumeDown 448, VolumeMute 449 (the TV also handles these itself) |
| Colour | ColorF0Red 403, ColorF1Green 404, ColorF2Yellow 405, ColorF3Blue 406 |
| Media | MediaPlayPause 10252, MediaPlay 415, MediaPause 19, MediaStop 413, MediaRewind 412, MediaFastForward 417, MediaRecord 416, MediaTrackPrevious 10232, MediaTrackNext 10233 |
| Other | Menu 18, Info 457, Guide 458, Tools 10135, Source 10072, Exit 10182 |

- The Back/Exit key sends Back on a click and Exit on a long press (docs: remote-control page). Register Exit to receive it.
- The docs do not say what the app must do on Back. Samsung's certification rule (community, not read on the official page): Back on the start screen must close the app (`tizen.application.getCurrentApplication().exit()`); Back elsewhere goes one screen back; never trap the user. Check the "Certification Defects Q&A" in the Seller Office before submitting.
- `hello/index.html` registers every key from `getSupportedKeys()` and logs each press, so the first TV session shows the real codes. Not yet run on a TV.

## App life cycle

Details and recipes for hide/show and AVPlay are in [AVPLAY.md](AVPLAY.md) section 5.10 and 5.9. Short version:
- Launch: the TV opens `index.html` from the package. `<tizen:setting background-support="disable">` is set, so the app is not kept running in the background.
- Hide/show: the page gets `visibilitychange`; it also fires on exit (docs, as quoted in AVPLAY.md). On hide, call AVPlay `suspend()`; on show, `restore()`. Keep a timeout and a full reopen as fallback.
- Relaunch with parameters: through `tizen.application` launch requests with app control data; not tried and not covered in the docs I read.
- Screen saver: `webapis.appcommon.setScreenSaver(SCREEN_SAVER_OFF)` while playing and `_ON` after (community: TOAST player, via AVPLAY.md). Whether AVPlay blocks the screen saver by itself is not confirmed.
- Leaving: `tizen.application.getCurrentApplication().exit()`.

## Pointer

Samsung's Smart Remote can act as a pointer, and the TV browser shows a cursor. I found no documented way for an app to hide it. Not checked here, not read in docs. Test on a TV; the app should work with arrow keys alone and ignore the pointer.

## Storage

- localStorage and IndexedDB work in Chrome (4 MB localStorage accepted in 1 MB steps, 5 MB IndexedDB record, quota 10 GB) (checked here, Chrome only, not a TV). The TV's own limits are not documented; `hello/` has a button that measures them. Run it on a TV.
- Keep user data small and in IndexedDB. Installing a newer version removes the old one (docs: https://developer.samsung.com/smarttv/develop/getting-started/using-sdk/tv-device.html), so whether web storage survives an update is not documented. Plan for it not to, until a TV shows otherwise. A store update through the Seller Office is an update of the same package id and may behave differently from `tizen install`.
- The system may clear app data if the user uninstalls the app or resets the TV. Not documented beyond that.

## Network

- External servers must be allowed in `config.xml`: the internet privilege plus an access element. `config.xml.template` has `http://tizen.org/privilege/internet` and `<access origin="*" subdomains="true"/>` (docs: https://developer.samsung.com/SmartTV/develop/guides/fundamentals/configuring-tv-applications.html, forum answers).
- A packaged app runs from `file://` with an origin the server sees as `null` or `file://`. Whether plain-HTTP, non-CORS API calls then work on a real TV is not settled by the docs. Forum threads report both outcomes; one developer saw it work in the simulator but fail on a TV (community: https://forum.developer.samsung.com/t/battling-cors-on-web-app/29446). The simulator cannot answer this (web security is off). Button (a) in `hello/` tests it. This is the first thing to run on a TV.
- Fallback if the TV blocks it: AVPlay fetches media itself without CORS. For the JSON API, there is no backend allowed; the only options are a different request type or a different origin. Not solved here.
- Mixed content: I found no statement for packaged apps. Test (b) and (a) together on a TV.
- The manifest also carries a content security policy that allows everything (`default-src *`), so inline scripts and `http:` calls are not blocked by the app's own policy.

## Video

Use AVPlay (`webapis.avplay`) for all playback. The reasons, API and traps are in [AVPLAY.md](AVPLAY.md): it is the only route for MPEG-TS over HTTP, AC3/EAC3, multiple audio tracks and embedded subtitle events. `<video>` is the fallback for MP4/HLS only.

Facts from Samsung's 2023 video specification (docs: https://developer.samsung.com/smarttv/develop/specifications/video-specifications.html; other years are on sibling pages I did not read):
- Containers: MKV, MP4, TS, AVI, MOV, WebM and more. HEVC only in MKV, MP4 and TS.
- Video: H.264, HEVC (Main, Main10), AV1, VP9, VP8, MPEG-2 and more.
- Audio: AAC, HE-AAC, MP3, AC3, DD+ (EAC3), Opus, Vorbis. DTS is not supported "since 2023 TV models running Tizen 7.0". For older years see the year pages and AVPLAY.md section 7.
- 4K: depends on the model tier; the 2023 table lists H.264 up to 4096x2160 at 60 fps and HEVC to 8K on top tiers, and "H.264 codec supports up to FHD" on MSE.
- MSE/EME: Widevine Modular from Tizen 2.4; PlayReady up to v4.5.
- Speed: AVPlay speed is whole steps only (x1, x2, x4 ...) and users report no sound at x2 (AVPLAY.md section 6).
- Small preview with page content over it, and how many videos at once: AVPLAY.md sections 9 and 12. An AVPlay instance and a `<video>` cannot play at the same time (doc quoted there). In Chrome, page text draws over a `<video>` fine (checked here, not a TV).
- Chrome could not play raw MPEG-TS (checked here). That says nothing about the TV.
- Known trap: hide/show must use `suspend`/`restore`, not `pause`/`play` (AVPLAY.md).

## Getting it on a TV

### (a) Developer / sideload route

1. Make a Samsung account at https://account.samsung.com.
2. Install Tizen Studio (or the CLI tools in `~/tizen-studio`) and the Certificate Manager (installed here).
3. In Certificate Manager, create a Samsung certificate profile: sign in with the Samsung account, create an author certificate, then a distributor certificate that lists the TV's DUID (TV menu: Support > Contact Samsung > Unique Device ID) (docs: https://developer.samsung.com/smarttv/develop/getting-started/setting-up-sdk/creating-certificates.html). The command line cannot do the Samsung sign-in; the Certificate Manager is a GUI. (The docs page does not describe a command-line way.)
4. On the TV: Smart Hub > Apps, type 12345 on the remote, switch Developer mode on, enter this Mac's IP, restart the TV (docs: tv-device page above).
5. Build the package with the Samsung profile, because a package is signed when it is built: `TIZEN_PROFILE=<your Samsung profile> npm run package -- tizen` (in `smarttv/`). Then `scripts/tv-install.sh <tv-ip>`: it connects (`sdb connect`), sends the permission to install (`tizen install-permit -t <target>`; community: jellyfin-tizen README) and installs with Samsung's documented form (`tizen install -n <file> -t <target> -- <folder>`). The steps for a person, with what can go wrong, are in `docs/install/samsung.md`.
6. `scripts/tv-launch.sh <tv-ip> debug` starts it and prints the inspector port.

Limits:
- The distributor certificate binds the app to the DUIDs in it. Its lifetime is not stated in any Samsung page I could read; I could not confirm "one year". Plan to re-sign and reinstall when it expires (not verified).
- Developer mode must stay on; installing over USB is no longer supported (docs: tv-device page).
- Which model years allow Developer mode is not listed on the page I read. The sideload method is reported to work on Tizen TVs (2015 and newer); Orsay (pre-2015) TVs are not supported (community: Samsung-Jellyfin-Installer).

### (b) Store route (TV Seller Office)

- Account: Samsung account, then Seller Office membership. New members are Public Sellers, who may launch only in the United States. Partner Sellers can launch elsewhere after an offline contract with Samsung and approval by a Content Manager (docs: https://developer.samsung.com/tv-seller-office/guides/membership/becoming-seller-office-member.html). So a worldwide release needs a Samsung partner contract.
- Cost and review time: not stated on the pages I read.
- Rules that matter (docs: launch checklist page above): privacy policy URL if personal data is collected; each upload needs a higher version signed with the same author certificate; the title in `config.xml` must match the Seller Office title; use of a privilege without permission is blocked at the pre-test step. Four JPEG screenshots under 500 kB, a UI description file, test credentials that allow full testing, a logo and background image.
- IPTV: I found no Samsung policy page that covers IPTV players. Reviewers need a way to test the app, and an app that ships no content has nothing to show; the demo provider (`tools/demo-provider`) can serve as the test account. Ask the Seller Office 1:1 Q&A before relying on this.
- The privileges in `config.xml.template` are: internet, tv.inputdevice, application.launch, avplay, productinfo, display. `productinfo` is listed in the checklist as meant for Samsung Checkout billing; remove it unless the app calls product info (not used yet).

### (c) Other routes people use

- Community installers that wrap the same sdb/Tizen CLI steps: Docker images such as `nbubash/tizen-wgt-install` and a "Samsung Jellyfin Installer" desktop app. They still need Developer mode, the TV's IP, and a certificate (community: forum.jellyfin.org, hub.docker.com). I did not run them. Same DUID and expiry limits apply.
- Samsung's hosted web app mode (a URL instead of a package): not supported in the simulator, and not used here.

## Only a real TV can prove

- That the app installs and starts at all with a distributor certificate.
- That plain-HTTP JSON calls without CORS headers work from the packaged app (button a).
- That AVPlay plays live MPEG-TS over HTTP without end, 4K HEVC, AC3/EAC3 and DTS audio, audio-track switching, embedded subtitles, and seeking in MKV/MP4 over HTTP range requests.
- Key codes and that Back/Exit follow the store rules.
- Whether localStorage/IndexedDB data survives an update.
- Whether a small AVPlay window with page content over it works, and how many decoders run at once.
- Performance of the React bundle on a 2018 to 2020 TV (Chromium 56 to 69).
- Screen saver and pointer behaviour.

## Owner to-do

1. Create a Samsung account (https://account.samsung.com). Free.
2. Decide the markets. A Public Seller can only publish in the United States; anything wider needs a partner contract with Samsung.
3. Get a Samsung TV (2019 or newer ideal), note its model, year and Unique Device ID (Menu > Support > Contact Samsung > Unique Device ID), and put it on the same network as the Mac.
4. Open Tizen Studio's Certificate Manager (`~/tizen-studio/tools/certificate-manager`), sign in, make an author and a distributor certificate with that DUID. This step needs the Samsung login and cannot be scripted.
5. Turn on Developer mode on the TV (Apps, 12345, this Mac's IP, restart).
6. Build with `TIZEN_PROFILE=<your Samsung profile> npm run package -- tizen`, run `scripts/tv-install.sh <tv-ip>`, then `scripts/tv-launch.sh <tv-ip> debug`, press the buttons in the test page, and send back the log.
7. Only after the sideload works: apply for a Seller Office account, read the 1:1 Q&A about IPTV players, and prepare screenshots, privacy URL and a test account.
