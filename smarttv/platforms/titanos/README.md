# BoschTV on Titan OS (Philips, JVC, Sharp)

Status: the app is built for Titan OS and runs on a laptop in Chrome pretending to be such a TV. **Nothing here
has run on a real Titan OS TV.** Facts marked `(docs: "Page")` come from that page of https://docs.titanos.tv,
read on 2026-12-31; `(checked here)` was run on this laptop; the rest says what it rests on.

## Verdict

**Buildable, and unlike VIDAA there is an open way in, but one question can still stop it: whether a page on the
TV may call an IPTV provider.**

1. **An app is a page at a web address.** You give Titan OS a URL; there is no package and no way to put a file on
   the TV yourself (docs: "Get your app on Titan OS"). So the app needs a permanent host. Nothing is set up.
2. **The network is the biggest risk.** BoschTV calls `http://provider/player_api.php` from a page on another
   address. A browser hands the answer over only if the provider allows it (CORS), and blocks plain-HTTP calls from
   an HTTPS page. Titan OS's guide says nothing about either, and nothing about an exception. If the TV follows the
   browser's rules, most providers will not work. A proxy would be a backend, which this project does not have.
3. **Testing on a TV needs their approval.** Your own address opens only in their app DevView, after Titan OS gives
   your partner account access (docs: "Testing your app"). There is no emulator.
4. **Films are at risk too.** MKV and DTS are not on the list of supported formats, and IPTV films are often MKV
   (see "Video, sound and subtitles").

## What the app does differently here

Everything is in `src/platform/titanos.ts`; the rest is the shared app.

| Subject | What is done | Why |
| --- | --- | --- |
| Provider calls | the browser's own `fetch`, tried once | a hosted page has nothing else |
| Back | codes 8 and 461 | 8 on Philips, 461 on JVC (docs: "Navigation"). Sharp's code is not listed |
| Channel up and down | codes 33 and 34 | (docs: "Navigation") |
| Info, Guide, Menu, Captions, Audio, Zoom | nothing | they never reach the page (docs: "Navigation") |
| Closing the app | `SmartTvA_API.exit()`, else `window.close()` | the TV's own object, where it has one |
| Model, 4K | read from the user agent | (docs: "User Agents") |
| HDR | the browser's `(dynamic-range: high)` | whether these TVs answer it truthfully is unknown |
| Login by phone (QR) | not there | a page cannot listen on the network |
| Voice search, home screen rows | not there | voice search is not open to apps (docs) |

**No Titan SDK.** `@titan-os/sdk` would tell the key codes and the TV's abilities. It also loads code from
titanos.tv, sends reports there and reads the TV's advertising id. The app needs little of it, and the guide allows
reading the user agent instead. If the user agent turns out to be wrong on a real TV, this is the place to look again.

**Leaving the app is an open point.** Titan OS's test asks for a question before the app closes ("Do you want to
exit?"). BoschTV shows "Press Back again to close BoschTV", as on Google TV, because all TVs must look the same.
Their testers may refuse that. It is the owner's choice: ask Titan OS, or add a question on this platform only.

## Checked on this laptop (2026-12-31)

The built app in Chrome with the user agent and key codes of a Philips and of a JVC, against the demo provider:

- With the browser's normal rules the login fails, over HTTP and over HTTPS: "blocked by CORS policy". The app says
  "That didn't work". This is what a TV that follows those rules will do with most providers.
- With those rules switched off: login, Home, the TV guide, a live channel playing, channel up and down, and leaving
  from Home (first Back shows the message, the second calls `SmartTvA_API.exit()`, a fake here).
- Chrome 84 (the engine of the 2020-2022 Philips sets, in `tools/engines`) starts the app and draws the login screen
  without errors. Nothing beyond that screen was tried in it.

Not tried here: films as Titan OS, sound formats, HDR.

## Engines

