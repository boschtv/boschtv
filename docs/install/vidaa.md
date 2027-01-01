# BoschTV on a VIDAA TV (Hisense, Toshiba, Sharp)

> **Not tried on a real VIDAA TV yet, and VIDAA is on hold in this project.** The VIDAA version has
> only run on a laptop, in Google Chrome pretending to be a VIDAA TV. There is no VIDAA simulator.
> Building the files was done on a Mac on 2026-12-18. Nothing has been tried on a TV.
>
> Steps marked **[Not tried on a real TV yet]** come from VIDAA's own 2020 developer guide or from
> community reports. Steps marked **[Done on a laptop]** were run here.
>
> If you only want BoschTV on a VIDAA TV today, the honest advice is: plug a Google TV stick (for
> example a Chromecast with Google TV) into the TV and follow [google-tv.md](google-tv.md). That
> works and is used every day.

BoschTV is a player. It has no channels, films or series. You need your own IPTV subscription
(server address, username and password). Your login stays on the TV. So do your history and list, unless you choose to
use them on your other devices too (see "Where your data goes").

## Why VIDAA is different

- **There is no open way for anyone to put apps on a VIDAA TV.** VIDAA has no public developer
  program like LG and Samsung. Apps in its store come from companies that VIDAA accepts as partners.
  This project is not one.
- **A VIDAA app is a web page.** The TV opens an address on the internet (a URL) full screen. There
  is no package file to install. So the BoschTV files must be on a web server that you control, and
  stay there at the same address for as long as you use the app. This project does not offer such a
  server.
- **Many providers will probably not work.** A web page on a TV may only read answers from other
  servers that allow it (browsers call this rule "CORS"). Most IPTV providers do not allow it. On a
  laptop, Chrome blocked the login call to a test provider that does not allow it. A VIDAA TV is
  expected to do the same, because VIDAA's guide says its browser follows this rule. Only providers
  whose servers allow it would work. On LG and Samsung the app has ways around this; on VIDAA it has
  none. **[Not tried on a real TV yet]**
