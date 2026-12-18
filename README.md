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

On a Google TV, without a computer:

1. Install **Downloader** from the Play Store.
2. Settings → System → About → press *Android TV OS build* seven times (turns on developer options).
3. Settings → Apps → Security & restrictions → Unknown sources → switch on **Downloader**.
4. Open Downloader, type the code **9379736** in the address field and press Go. Confirm the install.
   (Without the code: `https://github.com/boschtv/boschtv/releases/latest/download/boschtv.apk`)
5. Open BoschTV and log in, on the TV or by scanning the QR code with your phone.

New versions are offered by the app itself (Settings → Check for updates).

LG (webOS), Samsung (Tizen) and VIDAA TVs: see [docs/install/](docs/install/README.md). That version
has not been tried on a real LG, Samsung or VIDAA TV yet.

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
How to put it on a TV: [docs/install/](docs/install/README.md). Every release carries a file for each of
these TVs (LG `.ipk`, Samsung `.wgt` that you sign for your own TV, VIDAA `.zip`); the install guides say how
to use them.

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
