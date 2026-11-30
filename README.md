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
| ![A series with seasons and episodes](docs/screenshots/series.jpg) | ![The Kids tab](docs/screenshots/kids.jpg) |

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

## What it does

- **One catalog.** The same film listed in ten categories, three languages and four qualities becomes
  one title, in your language when it exists, with the other versions selectable.
- **Your language.** Choose it in Settings (new installs start in the TV's own language). English
  is the fallback; every other language is left out. Works with the usual ways providers label things:
  `┃NL┃`, `[DE]`, `FR:`, `Movies | EN`, "Dutch Movies", "Turkse series".
- **Home, Films, Series, Kids** with rows ordered by your taste, the time of day and the season; Top 10
  and "new and popular" per streaming service from TMDB.
- **Services.** Pick a service from the logo top left; the whole app then shows only that service's
  titles.
- **Genres** with combinable filters for kind, year and sort order.
- **Player.** Resume, "Skip intro" and "Skip recap", next episode when the credits start, subtitles and
  audio tracks, fast skipping, and "Still watching?" after three episodes nobody touched the remote for. The TV switches to the film's own frame rate when its settings allow it.
- **Live TV on Home.** Continue Watching combines movies, episodes and up to four channels watched for at least two minutes during the last day, ordered by last viewing time; long-press removes either kind of item. Quick zaps, buffering, pauses and Home previews do not count. Channels expire after 24 hours without another qualifying watch. Separate Dutch TV and favorite-channel rows show current/next programme details, a full-size muted live preview and programme stills. Local channels appear before the guide/highlight scan finishes. A prominent TV guide shortcut, direct Football and Formula 1 rows, and live/upcoming
  highlights from your provider's guide. Upcoming cards can schedule Android notifications; select
  an existing reminder again to cancel it. Settings → What you want to see → Home layout selects Mixed (default), Live TV first, or Movies and series first. Continue Watching and Top lists stay near the top. Mixed uses recent viewing affinity, preserves the recommender’s popularity order without evidence, and only promotes genres supported by watched titles or ratings; ordering stays stable within a Home visit. Delivery depends on Android's background scheduling.
- **One entry per channel.** Quality copies are combined into stations and useful categories instead
  of the provider's HD/4K folders. Auto chooses the highest labelled quality and tries alternatives
  on failure; the player's Quality / source menu lets you choose a specific stream for that session.
  Conflicting guide IDs stay separate to avoid mixing regional editions.
- **Sports on Home.** Guide-based highlights prioritise major football and F1 events plus favourite
  channels, preferring Dutch/Flemish and English coverage and excluding known other languages and labelled recaps. Provider guide data supplies titles/times and programme icons/backdrops when available. Exact local/TMDB title matches and cached preview frames supply programme stills; TVmaze supplies fallback artwork for uniquely matched shows, and matched ESPN fixtures may provide team logos. Unmatched generic league broadcasts are not promoted as live matches. Optional ESPN scoreboard enrichment supplies matching football/NBA/NFL scores and F1
  session status. These are editorial picks, not measured audience popularity. ESPN is a best-effort
  public endpoint; unavailable or unmatched scores never prevent opening a channel.
- **Live TV.** Last channel on start, up/down zapping, number keys, channel lists, favourites, a
  timeline guide (press ▶) with a focused Sports filter for familiar or identifiable Dutch/Flemish/English sports stations; the full provider feed list remains under All channels. Supports watching a programme from its beginning where the provider allows it.
  OK brings up pause, skip, the channel list, the guide and a sleep timer; rewind works on channels with an archive.
- **Search** with an on-screen keyboard or your voice, in films and series and in the TV guide of
  every channel ("when is the race on?").
- **More than one subscription.** Add a second line in Settings and switch between them; your history
  and list go along.
- **Private.** Your history, list and progress stay on the TV. The app talks only to your provider,
  to TMDB (posters, genres, descriptions, trending lists), to TVmaze (fallback artwork for viewed programmes), to TheIntroDB and IntroDB (skip times), to ESPN (sports scoreboards while Home is open) and to GitHub (update check).

The app's own texts are in English, Dutch, German, French, Spanish and Turkish, following the TV's language.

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
- Additional programme data and artwork are sourced from [TVmaze](https://www.tvmaze.com).
  TVmaze API data is licensed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
  Programme-title matching and selection happen locally; artwork is displayed from the original image URLs.
- Licenses of the software BoschTV is built with: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
- Use BoschTV only with a subscription that holds the rights to what it streams where you live. That
  is your responsibility; the authors have no knowledge of or control over what a provider offers.
- Issues and pull requests that name, link to or ask for providers or playlists are closed.

## License

[MIT](LICENSE)
