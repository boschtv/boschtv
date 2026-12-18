# BoschTV on VIDAA (Hisense, Toshiba, Sharp)

Status: research done, dev loop built (see the end). Every claim is marked `(checked here)` or `(docs: URL)`.
Where the only source is a forum post or a third-party project, it says so. Treat those as hints, not facts.

## Verdict

**Cannot ship in the official store without a partner contract. An unofficial install for people who accept the risks is possible, but it has limits that may stop the app from working at all.**

Reasons:

1. **There is no open developer program.** VIDAA has no public self-service portal. You apply as a content partner, get approved, are assigned an engagement manager, and may have to sign a contract and pay an annual fee. The amounts are not published. (docs: https://www.vidaa.com/?p=4097 as summarised by search; https://help.muvi.com/?p=71740, a vendor page, not VIDAA itself). I could not open the VIDAA partner page itself (HTTP 404 from this laptop), so the exact terms are unconfirmed.
2. **A hosted web app is a page at a URL.** VIDAA's own guide calls the hosted app "recommended": the TV opens a URL, there is no package to sign for a web app. (docs: VIDAA "WebApp Development Technical Guide" rev 2.3.5, 2020, section 1.2, kept in the Internet Archive: https://web.archive.org/web/2023/https://www.vidaa.com/wp-content/uploads/2020/12/WebApp_Development_Guide_for_VIDAA.pdf ; the original URL now returns 404, checked here). So the app needs a permanent host. That is a decision for the owner (see Owner to-do). Nothing is set up.
3. **The make-or-break rule is the network.** The guide says the engine applies the same-origin policy and that active mixed content is "not allowed" and is "blocked by the browser engine" (docs: guide sections 6.5, 6.6). BoschTV must call `http://provider/player_api.php` from a page on another origin, and the provider sends no CORS headers (checked here: the demo provider sends none). So, in a normal Chromium behaviour, the call is blocked unless the provider sends CORS headers. If the app page is served over HTTPS, plain-HTTP calls and plain-HTTP streams are also blocked as mixed content. I found no VIDAA-specific exception, no flag in the install form to relax web security, and no IPTV player in the VIDAA store that shows how it is done. **Nobody has proved on a real TV what happens.** This is the single biggest risk.
4. **Without a backend the only workarounds are weak.** Options: (a) host the page over plain HTTP so mixed content disappears (not allowed for the store: the guide says apps "should be protected with HTTPS"), but CORS still blocks the API unless the provider allows it; (b) a small proxy on the user's LAN, which is a backend the owner has ruled out; (c) accept that it only works with providers that send CORS headers (some do, many do not). None of these is a clean product.
5. **Old engines.** VIDAA U6 runs Chromium 88 (third party report, GitHub issue behind https://github.com/NoobyGains/stremio-vidaa-tv/blob/gh-pages/docs/SYNC.md). 2020 models run Chromium 77 (docs: guide section 3). 2023+ firmware reports Chrome 111 (docs: https://deviceatlas.com/blog/list-smart-tv-user-agent-strings). React 18 and Vite output must be built for Chromium 77 to be safe on all.
6. **Video is the strong part.** Native video handles H.264, H.265, AC3 and EAC3 in MP4 and MPEG-TS, plus DTS (docs: guide sections 4.3, 4.4, 4.6). In-band subtitles are not supported for progressive files and HLS, only out-of-band (docs: guide 4.7). Multiple audio tracks are not documented.

What the owner would have to decide:

- Is an unofficial install acceptable, with a clear "may not work, depends on your provider" note? If yes, the work is a normal web build for Chromium 77/88 plus a one-page install guide.
- If an official store listing matters: contact VIDAA as a partner (email in the Owner to-do), and be ready for a contract, fees, and a review of an app that ships no content. No answer exists yet on whether VIDAA accepts an IPTV player at all.
- Who hosts the static files, and on which URL. It must be stable: if the URL changes, every installed tile breaks.
- Before spending more: get one real VIDAA TV (or a friend's) and run `hello/index.html` through the install route below. It answers the CORS and mixed-content questions in ten minutes.

## How provider calls are made

`src/platform/vidaa.ts` makes the call with the browser's own `fetch`. There is nothing else to try: a hosted page has no helper, no manifest and no privilege for a way around (see Network). If the TV blocks the provider's cross-origin answer, only providers that send CORS headers work. The shell keeps every call in `platform.fetch`, so a proxy or another fix can be added in one place later. Unit tests check that a blocked call is not retried and that the device and key mapping work.

## Manifest and icons

A VIDAA hosted app has **no manifest and no package**: the TV stores a name, a URL and three icon URLs (Thumbnail, IconSmall, IconLarge) typed into the install form (docs: guide section 2). There is no app id and no version field, so `version.properties` does not apply. The icons are made from the app's own logo by `scripts/make-icons.mjs` into `icons/` (390x220, 154x154, 320x320) and must be hosted next to the app: `scripts/package.sh` puts them in `vidaa-icons/` in the zip.

## Develop on a laptop

There is no official VIDAA simulator or emulator, no SDK download, and no account-free tool. (docs: guide chapter 9 lists only real TVs with serial cables and debug firmware; the guide is partner material.) The nearest loop is Google Chrome at 1920x1080 with the VIDAA user agent.

```sh
cd smarttv/platforms/vidaa
scripts/setup.sh                 # checks Chrome, python3, ffmpeg, openssl; makes sample media
scripts/dev.sh                   # serves hello/ on http://127.0.0.1:8095 and opens Chrome
scripts/dev.sh ../../dist/vidaa  # serve a build folder instead
scripts/dev.sh --https           # open the page over HTTPS (self-signed, port 8196)
scripts/dev.sh --ua u4|u6|u9     # pick the engine user agent (default u6)
scripts/results.sh --provider <laptop-lan-ip>:8089   # run all tests headless, print the report
scripts/screenshot.sh            # headless screenshot to proof/
scripts/inspect.sh [tv-ip]       # DevTools of the laptop page, or of a TV in debug mode (port 9226)
scripts/package.sh               # zip of the static files + launcher icons for a host
```

See `scripts/` for the details. The Chrome window runs with its own profile folder, so your normal Chrome is untouched.


Keys on the laptop. `scripts/dev.sh` adds a helper (`scripts/devkeys.js`, laptop only, never in a build) that turns keys into VIDAA codes:

| Laptop key | Sends | VIDAA key |
|---|---|---|
| arrows, Enter, Backspace | 37-40, 13, 8 | arrows, OK, Back (real codes) |
| Esc | 8 | Back |
| F1 F2 F3 F4 | 403 404 405 406 | red, green, yellow, blue |
| P / O / K / S | 415 / 19 / 463 / 413 | play / pause / play-pause / stop |
| [ and ] | 412 / 417 | rewind / fast forward |
| = and - | 427 / 428 | channel up / channel down |
| 0-9 | 48-57 | numbers (real codes) |

It also defines fake `Hisense_*` functions (device id, model, 4K, HDR, resolution) so code that calls them can run. They return made-up values.
Real remote layouts differ by model; the table of real codes is in **Remote keys**.

## Simulator versus a real TV

- There is **no simulator** for VIDAA. Google Chrome with a VIDAA user agent is a stand-in. (checked here: no download or SDK found; docs: the guide only describes real TVs, serial cables and debug firmware, chapter 9.)
- Chrome here is a modern Chromium (about 14x). VIDAA TVs run Chromium 77 (2020), 88 (U6) or 111 (VIDAA 9). The user agent string changes what a page *reads*, not what the engine *does*. So syntax and APIs newer than the TV's engine will work on the laptop and break on the TV. Build for the oldest engine (see the table) and check with a transpile target, not by eye.
- Chrome cannot show: the TV's video chip (codec list, AC3/EAC3/DTS, 4K, HDR, MPEG-TS and HLS natively), the real memory limit (about 300 MB for the app, docs: guide 6.1), the CPU speed, overscan, the on-screen keyboard, the remote, the launcher, and any VIDAA-specific network rule. (checked here: Chrome here says `canPlayType` AC3 and EAC3 are not playable; the VIDAA guide says they are.)
- What it does show truthfully: layout at 1920x1080, key handling, CORS behaviour of a stock Chromium (a no-CORS provider is blocked, checked here), storage code paths, the app's own logic. Mixed-content blocking was **not** demonstrated: in the HTTPS run the cross-origin call failed the same way as over HTTP, so CORS hides it, and the page's certificate is self-signed. Use a provider that sends CORS headers to test it.

## TV engine by model year

VIDAA ships several engines at once, per chip. This table is from the guide (2020) and later third-party reports. There is no official list for 2021 and later.

| VIDAA | Typical model year | Engine | Source |
|---|---|---|---|
| older chips MT5655/57 | 2015-2016 | Presto (Opera 2.12) | docs: guide section 3 |
| MT5658, MT5659, MSD6586 | 2016-2018 | Chromium 53 / 59 | docs: guide section 3 |
| MSD6886 AU U3/U4 | 2019-2020 | Chromium 57 (Odin) | docs: guide section 3 |
| MSD6886 EU U3 | 2019 | Chromium 47 | docs: guide section 3 |
| U4 (MSD6886 EU, MT9602) | 2020 | Chromium 77 | docs: guide section 3 |
| U5 | 2021 | unknown (not documented) | no source found |
| U6 | 2022 | Chromium 88 | third party: https://github.com/NoobyGains/stremio-vidaa-tv/blob/gh-pages/docs/SYNC.md |
| U7, U8 | 2023-2024 | unknown (not documented) | no source found |
| VIDAA 9.0 (MT9602 and MT9603 firmware V0000.09.09) | 2025 | Chrome 111 | docs: https://deviceatlas.com/blog/list-smart-tv-user-agent-strings |

Plan for Chromium 77 as the floor (only U4 and later can be installed through the VIDAA guide route; docs: https://help.muvi.com/?p=71740 says U4 and later). Chromium 77 has no optional chaining (`?.`) or nullish coalescing (`??`; both arrived in Chromium 80). Set the shared build's target to `chrome77` or transpile for it. Chromium 88 and 111 are fine for most modern code; 88 lacks WebAssembly reference types (third party).

User agents: 2020 and later contain `VIDAA` (earlier ones `Hisense`), e.g. `VIDAA/4.0(Hisense;SmartTV;model;chipset/firmware;UHD)`. The guide says not to use the user agent to detect features. (docs: guide 3.4)

## Remote keys

Codes from the VIDAA guide, section 5.2 (docs: guide). "Mandatory" and "recommended" are VIDAA's words for store apps.

| Key | Code | Notes |
|---|---|---|
| Up, Right, Down, Left | 38, 39, 40, 37 | mandatory |
| OK | 13 | mandatory |
| Back | 8 (VK_BACK_SPACE) | mandatory. Sent to the app. |
| Red, Green, Yellow, Blue | 403, 404, 405, 406 | recommended, usually present |
| 0-9 | 48-57 | recommended |
| Play, Pause, Play/Pause | 415, 19, 463 | mandatory (one pair or the single key) |
| Stop | 413 | mandatory |
| Fast forward, Rewind | 417, 412 | recommended |
| Next, Previous | none (null) | not on all remotes |
| Channel up, Channel down | 427, 428 | recommended, "experimental" |
| Subtitle, Info, Menu, Exit | system keys | **not sent to the app**, the app must not use them |

- Registration: none. Unlike Samsung and LG there is no key registration call; the keys above arrive as normal `keydown` events. (docs: guide 5.2: "Browser has mapped these keys".)
- Do your own spatial navigation and call `preventDefault`. VIDAA says not to rely on its own. (docs: guide 5.1)
- **Back and Exit.** On the start page, Back must leave the app with `window.close()`. Elsewhere it goes back one screen. Exit is a system key and always works. (docs: guide 5.1, 5.4)
- The guide has no pointer-remote rules, but says the app must not rely on mouse or pointer input. (docs: guide 5.6)
- Not verified on a real TV: everything in this table.

## App life cycle

Almost nothing is documented. What the guide says:

- **Launch:** the TV opens the App Url in a chromeless full-screen window. No address bar. (docs: guide 5.1)
- **Parameters:** the install form has one URL and no way to pass parameters. A URL with a query string can be used as the App Url. Deep links need the partner "Metadata Integration Specification", which is not public.
- **Hide, suspend, resume, relaunch:** not documented. Assume the page can be killed at any time when memory is short ("apps may be killed", docs: guide 6.1). Save state early, often.
- **Leaving:** `window.close()`, or the Exit key. After `window.close()` the app returns to the launcher or the previous screen. (docs: guide 5.1, 5.4)
- **Screensaver and screen awake:** not documented. A playing video normally keeps a TV awake. A menu left alone may not. Only a real TV can answer.
- **Memory:** keep the app under about 300 MB; release video resources with `video.src = ""; video.load()` after a stream. (docs: guide 6.1, 6.7)
- **Popups and `alert()`** are blocked. Do not use them. (docs: guide 3.1)

## Pointer

VIDAA TVs accept a pointer remote, USB mouse and keyboard, but apps "MUST NOT rely on" them. (docs: guide 5.6) A community note says the TV browser can show a mouse pointer instead of D-pad focus, and that installing the app as a launcher tile avoids it. (third party: https://github.com/NoobyGains/stremio-vidaa-tv/blob/gh-pages/README.md). Hide the cursor with CSS `cursor: none` and keep a visible focus ring. Not verified on a TV.

## Storage

- **Cookies:** up to 180 per domain, 4096 bytes each, kept for at least 30 days. (docs: guide 3.2)
- **localStorage and IndexedDB:** "VIDAA TVs have very limited storage capacity". Do not request persistent storage; the Chrome "unlimited storage" permission is not available. No byte limits are published. (docs: guide 3.3) Chrome here accepted 4 MB of localStorage and a 5 MB IndexedDB record (checked here, but that is desktop Chrome).
- **Update survival:** because the app is a URL, there is no update install. Data is stored per origin (scheme, host, port). **If you change the host name or move from http to https, all saved data is gone.** Choose the URL once.
- **System clearing:** the user can clear it in Settings, System, Application Settings, "Clean Cache & Delete Cookies". (docs: guide 9.1) Firmware updates may also reset it (a community report says a "Clearing the browser's app data resets everything"; third party).
- Stremio's VIDAA port keeps all its settings in localStorage and works, so small data does persist on U6 (third party).

## Network

- **Cross-origin calls:** the guide says the engine applies the same-origin policy and that CORS is the fix. No exception for apps. (docs: guide 6.5.) A stock Chromium blocks our `player_api.php` call when the provider sends no CORS headers (checked here, `proof/results.md`).
- **Mixed content:** "All kinds of Active Mixed Content ... are not allowed ... The insecure requests will be blocked by the browser engine." (docs: guide 6.6) So an HTTPS page cannot call or stream from plain HTTP.
- **Hosting over plain HTTP:** the install form accepts `http` and `https` URLs (docs: guide section 2). So the page itself may be on HTTP. That removes mixed content but not CORS. The guide recommends HTTPS, and EME (DRM) only works on secure pages. We use no DRM.
- **What the manifest declares:** there is no manifest for a hosted app, so there is nothing to declare, no domain whitelist and no `Access-Control` override. (docs: guide has none.)
- **How other apps manage:** Jellyfin sends CORS headers, so a Jellyfin web tile works over `http://lan-ip:8096` or HTTPS (third party: Jellyfin forum thread https://forum.jellyfin.org/t-install-jellyfin-on-vidaaos-based-tv-hisense-sharp-toshiba-etc?page=3). Stremio's port works around mixed content with an HTTPS wildcard host name for the LAN server (third party). Neither shows what the TV does with a no-CORS provider.
- **Plain-HTTP streams in `<video>`:** a media element does not need CORS, so `<video src="http://...">` from an HTTP page is fine. From an HTTPS page it is mixed content. Both are unverified on a real VIDAA TV.

## Video

VIDAA is a good video platform on paper. The facts below are from the guide (docs: guide chapter 4, rev 2.3.5, 2020) unless marked.

- **Player API:** the HTML5 `<video>` element. It plays HTTP, HLS, MPEG-DASH and Smooth Streaming natively, and MSE is available. EME (DRM) is on secure pages only. We need none of it.
- **Containers:** MP4 (ISO BMFF) with H.264 or H.265 and AAC, HE-AAC, MP3, AC3, EAC3. MPEG-2 TS with H.264 and the same audio. WebM with VP8/VP9 and Opus/Vorbis. MKV is not in the container table, but the subtitle table lists MKV, and a third party reports H.264, HEVC and 4K HDR in MKV play (third party: stremio-vidaa-tv README). Not verified.
- **Video codecs:** H.264 up to 4096x2160@30 (1080p@60), H.265 up to 4096x2176@60, VP9 up to 4096x2176@60, MPEG-2, MPEG-4, VC-1, and more. AV1 is not listed (a third party says it is not supported).
- **Audio codecs:** AAC-LC and HE-AAC, AC3 (recommended), EAC3, DTS, DTS LBR, DTS XLL, MP3, FLAC, Vorbis, LPCM and more. So AC3, EAC3 and DTS in the listed containers are supported on paper, by model. Check `canPlayType` on the TV (button 7).
- **By model year:** the guide has no per-year codec table. 4K is on all chips except the 2K MT5659 and MT9602 models. HDR support is read with `Hisense_GetSupportForHDR()` (0 none, 1 HDR10, 2 HLG, 3 HDR10+HLG, 4 all). A third party reports Dolby Vision in MP4 can hang or show black.
- **HLS and MPEG-TS over HTTP:** HLS "version 3, basic features only" (VOD and live). A raw MPEG-TS stream over HTTP as `video.src` is not in the protocol table. Xtream live streams are TS: test on a TV first. If it fails, ask the provider for `.m3u8`.
- **MKV and MP4 with Range:** `HTTP/1.1` progressive playback is "recommended". Range requests are standard for it. Seeking works on MP4 with the index at the start (checked here with desktop Chrome only).
- **Several audio tracks:** not documented for progressive files. `video.audioTracks` is not in the Chromium 77 engine unless the platform adds it (not in the guide). Treat track choice as unproven.
- **Subtitles:** in-band subtitles are **not supported** for progressive MP4 and HLS (supported for DASH and Smooth Streaming). Out-of-band `<track>` (WebVTT) and external files such as SRT work. So embedded subtitles of an Xtream MKV or MP4 will not show; BoschTV has to fetch subtitle files and give them as `<track>` (docs: guide 4.7).
- **Seeking and speed:** `playbackRate` is a standard property; the guide does not list limits. Unverified.
- **Small preview with page content over it:** the guide says nothing. Desktop Chrome draws it fine (checked here, screenshot). On many TVs the video is a hardware layer that can ignore page content or z-order. Button 8 tests it. Only a TV can answer.
- **How many videos at once:** not documented. Assume one. A TV decoder normally has one or two slots.
- **Traps:** release the player after each stream (`video.src=""; video.load()`), the guide says leaks kill apps. `loop` and `muted` attributes are "not supported" on the older U3 table; use JavaScript. The app render size is HD (1280x720) by default: set `<meta name="viewport" content="width=1920">` and choose Resolution 1080 in the install form, or the whole UI is drawn at 720p and scaled (docs: guide 5.7, section 2; a community report of 720p on a 4K TV matches).
- **Checked here:** on desktop Chrome, H.264 MP4 with Range and HLS (native, Chrome with HLS support) played; MPEG-TS did not (Chrome has no TS demuxer); AC3 and EAC3 did not. None of this describes a TV.

## Getting it on a TV

### (a) Developer and sideload route

All of these routes are unofficial except the first. None needs an account. None was tried by me: no VIDAA TV here.

1. **The vendor debug page (official, in the 2020 guide).** In the TV's Browser app open `hisense://debug`, type the app name and the URL (`http` or `https`), optional icon URLs, pick Resolution 1080, press Install. Restart, then Apps, BoschTV is at the end of the list. Red key removes it. (docs: guide section 2.) Turn on `debug_on` on the same page to open the inspector on `http://TV-IP:9226` (docs: guide 9.9). **Risk:** community reports say newer firmware has dropped `Hisense_installApp`, with "not defined" errors, and the page does not open on some models (third party: Jellyfin forum thread, pages 3-4). One user got it working again by *downgrading the firmware*. Do not advise that to users.
2. **Browser bookmark (no developer mode).** Open the TV browser, go to the app URL, bookmark it. The page runs in the normal browser, with browser rules (a mouse pointer may show, not full app mode). A third-party VIDAA Stremio port recommends this as the easiest route (third party: stremio-vidaa-tv README). It also means the page does not get the TV's app-mode API (`Hisense_*`).
3. **Community installer tiles.** Tools such as Vidaa-Edge ("vidaahub.com" with the TV DNS pointed at a helper) or Sidee (a Windows/Mac/Linux program that talks to the TV over the home network and adds a launcher tile) add a tile that opens a URL. (third party: https://github.com/Empi9245/Sidee/wiki, https://github.com/weinzii/vidaa-edge.) **Risks, plainly:** Vidaa-Edge works by sending the TV to a fake site that uses a known weakness in the TV's browser (a security researcher showed that any web page could install apps and read and write files on the TV: https://bananamafia.dev/post/hisensehax/). Running it means changing the TV's DNS to a computer you control, trusting its code, and using a hole the vendor has not answered. It stops working when the hole is closed. Sidee uses the TV's own control interface with a PIN shown on the TV, which is safer, but it is also third-party and tested on one firmware.
4. **Expiry:** none. These tiles are plain entries on the TV, not signed packages. No account, no certificate that runs out. A firmware update can remove the tile or the install function.

Do not ship, link to, or recommend 3 as the way to install BoschTV without a clear warning. For the project, route 2 (bookmark) and a short "how to add as a tile" note are the lowest risk.

### (b) Store route

- **Who:** content partners, companies, approved by VIDAA. No public self-service portal. (docs: https://help.muvi.com/?p=71740, vendor page; VIDAA's own partner page https://www.vidaa.com/?p=4097 was reported by search to describe an intake form, review, then a Partner Portal account. I could not open it: 404 from this laptop. https://www.v-home.com/ has a "Content Partners" section with a contact form and no details.)
- **Steps (from the vendor page):** email the partner information form to apps@v-home.com, wait for review, get a Partner Engagement Manager, build and test an HTML5 app on supported TVs, give metadata, VIDAA does a final review and publishes it. A VIDAA Developer Account and a VIDAA-provided developer certificate are mentioned. The build is uploaded to a "Developer Console". (docs: help.muvi.com, a vendor, secondhand.)
- **Cost and contract:** "may require a formal partnership contract and an annual participation fee", no numbers. Unconfirmed.
- **Countries:** not listed. Depends on territory and device compliance.
- **Store assets:** app icon 390x220, 154x154 and 320x320 (JPG or PNG, max 200 KB), splash PNG 1920x1080, banner 1776x284, at least three 1920x1080 screenshots. (docs: help.muvi.com.) U4 and later.
- **Review time:** not published. A reseller says "up to 21 days" to publish. (docs: https://autopo.st/vidaa-tv-apps/requirements/)
- **Rules that matter for an IPTV player that ships no content:** the technical rules are in the guide: Back leaves the app from the start page, HTTPS "should" be used, no popups, no mixed content, no `<input>` heavy forms, key handling as in the table. Nothing public covers IPTV or user-supplied playlists. Expect the review to ask where the content comes from. This is the part to ask VIDAA first.

### (c) Other routes

- **Another company publishes it for you.** Resellers publish apps under their own licence for a monthly fee (autopo.st, Muvi). They are built for owners of content channels, not for a free open-source player, and would hold the listing. Not a fit.
- **Screen mirroring or a casting stick.** What most IPTV users on VIDAA do today (third party, medium.com article). Not our product.
- There is no APK route: VIDAA is not Android. (third party)

## Only a real TV can prove

1. Whether the cross-origin `player_api.php` call (no CORS headers) is blocked in the TV's app mode and in its plain browser. Run `hello/` button 1.
2. Whether plain-HTTP media plays from an HTTPS page and from an HTTP page.
3. Whether an HTTP-hosted app can be installed, and whether newer firmware still has `hisense://debug` and `Hisense_installApp`.
4. The real engine version per model (read the `ui` line of `hello/`, which prints the user agent).
5. MPEG-TS and HLS live streams as `video.src`, AC3, EAC3 and DTS, MKV, 4K and HDR.
6. Several audio tracks, embedded subtitles, the `video.audioTracks` API.
7. Video under page content (preview), and more than one video at once.
8. Key codes of real remotes (which keys arrive, which are system keys), Back at the start page.
9. Screensaver while playing, what happens on suspend and relaunch, memory kills, storage limits and what survives a restart or a firmware update.
10. Memory use and speed of a React app on a 2020-2022 chip (1 GB RAM, 300 MB for the app).
11. Whether the 1080p install setting is honoured and what the pointer does.

## Owner to-do

In order. Stop at the first "no".

1. **Decide whether VIDAA is worth it.** The honest summary: no official route without a partner contract, and the technical make-or-break (CORS on a no-CORS provider) is unproven.
2. **Get one VIDAA TV for ten minutes** (your own, a friend's, a shop's). Put `hello/index.html` on any static web host (or run `scripts/dev.sh` and use `http://<laptop-ip>:8195/`, the TV and laptop on one network). On the TV: Browser, open the URL, run the test buttons with 1-9 and 0, photograph the screen. Then try route (a)1 with the same URL. This answers items 1-3 above.
3. **Pick a permanent host** for the static files (a stable `https://` or `http://` URL you control, for example a free static host). This is your decision, nothing is set up. Never change its name later: it would wipe every user's saved data.
4. **If the tests pass and you want the store:** email `apps@v-home.com` (address taken from a vendor page; confirm it on https://www.v-home.com/contact-us/) with the partner form. Ask: fee, contract, whether an IPTV player without content is accepted, countries, review time, and whether apps may call cross-origin HTTP APIs.
5. **If you do not want the store:** publish a short install note (route 2, the bookmark) and say plainly in it that providers without CORS headers will not work.
6. Before any of it, ask the shared-app owners to build this platform for Chromium 77 and to keep the provider calls in one module, so a proxy or other fix can be added later.
