# BoschTV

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

Pick your TV. Only the Google TV app is in daily use. The app for LG, Samsung and VIDAA has run on a
laptop only (in a browser and in LG's and Samsung's simulators), never on a real LG, Samsung or VIDAA TV.

| Your TV | System | What you need | Full guide |
| --- | --- | --- | --- |
| Chromecast with Google TV, Sony, Philips, TCL and other TVs with Google TV or Android TV | Google TV | The TV and its remote | [google-tv.md](docs/install/google-tv.md) |
| LG | webOS | A computer on the same network and a free LG developer account | [lg.md](docs/install/lg.md) |
| Samsung | Tizen | A computer on the same network and a free Samsung account | [samsung.md](docs/install/samsung.md) |
| Hisense, and some Toshiba and Sharp TVs | VIDAA | A web host you control | [vidaa.md](docs/install/vidaa.md) |

Every release carries one file per TV: `boschtv.apk` (Google TV), `boschtv-lg.ipk` (LG),
`boschtv-samsung.wgt` (Samsung) and `boschtv-vidaa.zip` (VIDAA). If a link below answers "Not Found", the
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

Not tried on a real LG TV yet. About an hour the first time.

1. On the TV, install LG's **Developer Mode** app from the app store and sign in with a free LG developer
   account (https://webostv.developer.lge.com). Switch **Dev Mode Status** on (the TV restarts), then
   switch **Key Server** on. Write down the TV's IP address and the 6-character passphrase it shows.
2. On a computer on the same network (with Node.js 20 or newer), install LG's tools and download the
   package:

   ```sh
   npm install -g @webos-tools/cli@3.2.6
   curl -LO https://github.com/boschtv/boschtv/releases/latest/download/boschtv-lg.ipk
   ```

3. Connect to the TV and install. Use your TV's IP address; the second command asks for the passphrase:

   ```sh
   ares-setup-device --add mytv -i "host=192.168.1.50" -i "port=9922" -i "username=prisoner" -i "default=true"
   ares-novacom --device mytv --getkey
   ares-install --device mytv boschtv-lg.ipk
   ```

4. Open BoschTV from the TV's app row and log in, on the TV or by scanning the QR code with your phone.

Without the command line: **webOS Dev Manager** (free, for Windows, macOS and Linux:
https://github.com/webosbrew/dev-manager-desktop/releases/latest) connects to the TV with the same IP address
and passphrase and installs the downloaded `boschtv-lg.ipk` with a few clicks. It is a community program, not
LG's, and was not tried here.

LG removes an app installed this way, with its saved login and list, when the Developer Mode session runs
out (at most about 1000 hours): open the Developer Mode app now and then and press **EXTEND**, before it runs
out. Updating means installing the new file the same way. Every step, and what can go wrong:
[docs/install/lg.md](docs/install/lg.md).

### Samsung (Tizen)

Not tried on a real Samsung TV yet. One to two hours the first time. For TVs from 2019 on.

1. On the TV, open **Apps → App Settings** and type **12345**. Set **Developer mode** to **On**, enter
   your computer's IP address and restart the TV. Write down the TV's IP address, and its Unique Device ID
   from **Menu → Support → Contact Samsung**.
2. On a computer on the same network, install Samsung's Tizen Studio with the **TV Extensions** and the
   **Samsung Certificate Extension** (it needs Java 17). In its Certificate Manager, make a Samsung TV
   certificate profile (here `mytv`) that holds your TV's Unique Device ID.
3. Download the package and sign it with your profile. A Samsung TV only takes a package signed for that
   one TV, which is why the download is not signed:

   ```sh
   export PATH="$HOME/tizen-studio/tools:$HOME/tizen-studio/tools/ide/bin:$PATH"
   curl -LO https://github.com/boschtv/boschtv/releases/latest/download/boschtv-samsung.wgt
   tizen package -t wgt -s mytv -- boschtv-samsung.wgt
   ```

4. Send it to the TV. Use your TV's IP address; `<target>` is the name in the last column of what
   `sdb devices` prints:

   ```sh
   sdb connect 192.168.1.60
   sdb devices
   tizen install-permit -t <target>
   tizen install -n boschtv-samsung.wgt -t <target> -- .
   ```

5. Open BoschTV from the TV's Apps panel and log in with the remote. There is no QR code login on Samsung.

Without Tizen Studio and the command line: **Apps2Samsung** (free, for Windows, macOS and Linux:
https://github.com/Apps2Samsung/Apps2Samsung/releases) finds the TV, makes the certificate after a Samsung
sign-in, and installs a `.wgt` file with **Install a file…**: choose the downloaded `boschtv-samsung.wgt`. The
TV still needs Developer mode (step 1). It is a community program, not Samsung's, and was not tried here.

Samsung's own FAQ says apps installed this way are removed when the TV is switched off; if that happens,
install again (step 4, or Apps2Samsung). Every step, and what can go wrong:
[docs/install/samsung.md](docs/install/samsung.md).

### VIDAA (Hisense, some Toshiba and Sharp)

On hold, and not tried on a real TV. VIDAA has no open way to install an app: the TV can only open a web
address, so the app's files (`boschtv-vidaa.zip`) have to be on a web host you control, and most IPTV
providers will probably refuse calls from a web page. If you only want BoschTV on such a TV, plug in a
Google TV stick and follow the Google TV steps above. For people who want to help test:
[docs/install/vidaa.md](docs/install/vidaa.md).

## What it does

- **One catalog.** The same film listed in ten categories, three languages and four qualities becomes
  one title, in your language when it exists, with the other versions selectable.
- **Your language.** Choose it in Settings (new installs start in the TV's own language). English
  is the fallback; every other language is left out. Works with the usual ways providers label things:
  `┃NL┃`, `[DE]`, `FR:`, `Movies | EN`, "Dutch Movies", "Turkse series".
- **Home, Films, Series, Kids** with rows ordered by your taste, the time of day and the season; Top 10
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
- **Private.** Your history, list and progress stay on the TV. The app talks only to your provider,
  to TMDB (posters, genres, descriptions, trending lists), to TheIntroDB and IntroDB (skip times) and to GitHub (update check).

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
  JustWatch.
- Licenses of the software BoschTV is built with: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
- Use BoschTV only with a subscription that holds the rights to what it streams where you live. That
  is your responsibility; the authors have no knowledge of or control over what a provider offers.
- Issues and pull requests that name, link to or ask for providers or playlists are closed.

## License

[MIT](LICENSE)