| TV | Chrome |
| --- | --- |
| Philips 2020-2022 (Saphi, looked after by Titan OS) | 84 |
| Philips 2023-2024 | 112 |
| Philips 2025-2026, JVC 2025, Sharp 2026 | 122 |

(docs: "Device Specifications".) The shared build is made for Chrome 53 and newer. Memory is 1 to 3 GB. The page is
720p or 1080p; video goes up to 4K. Storage is `localStorage`, 5 to 10 MB, tied to the page's address
(docs: "Cookies & Local Storage"): if the address changes, the saved login, history and list are gone.

## Video, sound and subtitles

From "Media Specifications", for what the TV plays by itself:

- Films: MP4 with H.264 or H.265. **MKV is not listed.**
- Live TV: MPEG-TS with H.264; HLS with H.264 or H.265. H.265 in plain MPEG-TS is not listed. The live player already
  tries the other form when the first one fails.
- Sound: AAC, MP3, AC-3, E-AC-3, AC-4. **DTS is not listed.**
- Subtitles inside a file or an HLS stream are not handed to the page. Downloaded subtitles are drawn by the app and
  do not depend on the TV. So the subtitle list shows only downloaded ones (`embeddedText: []`).

Not listed does not mean it fails; only a TV can tell.

## Develop on a laptop

```sh
cd smarttv
npm run build -- titanos
platforms/titanos/scripts/dev.sh                 # as a Philips of 2025, on http://127.0.0.1:8205
platforms/titanos/scripts/dev.sh --ua jvc        # or sharp, or saphi
platforms/titanos/scripts/dev.sh --https         # over HTTPS, to see plain-HTTP calls being blocked
platforms/titanos/scripts/dev.sh --relaxed       # past a provider without CORS headers; NOT how a TV behaves
platforms/titanos/scripts/dev.sh stop
```

It changes only the user agent and the keys; the engine is your own Chrome. For an old engine see `tools/engines`.
Keys: arrows and Enter as they are, Esc = Back (461 as a JVC, else 8), `=` and `-` = channel up and down, `p` play,
`o` pause, `k` play/pause, `s` stop, `[` and `]` rewind and forward, F1 to F4 = the colours. The helper
(`scripts/devkeys.js`) is added by the laptop's server and is never in a build.

`npm run package -- titanos` writes `dist/titanos-hosting.zip`: unzip it on the host.

## On a real TV

1. Account at https://partners.titanos.tv, then ask there for DevView access. Titan OS has to approve it; on their
   forum a developer wrote of waiting for months.
2. Add the app's address to the Sandbox, open DevView on the TV and pair it with the code on the screen
   (docs: "Testing your app").
3. Look inside with `chrome://inspect` (docs: "Debugging your app"): Philips 2023 and newer, switch on "Enable Debug
   Mode" in DevView's settings, port 9222 or 7001; JVC, always on, port 4725; Philips 2020-2022 need special firmware.
4. Work through [the checklist](../../docs/real-tv-checklist.md), "Titan OS". `smarttv/probe/index.html` on the same
   host shows the user agent and every key code.

## Publishing

In the Partner Portal, "Add new app": a test address, a test login, the pictures and texts. Then an intake test, a
full test and terms with their business team; they say 2 to 4 weeks (docs: "Submit App for QA and launch").
Whether they take an IPTV player is not known. Pictures are in `store/`, made from the app's logo by
`npm ci && node scripts/make-pictures.mjs` in this folder, to the sizes in "App Assets":

| File | Size |
| --- | --- |
| `store/icon-main.png` | 1024x1024 |
| `store/icon-store.png` | 1920x1080 |
| `store/background.png` | 3840x2160 |
| `store/logo.png` | 1200x1200, transparent |

Still missing: at least one screenshot of 1920x1080, without posters or channel logos of others.

## For the owner to decide or do

- A host with a fixed address, and whether it is HTTP or HTTPS (see "Verdict", point 2: over HTTPS every
  plain-HTTP provider is likely blocked).
- The Titan OS partner account and the request for DevView.
- The question before closing the app.
