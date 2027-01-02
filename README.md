# BoschTV

**Just want to use it? The website has the install steps for your TV or computer:
https://boschtv.github.io/boschtv/**

A TV app for Android TV and Google TV (Chromecast with Google TV) that turns an IPTV subscription
into something that feels like a real streaming service. Films and series are presented as one
catalog with real genres, streaming-service shelves, continue watching and recommendations.
Live TV behaves like a TV, with zapping, a channel list and a timeline guide. The provider's hundreds
of categories are never shown; the app reads them and builds proper pages from them.

![Home: Continue watching](docs/screenshots/home.jpg)

| | |
| --- | --- |
| ![Top 10 films this week](docs/screenshots/top10.jpg) | ![A film with More like this](docs/screenshots/movie.jpg) |
| ![A series with seasons and episodes](docs/screenshots/series.jpg) | ![A kids profile](docs/screenshots/kids.jpg) |

BoschTV is a player. It contains no channels, films, series, playlists or provider, and this project
does not sell, recommend or link to any. You log in with your own Xtream Codes subscription (server,
username, password), the login nearly every IPTV provider gives out.

## Install

Pick your TV or computer.

| Your TV | System | What you need | Full guide |
| --- | --- | --- | --- |
| Chromecast with Google TV, Sony, Philips, TCL and other TVs with Google TV or Android TV | Google TV | The TV and its remote | [google-tv.md](docs/install/google-tv.md) |
| LG | webOS | A computer once, and a free LG developer account | [lg.md](docs/install/lg.md) |
| Samsung | Tizen | A computer or phone on the same network, and a free Samsung account | [samsung.md](docs/install/samsung.md) |
| Hisense, and some Toshiba and Sharp TVs | VIDAA | A web host you control | [vidaa.md](docs/install/vidaa.md) |
| A Mac, Windows PC or Linux PC | Desktop | Nothing else | [desktop.md](docs/install/desktop.md) |

Every release carries one file per TV: `boschtv.apk` (Google TV), `boschtv-lg.ipk` (LG),
`boschtv-samsung.wgt` (Samsung) and `boschtv-vidaa.zip` (VIDAA), and the desktop app for each computer. If a link below answers "Not Found", the
newest release was made before that file was added: build it yourself (the full guide shows how) or wait
for the next release.

### Google TV and Android TV

On the TV, without a computer:

1. Install **Downloader** from the Play Store.
2. Settings → System → About → press *Android TV OS build* seven times (turns on developer options).
3. Settings → Apps → Security & restrictions → Unknown sources → switch on **Downloader**.
4. Open Downloader, type the code **9379736** in the address field and press Go. Confirm the install.
   (Without the code: `https://github.com/boschtv/boschtv/releases/latest/download/boschtv.apk`)
5. Open BoschTV and log in, on the TV or by scanning the QR code with your phone.

New versions are offered by the app itself (Settings → Check for updates).

### LG (webOS)

About 30 minutes the first time, with clicks only; a computer is needed
once.