- If the page is on an `https://` address, the TV will also block plain `http://` streams and calls
  (VIDAA's guide says so). Many IPTV providers use plain `http://`.

For these reasons the work on VIDAA has stopped until someone can try it on a real TV.

## What would be needed to try it

Only for people who want to help test, and who are comfortable running a web server.

- A VIDAA TV, model year 2020 or newer (VIDAA U4 or later). **[Not tried on a real TV yet]**
- A computer. **Node.js 22** or newer (from https://nodejs.org) is needed only if you build the files
  yourself (Step 1, way B); the build was done here with Node.js 26 on a Mac.
- A web host you control, where you can put a folder of files at a fixed address. If the address
  changes later, the app loses everything it saved (login, history, list).
- Your IPTV login, ideally from a provider you know sends the CORS headers (most people cannot know
  this; just try).

### Step 1: get the files

Every release of the project carries the files for a web host as `boschtv-vidaa.zip`. If the download
link answers "Not Found", the newest release was made before the file was added: build the files
yourself (way B) or wait for the next release. The file has not been tried on a TV.

**Way A: download it.**

1. Download `boschtv-vidaa.zip` from
   https://github.com/boschtv/boschtv/releases/latest/download/boschtv-vidaa.zip (or from the newest
   release on the project's GitHub page, under Assets). It holds the app and, in `vidaa-icons/`, the
   three icons the TV asks for.
2. Unzip it into a folder on your web host. Note the address, for example
   `https://example.org/boschtv/`.

**Way B: build it yourself.**

1. Download the BoschTV source code (on the project's GitHub page: **Code → Download ZIP**, then
   unpack it). Open a terminal in the unpacked folder.
2. Build: **[Done on a laptop]**

   ```sh
   cd smarttv
   npm ci
   (cd platforms/vidaa && npm ci)
   npm run package -- vidaa
   ```

3. The result is `smarttv/dist/vidaa-hosting.zip`. It holds the same as the download: the app and, in
   `vidaa-icons/`, the three icons the TV asks for. **[Done on a laptop]**
4. Unzip it into a folder on your web host. Note the address, for example
   `https://example.org/boschtv/`.

### Step 2: open it on the TV

There are three ways. None was tried here.

**A. As a bookmark in the TV's browser (simplest, no tricks).** **[Not tried on a real TV yet]**

1. Open the TV's **Browser** app.
2. Type the address of your folder and open it.
3. Add it as a bookmark, so you can open it again later.

This runs as a normal web page: a mouse pointer may show, and some remote keys may behave like a
browser. A community project (a VIDAA port of another media app) recommends this way as the easiest.

**B. The `hisense://debug` page from VIDAA's 2020 guide.** **[Not tried on a real TV yet]**

1. In the TV's **Browser** app, type `hisense://debug` in the address bar and press OK.
2. Fill in: **App Name** `BoschTV`; **App Url** your folder's address; the three icon addresses
   (`<address>vidaa-icons/thumbnail.png`, `<address>vidaa-icons/icon-small.png`,
   `<address>vidaa-icons/icon-large.png`); **Resolution** `1080`.
3. Press **Install**. Press Exit on the remote, then open **Apps**. BoschTV is at the end of the
   list. On that list, the red key removes it.

Community reports from 2024 and 2025 say this page no longer opens on many newer TVs, or ends with
an error that the install function is "not defined". Some people got it back by putting older
firmware on the TV. **Do not do that:** the wrong firmware file can leave the TV unable to start.

**C. Community installers.** Tools such as *Sidee* (a program on your computer that talks to the TV
with a PIN shown on the TV) and *Vidaa-Edge* (which needs you to change the TV's DNS setting to a
helper) add a tile for a web address. They are not made by VIDAA or Hisense. Vidaa-Edge works through
a known security hole in the TV's browser. None of them was tried here, and this project does not
recommend them.

### Step 3: log in

Type the server address, username and password with the remote. There is no QR code for logging in
with your phone on VIDAA: the TV cannot run the small server that the phone page needs.
**[Not tried on a real TV yet]**

If the login ends with "That didn't work", your provider most likely does not allow calls from a web
page (see "Why VIDAA is different"). There is nothing in the app that can work around that on VIDAA.

## Does anything expire?

There is no certificate or developer session on VIDAA. A firmware update may remove a tile added with
way B or C. A bookmark (way A) should stay. **[Not tried on a real TV yet]**

## Update

Download `boschtv-vidaa.zip` again (the link in Step 1 always gives the newest release) or build the
files again, and unzip them over the files in the same folder on your host. The TV loads them the next time the app opens.
Your saved data stays, as long as the address is exactly the same. **[Not tried on a real TV yet]**

## Remove

- Way A: delete the bookmark in the Browser app.
- Way B: in **Apps**, select BoschTV and press the red key (from VIDAA's guide).
  **[Not tried on a real TV yet]**
- Saved data: **Settings → System → Application Settings → Clean Cache & Delete Cookies** (from
  VIDAA's guide; the menu may differ on newer TVs). **[Not tried on a real TV yet]**

## Where your data goes

- Your login, history and list are kept in the TV's browser storage, under your host's address. They
  are not sent to your host.
- If you choose to use your profiles and history on your other devices too, they are encrypted on the TV
  first and then kept on BoschTV's own server. Your username and password are not sent there. You can stop
  this, and delete everything on that server, in Settings.
- The app talks to your provider, and to public services for posters and descriptions (TMDB), skip times
  (TheIntroDB, IntroDB), TV guides, sport scores, subtitles (OpenSubtitles), trailers (YouTube) and new
  versions (GitHub).
- Your web host only serves the app's files.

## Sources

Read on 2026-12-18. VIDAA publishes no developer pages for the public, so most of this comes from
an old VIDAA document and community reports.

- VIDAA, "WebApp Development Guide for VIDAA", rev 2.3.5, 2020 (`hisense://debug`, install fields,
  Resolution 1080, red key removes; same-origin rule and blocked mixed content in sections 6.5 and
  6.6; clearing app data in 9.1). The original address now answers "404 Not Found" (checked today):
  https://www.vidaa.com/wp-content/uploads/2020/12/WebApp_Development_Guide_for_VIDAA.pdf . The
  earlier research read it in the Internet Archive:
  https://web.archive.org/web/2023/https://www.vidaa.com/wp-content/uploads/2020/12/WebApp_Development_Guide_for_VIDAA.pdf
  (could not be opened from here today).
- VIDAA, "Join the VIDAA Platform as Content Partner": https://www.vidaa.com/?p=4097 (answers "404 Not
  Found" from here today; search results describe a partner intake form, a review, then a Partner
  Portal account).
- Muvi (an app vendor, not VIDAA): VIDAA has no public self-service developer portal:
  https://help.muvi.com/?p=71740
- Jellyfin forum (community): `hisense://debug` reports, "Hisense_installApp is not defined",
  firmware downgrades: https://forum.jellyfin.org/t-install-jellyfin-on-vidaaos-based-tv-hisense-sharp-toshiba-etc?page=4
- Community tools, not tried: https://github.com/Empi9245/Sidee/wiki ,
  https://github.com/weinzii/vidaa-edge ; the browser security hole: https://bananamafia.dev/post/hisensehax/
- Bookmark route recommended by a community port: https://github.com/NoobyGains/stremio-vidaa-tv
  (from the earlier research in `smarttv/platforms/vidaa/README.md`; not re-read today)