1. On the TV, install LG's **Developer Mode** app from the app store and sign in with a free LG developer
   account (https://webostv.developer.lge.com). Switch **Dev Mode Status** on (the TV restarts), then
   switch **Key Server** on. Write down the TV's IP address and the 6-character passphrase it shows.
2. On a computer on the same network, install **webOS Dev Manager** (free, for Windows, macOS and Linux:
   https://github.com/webosbrew/dev-manager-desktop/releases/latest), add the TV with its IP address and
   passphrase, and install **Homebrew Channel** from its list.
3. On the TV, open Homebrew Channel → Settings → **Add repository** and type
   `https://boschtv.github.io/boschtv/lg.json`. Then open **BoschTV**
   in its list and press **Install**.
4. Open BoschTV from the TV's app row and log in, on the TV or by scanning the QR code with your phone.

New versions: BoschTV offers them itself (**Update now**; if the TV refuses, it sends you to Homebrew Channel, where you press **Update**). Dev Manager and Homebrew
Channel are community programs, not LG's. The way with LG's own command-line
tools is in the full guide.

LG removes apps installed this way (Homebrew Channel and BoschTV, with its saved login and list) when the
Developer Mode session runs out (at most about 1000 hours): open the Developer Mode app now and then and
press **EXTEND**, before it runs out. Every step, and what can go wrong:
[docs/install/lg.md](docs/install/lg.md).

### Samsung (Tizen)

About 30 minutes the first time, with clicks only. For TVs from 2019 on.

1. On a computer, Android phone or iPhone on the same network, install **Apps2Samsung** (free:
   https://github.com/Apps2Samsung/Apps2Samsung/releases/latest) and download
   https://github.com/boschtv/boschtv/releases/latest/download/boschtv-samsung.wgt. (An iPhone
   needs a computer once to set Apps2Samsung up.)
2. Turn on the TV and open Apps2Samsung on your computer or phone. It finds the TV by itself; nothing has
   to be on the TV yet. Press **Fix Developer Mode**: it shows the IP address you need on the TV.
3. On the TV remote, press **Home**, open **Apps** and press **1 2 3 4 5**. There is no box to type in: a
   window opens by itself. No number keys? Press the button with **123** and four coloured dots, or use the
   number keys in the **Remote** tab of Apps2Samsung. If nothing happens, scroll down in Apps, open
   **App Settings** and press 1 2 3 4 5 there. In the window, set **Developer mode** to **On**, type that
   IP address at **Host PC IP** (one part in each of the four boxes), choose **OK** and restart the TV.
4. Back in Apps2Samsung, choose the downloaded `boschtv-samsung.wgt`: on a phone with **WGT / TPK**, at the
   very bottom of the **Install** tab; on a computer with **Install a file…**, next to the search box. Press
   **Install**. The first time it asks you to sign in to Samsung once, to make the certificate for your TV; it signs the file
   for you.
5. Open BoschTV from the TV's Apps panel and log in with the remote. There is no QR code login on Samsung.

Apps2Samsung is a community program, not Samsung's. The way with Samsung's own
Tizen Studio is in the full guide. Samsung's own FAQ says apps installed this way are removed when the TV is
switched off; if that happens, install again with Apps2Samsung (a minute, once the certificate exists).
Updates: BoschTV keeps itself up to date. Only when it says that a new version has to be installed, download the file again and install it the same way. Every step, and what can go wrong:
[docs/install/samsung.md](docs/install/samsung.md).

### VIDAA (Hisense, some Toshiba and Sharp)

On hold, and not tried on a real TV. VIDAA has no open way to install an app: the TV can only open a web
address, so the app's files (`boschtv-vidaa.zip`) have to be on a web host you control, and most IPTV
providers will probably refuse calls from a web page. If you only want BoschTV on such a TV, plug in a
Google TV stick and follow the Google TV steps above. For people who want to help test:
[docs/install/vidaa.md](docs/install/vidaa.md).

### Mac, Windows and Linux

The same app in a window, with the mouse and keyboard. Download the file for your computer from the newest
release: `boschtv-mac-apple-silicon.dmg` (Mac with an M chip), `boschtv-mac-intel.dmg`, `boschtv-windows.exe`,
or `boschtv-linux.deb` / `boschtv-linux.AppImage`. None is signed with a paid certificate, so the first start
asks you to allow it: on a Mac in System Settings → Privacy & Security ("Open Anyway"), on Windows with
"More info" → "Run anyway". Every step: [docs/install/desktop.md](docs/install/desktop.md).

## What it does

- **One catalog.** The same film listed in ten categories, three languages and four qualities becomes
  one title, in your language when it exists, with the other versions selectable.
- **Your languages and countries.** Choose the languages for films and series in the order you want them
  (Persian, then English), and the countries whose TV channels you want, each with all channels or
  sport only. Everything else is left out. New installs start with the TV's own language and country.
  Works with the usual ways providers label things: `┃NL┃`, `[DE]`, `FR:`, `Movies | EN`, "Iran | News",
  "Dutch Movies", "Turkse series", "Movies (Dub)".
- **Home, Movies, Series** with rows ordered by your taste, the time of day and the season; Top 10
  and "new and popular" per streaming service from TMDB; film series you started, with all their parts in order.
- **Services.** Pick a service from the logo top left; the whole app then shows only that service's
  titles.
- **Genres** with combinable filters for kind, year and sort order.
- **Player.** Resume, "Skip intro" and "Skip recap", next episode when the credits start, subtitles and
  audio tracks, fast skipping, playing at 1.25× to 2× speed, and "Still watching?" after three episodes nobody touched the remote for. The TV switches to the film's own frame rate when its settings allow it.
- **Live TV.** Last channel on start, up/down zapping, number keys, channel lists, favourites, a
  timeline guide (press ▶), and watching a programme from its beginning where the provider allows it.
  OK brings up pause, skip, the channel list, the guide and a sleep timer; rewind works on channels with an archive.
- **Search** with an on-screen keyboard or your voice, in films and series and in the TV guide of
  every channel ("when is the race on?").
- **More than one subscription.** Add a second line in Settings and switch between them; your history
  and list go along.
- **Private.** Your login stays on the TV. So do your history, list and progress, unless you choose to use them on
  your other devices too; then they are encrypted on the TV first and kept on BoschTV's own server. The app talks to your
  provider, and to public services for posters (TMDB), skip times (TheIntroDB, IntroDB), TV guides, sport scores,
  subtitles (OpenSubtitles), trailers (YouTube) and new versions (GitHub).

The app's own texts are in English, Dutch, German, French, Spanish and Turkish, following the TV's language.

## Other TVs

LG (webOS), Samsung (Tizen) and VIDAA TVs get the same app as one shared web app in [`smarttv/`](smarttv/README.md).
It is built and was compared screen by screen with the Google TV app on a laptop, but it has never run
on a real LG, Samsung or VIDAA TV. What each TV has, feature by feature: [FEATURES.md](FEATURES.md).
How to put it on a TV: [Install](#install) above.

## Working on it

[CONTRIBUTING.md](CONTRIBUTING.md) walks through building, running on an emulator or your TV, how the
catalog is read, and how to make the app understand a provider or a language it does not handle yet.
Plans are in [ROADMAP.md](ROADMAP.md).

## Notes

- Streaming-service names and logos are trademarks of their owners, used only to label which service
  a title belongs to. The logos are loaded from TMDB at runtime; this repository contains none.
  BoschTV is not affiliated with any of these services.
- This product uses the TMDB API but is not endorsed or certified by TMDB. Streaming-service data by
  JustWatch. Episode dates corrected with data from [TVmaze](https://www.tvmaze.com) (CC BY-SA).
- Licenses of the software BoschTV is built with: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
- Use BoschTV only with a subscription that holds the rights to what it streams where you live. That
  is your responsibility; the authors have no knowledge of or control over what a provider offers.
- Issues and pull requests that name, link to or ask for providers or playlists are closed.

## License

Copyright (c) 2026-2027 Floris Bosch. BoschTV is free software under the
[GNU General Public License, version 3](LICENSE): you may use, change and share it, and if you share a changed version,
you share its code under the same license. Versions up to 2.47.1 came out under the MIT license.

The license is for the code. It gives no right to use the name BoschTV or the BoschTV logo for another app: a changed
version needs a name and a logo of its own.
