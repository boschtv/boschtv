# Inventory 6: catalog rules (sync, titles, rows, recommendations)

Source: `app/src/main/java/nl/boschtv/tv/` (version 2.31.0). Paths below are relative to that folder.

## Catalog rules

### Catalog sync: what is fetched and in which order
| Feature | Where | Port |
| --- | --- | --- |
| A sync first asks the provider for the account (`player_api.php` without action); a missing `user_info` fails with the "invalid" error, `auth` 0 fails with the "login" error | Xtream.kt: account | same |
| An account whose status is expired, disabled or banned, or whose `exp_date` is in the past, is not active; the sync stops with the "expired" message and stores it as the login problem | Xtream.kt: account; Sync.kt: run, sync | same |
| The account is saved on every sync (expiry, max connections, trial flag, allowed formats, the server's time zone for catch-up) | Sync.kt: run; Xtream.kt: Account | same |
| Order of one sync: account (2%), the three category lists (6%), movies (12%, saved at 50%), series (55%, saved at 82%), live channels (86%), finishing (97%) | Sync.kt: run | same |
| The three category lists are VOD, series and live, fetched before any list; categories are classified once per sync with one provider profile | Sync.kt: run | same |
| Movies come from `get_vod_streams`, series from `get_series`, channels from `get_live_streams`, each as one call for the whole list | Sync.kt: collect, syncChannels | same |
| Big lists are read item by item as they stream in (an array or an id-keyed object), never held as one blob | Xtream.kt: forEach | player: none; same logic, but a web app must stream-parse (fetch + ReadableStream) on a TV with little memory |
| An empty or cut-off answer (end of file) counts as an empty list, not an error; a non-2xx answer fails with "server error <code>" | Xtream.kt: get | same |
| Every request sends the User-Agent "BoschTV/2.0 (Android TV)" | Xtream.kt: USER_AGENT | platform: a browser cannot set User-Agent; the web port needs a proxy-free fallback or accepts the browser's own |
| Progress texts shown in order: connecting, categories, movies, saving movies, series, saving series, channels, finishing | Sync.kt: run (step) | same |
| Progress runs as a fraction 0.02 to 0.97 with a message; it is shown on every screen only when the viewer asked for the sync (Settings), a background sync shows it only in Settings | Sync.kt: SyncState.Running, shown | same |
| A second sync request while one runs is ignored and returns success | Sync.kt: sync (mutex) | same |
| Once started, a sync finishes even if something starts playing; it runs at low priority | Sync.kt: sync, background | platform: no background thread priority; use a Web Worker so the UI does not stutter |
| The old catalog stays usable until the new one is completely in; only titles whose fingerprint changed are written, in chunks of 400 | Sync.kt: store | storage |
| Titles that disappeared from both provider lists are deleted (with their episodes), only after both lists are completely in | Sync.kt: run | storage |
| A title that left under one key and came back under another (same kind, name, year, e.g. new TMDB id) hands its stored pictures, description and genres to the new entry | Sync.kt: carryOver | storage |
| Titles first listed without a TMDB number keep their key when the list later leaves the number out again (matched by kind, name, year); two alike titles are not guessed | Sync.kt: run (known), collect | same |
| A title that now points at another provider entry loses its stored episode list and its detail is marked stale | Sync.kt: store (movedTitles) | storage |
| A list that leaves out a poster, backdrop or description does not blank what an earlier list gave | Sync.kt: keepProviderArt | storage |
| Half-finished list guard: with 500 or more items, if the share of titles without a poster jumps more than 25 points above the stored catalog's share, the sync fails with "incomplete list" and keeps the old catalog; the first sync has nothing to compare with | Sync.kt: complete | same |
| A failed sync shows its error text (or the generic "sync failed"), an auth failure also stores the problem for the login screen | Sync.kt: sync | same |
| After a sync with changes, screens reload (version counter bumps) and home caches rebuild; with no change nothing rebuilds | Sync.kt: sync | same |
| The channel list is only rewritten when groups or channels differ from what is stored | Sync.kt: syncChannels | storage |
| Old programme guide rows are pruned at the end of a sync (programmes ended more than 6 hours ago, and anything older than 8 days) | Sync.kt: run | storage |
| After a sync a short report is saved for Settings: categories used of total, whether the provider labels languages, titles and the percentage with a genre, channel count, and a "no services found" note when none | Sync.kt: report | same |
| The sync report line reads like "1,204 of 1,402 categories used · 92% with a genre · ..." joined with " · " | Sync.kt: report | same |
| The catalog is re-read after an app update when the reading rules changed: a format number (now 3) is compared with the stored one | Sync.kt: CATALOG_FORMAT | same |

### Catalog sync: when and how often
| Feature | Where | Port |
| --- | --- | --- |
| A background job refreshes the catalog every 8 hours, only with a network connection | Sync.kt: SyncWorker.schedule | android-only: no work while the web app is closed; closest is a sync on app start and a timer while open |
| A job that is not allowed to run now (something plays, or the app just opened) is retried 15 minutes later (linear back-off) | Sync.kt: SyncWorker | android-only: use a timer while open |
| The job does not start in the first minute after the app opens or while something plays; a catalog that is days old is updated anyway | Sync.kt: SyncWorker (catalogUpdate) | same |
| After a successful catalog sync the job re-checks next episodes for series you are caught up on, then (only if nothing plays and the app did not just open) refreshes trends, TV guide, free guide, 150 film details and up to 3000 trend look-ups, then publishes Android "Watch next" | Sync.kt: SyncWorker.doWork | platform: Watch next is android-only (see below) |
| Three failed attempts in a row end the job as finished, otherwise it retries | Sync.kt: SyncWorker | android-only |
| On app start with no catalog yet, or when asked for in Settings ("force"), the sync starts at once; Settings-asked sync shows its progress on every screen | App.kt: refreshIfStale | same |
| Otherwise the app waits 60 seconds after opening, then updates only if the catalog is due; if something plays it waits until playback ends and asks again | App.kt: refreshIfStale; Watching.kt: START_GRACE_MS | same |
| A catalog counts as due when the last complete sync is 6 hours old or older, when the app now reads names differently (CATALOG_FORMAT changed), or when the last sync was cut off | Watching.kt: catalogUpdate, CATALOG_DUE_MS | same |
| A catalog 3 days old or older is updated anyway, even while something plays or the app just opened | Watching.kt: CATALOG_OVERDUE_MS | same |
| Right after a sync (and on start) every series you are caught up on gets its episode list re-checked so a new episode appears in Continue watching | Library.kt: refreshNextUp | same |
| After a refresh the 40 series watched last are asked for new episodes; of up to 400 watched longer ago only those where the provider says something came in since (or says nothing: once a week), at most 40 at a time | Library.kt: refreshNextUp, mayHaveMore | same |
| After the catalog check: trending lists refresh (12-hour rule), guide, 200 film details and up to 4000 TMDB look-ups; each waits while something plays; screens rebuild after the first look-up batch and after the last | App.kt: refreshExtras | same |
| Background downloads (catalog, guide, details, posters) pause while any player or trailer is on screen | Watching.kt: awaitIdle | same |

### Provider names become titles
| Feature | Where | Port |
| --- | --- | --- |
| A label in front of a name is removed: "┃NL┃ Landman", "|NL| Landman", "[NL] Landman", "(NL) Landman", "NL: Landman", "NL | Landman", "NL- Landman", "NL┃ Landman" | core/Text.kt: Tags.of, strip | same |
| A trailing label is removed: "Landman | NL", "Landman [EN]", "Landman (NL)" | core/Text.kt: Tags.suffix | same |
| Two labels in front both go: "NL┃ ┃NL┃ Cooper & Fry", "NL┃ [NL] Landman", "[NL] ┃NL┃ Landman"; after the first only a known language goes, so "NL┃ UFC ┃ WWE" keeps "UFC WWE" | core/Text.kt: Tags.strip | same |
| A bare code and a space ("NL Landman", "DE Landman", "MULTI NL Landman") is a label only for a known 2 or 3 letter code, and only when the rest of the name has small letters; "DE KAMPIOENEN" in capitals stays a title | core/Text.kt: Tags.bareCode | same |
| Codes that are also words (IT, US, IS, NO, IN, ID, MY, AL, BE, CA, BA, SI, AT, AF, KU, PH, AR, ME) are labels only with a separator ("IT: ..."), never bare | core/Text.kt: Tags.notBare | same |
| Loose forms ("FBI: Most Wanted", "CODE - title") count as a label only when the code is a known language, so such titles stay titles | core/Text.kt: Tags.prefix, suffix | same |
| Labels that are not countries (PPV, UCL, VIP, VOD, UHD, 4K, 8K, HD, FHD, SD, 3D, TOP, NEW, TV, HEVC, 24/7, LIVE, MULTI) mean no language | core/Text.kt: Tags.notCountries | same |
| "MULTI" is a label that carries every dub at once; it names no language | core/Text.kt: Tags.MULTI | same |
| A label with a quality behind it ("FR-4K", "TR-3D") reads as that language; an unknown code of up to 3 letters is "other" (a foreign language) | core/Text.kt: Tags.language | same |
| A year in brackets "(2026)", "[2026]", "(2019-)" or "(2019-2021)" is removed from the name and becomes the year (the last one wins); a trailing " - 2026" works too | core/Text.kt: Titles.clean | same |
| Square-bracket text, parenthesised capital words "(HD)", "(4K UHD)", dub notes "(NL gesproken)", quality words (4K, UHD, 2160p, Dolby, Dolby Vision, HEVC, x265, h265) and symbol/emoji junk are removed from the name | core/Text.kt: Titles.clean | same |
| Quality is read before cleaning: Dolby Vision wins over 4K (4K, UHD, 2160p) which wins over HEVC; otherwise none | core/Text.kt: Titles.clean | same |
| "NL gesproken", "NL audio", "Vlaams gesproken" in a name marks the listing as dubbed | core/Text.kt: Titles.dub | same |
| If nothing is left after cleaning ("NL┃ [REC]") the name without its label is shown, never an empty name | core/Text.kt: Titles.clean | same |
| A series' dubbed listing keeps its own title: name gets " (NL gesproken)" and its key ends in ":nl", so it is a separate title from the original series | Sync.kt: collect | same |
| For a film the dubbed flag only changes which copy is preferred; it does not add text to the name | Sync.kt: collect (dubbed) | same |
| Year of a title: the one in the name, else the provider's release date (`releaseDate`, `release_date` or `year`, first 4 digits) | Sync.kt: collect | same |
| A long-running series listed per season ("GTST (2026)") shows the earlier release year when that is a valid year before the name's year | Sync.kt: collect (shownYear) | same |
| Rating from the provider counts only from 0.1 to 9.4; 9.5 and above is a placeholder and becomes 0 | Sync.kt: collect | same |
| Poster comes from `stream_icon` (films) or `cover` (series); the plot is cut to 700 characters; the first backdrop path is kept | Sync.kt: collect | same |
| Added time is `added`, else `last_modified`, else 0 | Sync.kt: collect | same |
| Adult items (`is_adult`) and adult categories (adult, adults, xxx, 18+, porn) are never shown | Sync.kt: collect; Taxonomy.kt: Categories.adult | same |
| A channel name is cleaned the same way (label, square brackets, symbols) and falls back to the raw name when empty | core/Text.kt: Titles.channel | same |
| Divider rows in channel lists ("☰☰☰ NL JEUGD PAKKET ☰☰☰", empty names, 6 or more symbols and the same first and last symbol or starting with # = *) are skipped | core/Text.kt: Titles.isDivider; Sync.kt: syncChannels | same |
| An episode title "┃NL┃ Show (2026) - S01E02 - The title" shows as "The title"; a name that is only a number ("Episode 3", "Aflevering 3", "E03", "3") is a placeholder and replaced | core/Text.kt: Titles.episode, isPlaceholderEpisodeName | same |
| An episode without a name shows "Episode N" | Catalog.kt: fetchSeries (episode_n) | same |
| Search text is lower case, accents removed, only letters and digits | core/Text.kt: Titles.fold | same |
| Search reads Arabic and Persian spellings as one: ي/ی, ك/ک, ة/ه and the forms of alef are the same letter, ۳ and ٣ are 3, vowel marks and the stretch line do not count, and a word is found with or without a (half-)space in it | core/SearchText.kt | same |
| Search reads a Hebrew final letter as the letter (ם is מ), and skips vowel points and the marks of an abbreviation (צה״ל is צהל); Greek accents and the final ς do not matter; Russian ё is е | core/SearchText.kt | same |
| These rules are for search only: the folded name that favourites, history and sync go by (Titles.fold) did not change | core/SearchText.kt | same |
| Only a numeric, non-zero provider TMDB id is trusted; IMDb ids like "tt0111161" and zero are ignored | core/Text.kt: Titles.tmdbId | same |
| TMDB data is ignored when its title is not the provider's: all words of one must be in the other (ignoring a, the, de, het, en, und, la, le...), roman and spelled numbers read as digits, "Spiderman" equals "Spider-Man"; the viewer's language, original and English names are all tried | core/Text.kt: Titles.sameTitle; Trends.kt: fetch | same |

### One title from several copies
| Feature | Where | Port |
| --- | --- | --- |
| Copies of one film or series across categories are one tile; the key is the TMDB number ("m:t123", "s:t123") or else kind + folded name + year ("m:n:landman:2025") | Sync.kt: collect, Candidate | same |
| A film listed under another film's TMDB number becomes a film of its own, by name and year ("m:n:avengers endgame encore:2026"), so no device plays it in the other's place. Only when the list itself has it under another number: the film it is an edition of (a name ending in encore, extended, remastered, IMAX, uncut or unrated), or one of the same name and year while the other names under the number are more than a year away. Translated names stay one film | WrongNumbers.kt; Sync.kt: partFilms | same |
| Which copy is shown and played first is the lowest score: place of its language in the viewer's list x 100 (first 0, second 100, ...), +50 for a listing that names no language (MULTI), +10 dubbed, +4 for 4K/Dolby/HEVC; so an earlier language beats a later one whatever the quality, a language-labelled listing beats MULTI, undubbed (or subtitled) beats dubbed, plain beats 4K | Sync.kt: listingScore | same |
| Flemish and Dutch are one step in the viewer's list but stay distinct exact languages | Language.kt: spoken; Sync.kt: Listing | same |
| Merged copies keep the best poster (the winner's, else any), plot and backdrop, the highest rating and the newest added time, and the union of genres, services and flags | Sync.kt: merge | same |
| A film's copy in another of the viewer's languages stays as a version named by its language ("en", "fa") only when it is not dubbed and has no quality marker, and only where it sounds different: between languages that keep the original sound (Dutch and English, say) it is a "copy", except for children's, family and animation films and next to a dubbed or unlabelled listing; a provider's own "(Dub)"/"(Sub)" copies are named "dub:fa"/"sub:fa"; otherwise it is a "copy" with a description like "en 4K" | Sync.kt: filmAlts | same |
| A film's other quality copies are kept under their quality label (4K, Dolby Vision, HEVC) or "dub", one per label; extra copies with an already-used label are "copy" entries | Sync.kt: merge (alt) | same |
| At most 4 "copy" entries per film; at most 12 other listings are collected per title | Sync.kt: MAX_COPIES, merge | same |
| A film's sharper version (4K or Dolby Vision) from a listing made for exactly the language of the one that plays is marked "same": same subtitles, so it may play first; a MULTI listing or another language is never marked | Sync.kt: filmAlts | same |
| A series' sharper listing (Dolby Vision first, then 4K) in exactly the same language is offered as a choice; the main listing must be language-labelled | Sync.kt: seriesAlts | same |
| A series' other listings become "copy" entries described by their language ("en", "dub:fa"), "multi" or "other", with a quality appended ("en 4K"), or nothing when it is the same language elsewhere | Sync.kt: seriesAlts, copyDesc | same |
| A title's version list is: the title's own file (labelled "original" for home language or "en"), then the choice versions; copies are listed after those in the player's full version list; a stream id seen twice is listed once | Catalog.kt: versions, allVersions | same |
| "Sharper" versions of a film are only 4K/Dolby Vision files marked "same"; for a series the sharper listing choices | Catalog.kt: sharper | same |
| One request per listing fetches the same episode in a series' other listings (for fallback and the version list) | Catalog.kt: episodeCopies | player: needs the same provider calls |
| Each title's fingerprint decides whether it is rewritten; an unchanged title costs no write | Sync.kt: store (coreHash) | storage |

### Language rules (what is shown for which content language)
| Feature | Where | Port |
| --- | --- | --- |
| The viewer keeps two ordered lists: languages for films and series, and countries for TV (each "All channels" or "Sport only"). A new install starts with the TV's own language and English, and the TV's own country and British sport (Dutch on a Belgian TV is Flemish; anything unknown is English) | core/Taxonomy.kt: ContentPrefs, start; core/Language.kt, core/Country.kt: ofDevice | platform: TV locale (navigator.language) |
| The settings from before the lists carry over: the home language, then Flemish for a Dutch viewer who had it on, then English unless switched off; the countries of that language, and the UK for sport only (all English-speaking countries when English TV was on) | core/Taxonomy.kt: ContentPrefs.legacy | same |
| Language labels are recognised by code (NL, NED, DE, GER, FR, ES, IT, PL, TR, AR, BE, VL, UK, US, IR, FA...) and by words in names ("German Movies", "Nederlandse films", "Turkse series", "Irani New Movies") | core/Language.kt | same |
| About fifty languages can be chosen; a few names are too broad to be one language (Nordic, Asian, African) and are only recognised to keep them out; an unknown code of up to 3 letters between bars counts as another language | core/Language.kt: choices; core/Text.kt: Tags.language | same |
| A language's rank is its place in the viewer's list, 0 for the first; Dutch always suits a Flemish viewer, Flemish suits a Dutch one only when it is in the list | core/Taxonomy.kt: ContentPrefs.rank | same |
| What is in no list is left out | core/Taxonomy.kt: ContentPrefs.rank, tv | same |
| A category with a language the viewer does not want is dropped entirely, with all its titles | core/Taxonomy.kt: Categories.classify | same |
| A foreign language named in words inside a home-labelled category wins ("┃NL┃ TURKS NU TE ZIEN", "┃NL┃ BOLLYWOOD" are dropped) | core/Taxonomy.kt: Categories.classify | same |
| A provider is judged once per sync: if at least 30 percent of its category names carry a language, it is a "labelling" provider and unlabelled categories are treated strictly; otherwise everything unlabelled is kept as home content | core/Taxonomy.kt: ProviderProfile.of | same |
| An unlabelled film/series category counts as the viewer's first language | core/Taxonomy.kt: Categories.classify | same |
| The provider's own language (the one most of its categories name) is what its "(Sub)" and "(Dub)" categories and titles are in: both play in it for who chose it; for others a dub is dropped and a subtitled title counts as unlabelled in their first language | core/Taxonomy.kt: ProviderProfile.base, Categories.use | same |
| An unlabelled category's titles are decided one by one by their own label ("NL: Dune" kept, "DE Dune" dropped if German is not wanted) | Sync.kt: collect | same |
| A MULTI-labelled title inside a Dutch category counts as not language-labelled (it carries every dub; its subtitles are a guess) | Sync.kt: collect | same |
| Each title stores the rank of the language it plays in: 0 for the first in the list, 1 for the next | Sync.kt: collect (lang) | same |
| Titles are listed by the rank of their language in every row and grid (dutchFirst) except year order, AZ and Top order | Catalog.kt: TitleQuery.select | same |
| A title with a Dutch copy but also an English copy keeps the English copy as a version, since the Dutch one may be dubbed without another audio track | Sync.kt: merge | same |
| A channel's country: its group's name ("Iran \| GEM", "┃NL┃ SPORT"), else its own label ("IR: GEM TV"), else the viewer's first country when the provider does not sort by country, else the Arab world for an Arab brand (beIN, MBC...), else International | core/Taxonomy.kt: Categories.countryOf; core/Country.kt | same |
| Channels are kept for the viewer's countries only, in the order of the list; of a "Sport only" country just the sport channels. How many channels each country has is stored, so Settings can list the provider's countries first | Sync.kt: syncChannels; Prefs.kt: countryCounts | same |
| Channels in an unlabelled group go by their own label ("DE: ZDF" is Germany's, "NL: NPO 1" the Netherlands') | core/Country.kt: ChannelLabel | same |
| A channel keeps its position number inside its group (1,2,3 in provider order) and a catch-up flag; days of catch-up are limited to 0 to 30 | Sync.kt: syncChannels | same |
| Channel copies of one station (HD, 4K, "ESPN" and "ESPN 1" sharing a guide id) belong to one family and show once | Sync.kt: syncChannels; core/ChannelCopies | same |
| Descriptions are asked from TMDB in the locale of the viewer's first language (nl-NL, nl-BE, en-US, fa-IR...); the region of that locale is the watch region | core/Language.kt: locale, region | same |

### Genres, services and flags
| Feature | Where | Port |
| --- | --- | --- |
| 23 genres exist: Action, Adventure, Comedy, Drama, Thriller, Crime, Romance, Science fiction, Fantasy, Horror, Mystery, Family, Kids, Animation, Anime, Documentary, History, War, Western, Music, Reality, Sport (and shown as a set of up to 3 labels where space is small) | core/Taxonomy.kt: Genre | same |
| A title's genres are the union of what its category names say (in Dutch, English, German, French, Spanish, Italian, Portuguese, Polish, Turkish words), what the provider's `genre` field says, what the provider's detail page says, and what TMDB says | core/Taxonomy.kt: Genre.mask; Sync.kt; Catalog.kt: saveInfo; Trends.kt: tmdbGenres | same |
| TMDB genre ids map onto ours: 28 Action; 12 Adventure; 10759 Action+Adventure; 16 Animation; 35 Comedy; 80 Crime; 99 Documentary; 18 and 10766 Drama; 10751 Family; 14 Fantasy; 10765 Sci-Fi+Fantasy; 36 History; 27 Horror; 10402 Music; 9648 Mystery; 10749 Romance; 878 Sci-Fi; 53 Thriller; 10752 and 10768 War; 37 Western; 10764 Reality; Kids, News, Talk and TV Movie are ignored so kids' titles stay decided by the provider's categories | Trends.kt: tmdbGenres | same |
| Eleven mixes exist as two genres at once, shown as their own genre rows: romantic comedy, action comedy, crime thriller, sci-fi action, romantic drama, horror comedy, crime drama, war drama, fantasy adventure, family animation, mystery thriller | core/Taxonomy.kt: Mix | same |
| 24 streaming services are recognised from category names (Netflix, Prime Video, Disney+, Videoland, HBO Max, Apple TV+, SkyShowtime, Viaplay, NPO Start, NLZIET, Paramount+, Discovery+, Pathe Thuis, Hulu, Peacock, Streamz, VTM GO, VRT MAX, BBC, Canal+, KIJK, MGM+, Crunchyroll, National Geographic), each with a brand colour; order = display priority | core/Taxonomy.kt: Service | same |
| Only services with at least 12 titles on this line are offered | Catalog.kt: services | same |
| Editorial flags come from category names in many languages: Top (top 10/100, trending, populair, beliebt, tendances, tendencias, piu visti, populer), Cinema (bioscoop, cinema, kino, cine, en salles, in theaters, box office), Christmas (kerst, christmas, xmas, weihnacht, noel, navidad, natal, swiat, yilbasi), Sinterklaas | core/Taxonomy.kt: Flags | same |
| The order of titles inside a provider "Top" category is kept as a rank (1, 2, 3...; English ones get 1000 added); the rank, not the flag, sorts the Top row | Sync.kt: collect (topCounters); Catalog.kt: Sort.TOP | same |
| A category label is shown prettied ("NEDERLAND HD | TERUGKIJKEN" becomes "Nederland HD"): first part, symbols removed, capital words of 4+ letters without digits turned to Title case | core/Taxonomy.kt: Categories.pretty | same |
| Genre/service/flag signals apply to films and series only; live groups carry none | core/Taxonomy.kt: Categories.classify | same |

### Kids rules
| Feature | Where | Port |
| --- | --- | --- |
| Kids is a switch on a profile ("Kids profile"); there is no Kids tab. A kids profile sees Home, Movies, Series and Search limited to titles with the Kids genre | MainActivity.kt: Tab.HOME/MOVIES/SERIES/SEARCH; Recommender.kt: home (must) | same |
| Kids genre comes from category or genre words: kids, kinderen, kinder, jeugd, baby, peuter, K3, nick..., cartoon, sinterklaas, enfants, jeunesse, ninos, infantil, bambini, dzieci, cocuk | core/Taxonomy.kt: Genre.KIDS | same |
| Outside a kids profile, kids and sport titles are left out of every normal row and grid by default ("not sport, not kids"), except when the row itself asks for that genre | Catalog.kt: TitleQuery.genresNone | same |
| In a kids profile Continue watching, My List and "Watch again" rows are not shown on Home; Top 10 and trend rows only hold kids titles; a plain Home page shows kids-only recommendation rows | Recommender.kt: home | same |
| Outside kids mode trend lists (Top 10, Popular, service rows) leave kids titles out | Recommender.kt: ranked | same |
| Sinterklaas row (8 Nov to 5 Dec) appears only in kids profiles | Recommender.kt: seasons (kidsOnly) | same |
| "Because you watched" in a kids profile starts only from kids titles and suggests only kids titles; the Sport row is hidden | Recommender.kt: home | same |
| "More like this" for a kids title keeps kids titles; for a non-kids title it removes kids titles | Recommender.kt: similar | same |
| "Recommended for you" shows kids titles only on the kids page, or for a profile with a clear kids taste (kids genre affinity above 0.3) | Recommender.kt: recommended | same |

### What counts as new
| Feature | Where | Port |
| --- | --- | --- |
| A tile shows the word NEW when the title was added less than 10 days ago and (it has no year, or its year is this year or last year) | Catalog.kt: Card.isNew | same |
| A series tile shows "NEW SEASON" or "NEW EPISODES" (upper case) when its known episode list has new ones; that takes precedence over NEW | Catalog.kt: Card.newBadge | same |
| New episodes are those added within the last 14 days and more than 2 days after the series' first episode, so a series put up whole last week is not "new episodes" | NewEpisodes.kt: newEpisodes | same |
| A whole new season (every episode of it is new) is "new season"; a few extra episodes of a season are "new episodes" | NewEpisodes.kt: newSeason, WhatsNew.update | same |
| Which series count as new is worked out from stored episode lists of series with an episode added within the last 15 days; it is recomputed after every catalog sync and every series page fetch | Catalog.kt: refreshWhatsNew, fetchSeries | same |
| The "New movies" row sorts by added time and counts a film as new whenever it was added (an older film that just arrived counts) | Recommender.kt: home | same |
| The "New series" row requires a release year of this year or last year, so long-running shows do not look new forever | Recommender.kt: home | same |
| A series' episode air year comes from the episode, else the season's air date | Catalog.kt: fetchSeries | same |
| A series listed per season counts from the earlier release year, so a soap that restarts a season is not "new" | Sync.kt: collect (shownYear) | same |

### Continue watching, progress and history rules
| Feature | Where | Port |
| --- | --- | --- |
| Continue watching has one tile per title: the film or the episode in progress, at most 30, newest first. An episode from before the furthest one seen only counts when more than five minutes of it (or a quarter, if short) were watched, or the one before it was finished just before | Library.kt: continueWatching | same |
| Nothing is saved until the viewer is a minute in (unless a progress row already exists) | Library.kt: save | same |
| A film or episode is finished when at least 93 percent is played, or (for files over 10 minutes) less than 2 minutes remain | Library.kt: save | same |
| Watching something again that was finished keeps its checkmark; after five minutes it is in Continue watching with its place, and at its end the next episode follows. A shorter look changes nothing | Library.kt: rewatching | same |
| Finishing an episode adds the next episode to Continue watching (at 0) | Library.kt: queueNext | same |
| After a catalog sync, a series you are caught up on gets its episode list re-checked (at most 40 series from the last 400 progress rows); a newer episode is added to Continue watching labelled "New season - S2" or "New episode - S2 E5" | Library.kt: refreshNextUp | same |
| A series with an episode in progress is not re-checked for new ones; an old episode opened for a moment does not count as in progress | Library.kt: refreshNextUp | same |
| The tile's label is the episode line "S2 · E4 · name" (or the "new" label above), else "<time> left" rounded down to whole minutes | Library.kt: continueWatching, episodeRow, remaining | same |
| The tile's progress bar is position over duration (0 to 1); a still of the episode (from the episode list), else the progress row's image, else the title's backdrop is the wide picture | Library.kt: continueWatching | same |
| An unknown length keeps the length saved earlier or the catalog's, so the bar does not empty while a player is still loading | Library.kt: save | same |
| Titles not touched for 90 days leave Continue watching | Library.kt: CONTINUE_MAX_AGE_MS | same |
| Hiding a title from Continue watching removes it from that row only; watching it again later (updated after the hide time) brings it back; history and resume point are kept | Library.kt: removeFromContinue, shownInContinue | same |
| Play on a series resumes the episode in progress at its position, else the episode after the furthest finished one, else episode 1; if the saved episode no longer exists the first episode after it is taken | Library.kt: resumePoint, resumeEpisode | same |
| A film resumes on the version the viewer chose, if the provider still has it, else the title's own file | Catalog.kt: resumeUrl | same |
| A countdown "episodes left in season" only counts when the season has at least 3 episodes | Library.kt: leftInSeason | same |
| History, My List, thumbs and favourites belong to the active profile; clearing history also clears the hidden list | Library.kt | storage |
| My List shows titles in the order added, newest first, skipping titles that no longer exist on this provider | Library.kt: myList | storage |
| A thumbs up or down is stored per profile, can be removed again | Library.kt: rate | storage |
| A favourite channel is stored by channel name (plus guide id); it matches every channel of that name in the current list, and only when no channel has the name does the guide id match, taking the first only | Library.kt: matchFavorites | storage |
| Starring a channel stars all its copies; unstarring removes whichever copy it was made on | Library.kt: toggleFavorite | storage |
| Titles never suggested: anything this profile started or finished (last 400 progress rows) and every thumbs down | Library.kt: hidden | same |

### Detail fetches (what a title page and tile pull from the provider)
| Feature | Where | Port |
| --- | --- | --- |
| A film's detail (`get_vod_info`) is fetched once: plot (cut to 1200), backdrop, genres, duration, cast (300), director (120), trailer; a failed fetch is marked and retried at the next background pass | Catalog.kt: fetchMovie, saveInfo, Enricher | same |
| A series' detail (`get_series_info`) is refreshed when older than 6 hours: whole episode list (season, number, name, container, duration, picture, plot cut to 500, added date, air year) replaces the stored one | Catalog.kt: detail, fetchSeries | same |
| Episode lists can come as a list or a season-keyed map; both are read | Catalog.kt: fetchSeries | same |
| A film's length: what the player measured (if at least a minute), else TMDB's running time when the provider's is under half of it, else the provider's, else TMDB's | Catalog.kt: filmLength | same |
| The big picture of a title: TMDB's textless backdrop first, then the provider's detail picture, then the list's picture | Catalog.kt: backdrop | same |
| A film's file info (resolution, codec, HDR, size) comes from `get_vod_info` per stream id | Catalog.kt: movieFile | same |
| Film details are filled in the background one at a time with a 1.5 second pause, 10 at a time from a queue ordered by those missing a plot or picture first, then home language, newest first; stops after 3 failures in a row; waits while something plays; 150 per background run, 200 per app start | Catalog.kt: Enricher | same |
| The description shown is TMDB's in the viewer's language, else the provider's detail plot, else the provider's list plot; TMDB's English one only if nothing else exists | Catalog.kt: toCard; Trends.kt: fetch | same |
| The poster shown is TMDB's poster when it has one, otherwise the provider's | Catalog.kt: toCard; Daos.kt: ROW_COLUMNS | same |
| A tile's plot is cut to 360 characters in rows | Daos.kt: ROW_COLUMNS | same |
| A title tile or hero never waits on the network when focused: its card holds poster, backdrop, plot, logo and key art | Catalog.kt: Card | same |
| The tile you rest on and the next 3 get their description, picture and genres fetched just before they show, after 350 ms of rest; each title is asked once | Prefetch.kt: want, fill | same |
| Tiles on screen without a poster are looked up at TMDB at once, each once | Prefetch.kt: needPosters | same |
| A wide tile's missing art is looked up once; the tile the focus ring is on or about to reach goes first | Prefetch.kt: needArt | same |
| A series' preview plays the first episode; a film's preview plays the film itself | Catalog.kt: previewUrl | player: preview plays the real stream |

### Home, Movies and Series rows (in the order they appear)
The same builder makes Home (films and series mixed), Movies, Series, a streaming-service page and the kids view. A row is shown only when it has at least its minimum number of tiles (5 unless stated). Every row has a "See all" grid with the same filter, 60 titles.

| Feature | Where | Port |
| --- | --- | --- |
| 1. Continue watching (wide tiles): the profile's unfinished titles, filtered to the page's kind and service; not on kids profiles | Recommender.kt: home | same |
| 2. "Top N movies this week" (Top 10 style, ranked): the first 10 of TMDB's weekly trending list that this line has, films only; shown with 5 or more; on a service page "Top N movies on <service> this week" | Recommender.kt: home | same |
| 3. "Top N series this week": the same for series; on Home both Top rows appear (films first), on Movies only films, on Series only series | Recommender.kt: home | same |
| 4. Recommended for you: only when the profile has history; up to 36 titles; needs 6 | Recommender.kt: recommended | same |
| 5. "Because you watched X" (or "Because you liked X" after a thumbs up): the first one right under Recommended; needs 6 titles not already watched or disliked; up to 30 | Recommender.kt: home | same |
| 6. My List: the profile's saved titles in saved order (newest first); not on service pages or kids | Recommender.kt: home | same |
| 7. On a service page only: "New and popular on <service>": TMDB's popularity list for that service, needs 6, up to 40 | Recommender.kt: home | same |
| 8. New movies: "Recently added movies" (Home), "Recently added" (Movies), "New movies on <service>"; the 40 most recently added films, home language first; skipped on the Series page | Recommender.kt: home | same |
| 9. New series: needs a release year of this year or last; 40; skipped on the Movies page | Recommender.kt: home | same |
| 10. Seasonal rows (only inside their dates, personal ranking, up to 40): Sinterklaas 8 Nov to 5 Dec (kids only); Christmas ("Getting into the Christmas spirit") 15 Nov to 31 Dec, recent releases first with well-rated older ones between them; "Laughing out the year" 27 to 31 Dec (comedy, rated 6.5+); "A good start to the year" 1 to 7 Jan (comedy or family, 7.0+); "For Valentine's Day" 7 to 15 Feb (romance, 6.0+); "Around 4 and 5 May" 27 Apr to 5 May (war or history, 6.5+); "Summer evening movies" 1 Jul to 31 Aug (films, adventure or comedy, 6.8+); "Scary films for Halloween" 15 Oct to 1 Nov (horror, 5.5+) | Recommender.kt: seasons | same |
| 11. "Choose your streaming service" (round logo tiles, one per service with 12+ titles): only on Home with no service page and not kids, needs 2 or more services | Recommender.kt: home | same |
| 12. "Now in cinemas": films flagged cinema by the provider and released this or last year, newest year first; needs 4; not on Series, service pages or kids | Recommender.kt: home | same |
| 13. "Popular right now": the rest of TMDB's trending list (30, those not already in Top 10) when it has 6; otherwise the provider's own Top category order, home language not first, needs 6 | Recommender.kt: home | same |
| 14. "The best of <year>": this year's titles rated 6.5 or more, best first, up to 40 | Recommender.kt: home | same |
| 15. The "Because you watched" rows 2 and 3 (if any) | Recommender.kt: home | same |
| 16. Up to 5 streaming-service rows (not on service pages or kids), ordered by what this profile watches from them: "New and popular on <service>" when TMDB's list for it has 8 matches (30), else "New on <service>" with that service's recent titles (30 from last year on, personal ranking, needs 6) | Recommender.kt: home | same |
| 17. Genre rows (all genres except Sport and Kids), each up to 40, personal ranking: ordered by this profile's taste plus a prior (Action and Comedy .55, Thriller .5, Drama and Crime .45, Family/Sci-Fi/Fantasy... down to Western and Sport .05), nudged late evening to thrillers/horror/crime (+.2) and weekend days 7 to 17 hours to family/kids/animation (+.3) unless there is enough history for that time of week | Recommender.kt: home (appeal) | same |
| 18. Genre mix rows (romcom...): the 4 mixes that fit best, one after every third genre row (after the 2nd, 5th, 8th and 11th genre row) | Recommender.kt: home | same |
| 19. "Watch again": titles seen to the end long ago and liked; needs 4, up to 30; not on kids profiles | Recommender.kt: home | same |
| 20. "Critically acclaimed": rating 7.8 or more, up to 40 | Recommender.kt: home | same |
| 21. Sport row: sport titles, up to 30; not on kids profiles | Recommender.kt: home | same |
| A row with an id already used is dropped; a title the profile thumbed down is left out of every row | Recommender.kt: home (distinctBy, disliked) | same |
| Category rows show everything including what was watched; only the recommendation rows (For you, Because you watched, More like this) leave watched titles out | Recommender.kt: home | same |
| A title is not the first tile of several rows: a title already in view (first 7 tiles) in an earlier row moves behind the first 7 tiles of later rows; it stays in every row it belongs to; Continue watching, My List, the Top 10s and all non-poster rows are never reordered | Recommender.kt: spreadOut, ROW_IN_VIEW | same |
| Personal rows take 3 times the wanted tiles from the catalog, order them by taste score, and keep the wanted number | Recommender.kt: home (add, personal) | same |
| Page with no rows shows "Nothing yet" | ui/Home.kt: HomeScreen | same |
| Search is the full catalog browser: text, type, genres, years and order, within the chosen service; a kids profile only finds titles with the kids genre | Search.kt; Wanted | same |
| Without a TMDB token (no trend lists): no Top 10 rows, no service "New and popular" rows, "Popular right now" falls back to the provider's own Top category | Recommender.kt: home; Trends.kt: enabled | same |

### Rankings and sorting
| Feature | Where | Port |
| --- | --- | --- |
| Sort NEW: home language first, then newest added; RATING: home language first, then rating high to low, then newest; YEAR: newest year, then newest added; AZ: by folded name; TOP: provider's Top rank order (only ranked titles) | Catalog.kt: TitleQuery.select | same |
| Filters: kind, genres all/any/none, services, flags, home-language only, year, min/max year, minimum rating, text | Catalog.kt: TitleQuery | same |
| Default query leaves out Sport and Kids genres unless the query asks for them | Catalog.kt: TitleQuery.genresNone | same |
| Search needs 2 or more letters after folding; it matches the folded name anywhere (also the kids and sport titles); results with the typed text at the start first, then home language first, then rating; up to 60 | Catalog.kt: search, TitleQuery.select | same |
| Search may be narrowed to one streaming service | Catalog.kt: search | same |
| Genre ranks (appeal) and the personal score use the same taste data (see Recommendations) | Recommender.kt | same |
| Titles of the weekly trending list keep TMDB's order; only titles the line carries show (matched by TMDB id in the key) | Recommender.kt: ranked | same |
| A trending title that is not in the catalog (or filtered by kind, kids, service, thumbs down) is skipped; the Top 10 is the first 10 that survive | Recommender.kt: ranked | same |

### Recommendations (signals and weights)
| Feature | Where | Port |
| --- | --- | --- |
| Taste is per profile, from the last 600 progress rows, ratings and My List | Library.kt: taste | same |
| How much a title was liked: a film seen 85% or more = 1.0; a film in progress = 0.2 + 0.6 x seen; stopped under half and idle over 10 days = -0.4 x (1 - seen); a series = 0.3 + 0.3 x episodes seen (max 1.6); one episode tried and left over 14 days = -0.4 | Ranking.kt: engagement | same |
| Liking fades with idle time (e-fold 150 days, floor 0.2) and dislike fades slower (365 days) | Ranking.kt: engagement | same |
| A thumbs up adds 1.6 to the title's weight; a thumbs down sets it to -1.5; My List adds 0.5 when nothing else is known | Library.kt: taste | same |
| Genre affinity (-1 to 1): part of what was liked in this genre compared to what the catalog explains (lift), blended 60 percent lift and 40 percent share, scaled by confidence (history / history + 3) | Ranking.kt: genreAffinity | same |
| Each title splits its weight across its genres by 1 over square root of the number of genres | Library.kt: taste | same |
| Service affinity is the share of liked titles per service, scaled so the best is 1 | Library.kt: taste | same |
| Film-versus-series lean: (films - series) / total, damped by total / (total + 4) | Library.kt: taste | same |
| Era: mean and spread of liked titles' years (needs 4 titles; spread kept between 4 and 25); a title scores up to 1 near the mean and down to -1 far from it | Library.kt: taste; Recommender: eraScore | same |
| Four parts of the week: weekdays daytime (5:00 to 17:00), evening (17:00 to 22:00), late night (22:00 to 5:00), weekend daytime; a part gets its own genre taste after 4 titles watched in it; genre score then uses 70 percent overall and 30 percent that part | Ranking.kt: daypart; Library.kt: taste | same |
| Seeds for "Because you watched": liked titles with weight above 0.45 and a genre, best first, with 0.5 extra for ones watched in the last 21 days; shows the best one always and two more that change by day of year among the next five | Library.kt: taste; Recommender.kt: home | same |
| "Watch again" candidates: finished long ago (film done; series 4+ episodes done), liked, not thumbed down, idle at least 120 days (60 if thumbed up) | Library.kt: taste | same |
| Titles started and left, or thumbed down, count against what they point to | Library.kt: taste (dropped); Recommender.kt: near | same |
| What the favourites point to: TMDB's "people also liked" lists of up to 14 seeds (40 titles each, earlier ones count more: 1 down to 0.4) and the 10 worst dropped titles at 0.7 weight; combined and scaled to -1..1 with a soft ceiling of 2.5; missing lists are fetched afterwards (6 at a time, waiting for idle) for next time | Recommender.kt: near; Ranking.kt: neighbours | same |
| The personal score of a title: genre x 1.3 + neighbour x 1.8 + service x 0.35 + film/series lean x 0.3 + era x 0.25 + quality x 0.8 + freshness x 0.6 + trending (0.8 minus position / 250) + provider Top 0.4 + cinema 0.25 + home-language 0.3 + a daily jitter up to 0.2 | Recommender.kt: score | same |
| Quality score: (rating - 6.3) / 2.2 clamped to -1..1; no rating = -0.15 | Ranking.kt: quality | same |
| Freshness: exp(-age days / 120) for a title; a series counts only when it started this or last year | Recommender.kt: fresh | same |
| "Recommended for you" candidates: neighbour titles (240), the best and newest of the 4 favourite genres (70 each, plain and rating 6.5+), the trending list (120), and the newest 80; scored, filtered (not watched, not disliked, kids rule), best 90 are spread out | Recommender.kt: recommended | same |
| Spreading: the best first, then each next pick penalised by 0.7 x how alike it is (shared genres 80 percent, same kind 20 percent) to the last 4 picked, among the best 24 candidates, 36 picks | Ranking.kt: spread | same |
| "More like this": TMDB's recommendations (2 pages) matched to the catalog, without hidden titles; if fewer than 12 match, topped up with own genre picks (shared genres x 2 minus extra genres x 0.5, era closeness up to 2, same service 0.5, same kind 1, rating / 10, home language 0.5; rated 5.5+ pool of 240 plus 120 others); total up to 30 | Recommender.kt: similar, ownSimilar | same |
| TMDB recommendation lists are fetched the first time a title's page opens and kept | Trends.kt: recommendations | storage |

### Trends (source, matching against the provider's list)
| Feature | Where | Port |
| --- | --- | --- |
| Trending lists refresh at most every 12 hours (or when forced from Settings); without a TMDB token nothing is fetched | Trends.kt: refresh | same |
| "This week" list: 8 pages of TMDB `trending/all/week` in the home language, films and series together, in rank order | Trends.kt: refresh | same |
| Per service (13 mapped to TMDB provider ids: Netflix 8, Prime 119, Disney+ 337, Videoland 72, HBO Max 1899, Apple TV+ 350, SkyShowtime 1773, Viaplay 76, NPO 360, NLZIET 472, Pathe 71, Canal+ 381, Crunchyroll 283): TV and films released in the last 18 months, available on that service in the viewer's region, sorted by popularity, interleaved series/film | Trends.kt: refresh, providers | same |
| Each TMDB item turns into a catalog key "m:t<id>" or "s:t<id>"; only titles with that key in the catalog show | Trends.kt: key | same |
| Requests to TMDB are spaced 120 ms apart | Trends.kt: refresh | same |
| Service logos are fetched from TMDB's watch-provider lists for the viewer's region, then NL, BE, GB, DE, US, tried in that order; the closest name wins (exact, starts with, mentioned), "channel", "with ads", "roku" and "kids" variants are skipped; kept for next start; without logos the service name on its brand colour shows | Trends.kt: refreshLogos | same |
| TMDB names differ for Prime ("Amazon Prime Video"), Apple ("Apple TV") and BBC ("BBC iPlayer") | Trends.kt: tmdbNames | same |

### TMDB use (what is asked, caching, no token)
| Feature | Where | Port |
| --- | --- | --- |
| Without a TMDB token the app still works: provider posters and plots, no trends, no logos, no key art, no cast, no recommendations, no TMDB trailer | Trends.kt: enabled | same |
| One look-up per title returns poster (w342), textless backdrop (w1280), second textless backdrop (w780), genres, plot in the viewer's language, running time, title logo, key-art backdrop (w780); up to 6 titles at once, 150 ms apart | Trends.kt: lookUp, fetch | same |
| Titles to look up first: those without any poster, then those in the provider's Top list, then newest, then home language; up to 300 per round | Daos.kt: withoutTmdb | same |
| Only titles with a TMDB number in the key are looked up | Daos.kt; Trends.kt: tmdbKey | same |
| A title looked up is asked again after 30 days or when the language changed or when its running time / key art is missing | Trends.kt: lookUpOne | storage |
| 404 means "TMDB has nothing" and is stored as such; any other failure is not stored and stops the round | Trends.kt: fetch, lookUp | same |
| TMDB data is dropped when the TMDB title does not match the provider's name (see title rules); the English name is also tried | Trends.kt: fetch | same |
| TMDB's English description is used only when there is none in the viewer's language and none from the provider | Trends.kt: fetch | same |
| TMDB's own backdrop counts only when it has no text; with none, the provider's picture is used | Trends.kt: fetch | same |
| Title logo: only wide (aspect 1.6 or more) PNGs; the viewer's language first, then English (only when the title has the same name in both: "Vaiana" vs "Moana"), then language-less; a logo 120 px high or more wins within a language (w500) | Trends.kt: titleLogo, sameName | same |
| Key art: backdrop with text, 16:9 (aspect 1.7 to 1.8), at least 1280 wide, viewer's language then English | Trends.kt: keyArt | same |
| Posters from TMDB list answers are stored for free while lists are fetched | Trends.kt: key, savePosters | storage |
| Cast: up to 14 people with photo (w185) and character, from credits (series: aggregate credits), kept in memory per app run; empty for unknown titles | Trends.kt: cast | same |
| A person's titles: everything TMDB lists them in, most popular first, matched to the catalog | Trends.kt: personTitles | same |
| Trailer: the provider's YouTube link/id first, else TMDB's video list (Trailer before Teaser, official first) in the viewer's language, then English; YouTube only | Trends.kt: trailer | player: YouTube embed; a TV browser may not play it |
| A missing episode name, picture or description is filled from TMDB season data (one request per season, up to 40 seasons; English when the home language has none): a placeholder name is replaced, the provider's own text is kept | Trends.kt: completeEpisodes | same |
| A film shown on live TV is found by title (and year) via TMDB search and its poster, backdrop, rating and plot are used when the title matches | Trends.kt: filmOnTv | same |
| TMDB image sizes: posters w342, backdrops w1280 and w780, logos w500, cast w185, episode stills w300 | Trends.kt | same |

### What is cached for a fast start
| Feature | Where | Port |
| --- | --- | --- |
| The whole catalog (titles, episodes, channels, groups, programmes) is stored locally, so the app opens on it without the network | data/db/AppDatabase.kt | storage: large (tens of thousands of titles); IndexedDB, needs a quota check |
| The home rows are saved per subscription, profile, page (all/films/series), service and kids/main; on the next start the saved rows show at once and are replaced when the fresh ones are built; an unreadable file is ignored | HomeCache.kt; ui/Home.kt | storage |
| Rows built in this session are kept in memory so switching tabs shows them at once; the logo/splash animation shows only for the very first load of a session | ui/Home.kt: HomeScreen | same |
| The rows rebuild whenever the catalog changes or the library changes (watch progress, My List, thumbs) | ui/Home.kt | same |
| Saved row tiles hold what a tile shows: key, kind, title, year, poster, backdrop, rating, genres, services, flags, language, added time, plot, progress, label, wide picture and logo | HomeCache.kt | storage |
| After a rebuild focus stays on the tile the remote was on when it is still in the new rows; otherwise (or when the old rows were only the saved copy) on the first tile | ui/Home.kt: HomeScreen | same |
| The services list and genre shares are counted once and reused until the catalog changes | Catalog.kt: invalidate | same |
| Prefetch results (completed cards) are kept in memory; the in-memory map resets after 3000 entries | Prefetch.kt | same |
| The user data (profiles, history, My List, thumbs, favourites) is kept in a separate database that survives logout, a changed provider and updates | data/db/UserDatabase.kt | storage |

### Look and feel constants
Numbers that define this area's rules and timing (no drawing sizes live in this area; see the Home/row inventories for those).

- CATALOG_FORMAT = 3 (Sync.kt:49): change it when names are read differently, so every TV redoes its catalog after updating
- sync progress steps = 0.02 connect, 0.06 categories, 0.12 movies, 0.5 save movies, 0.55 series, 0.82 save series, 0.86 channels, 0.97 finish (Sync.kt:194-238)
- incomplete-list guard = lists of 500+ titles, refuse when missing-poster share rises by more than 25 points over the stored one (Sync.kt:183-186)
- write chunk = 400 titles per transaction, 500 per delete/lookup chunk (Sync.kt:403, 243)
- MAX_COPIES = 4 copy entries per title; 12 other listings collected per title (Sync.kt:334, 341)
- listing score = language x 100 + 50 not labelled + 10 dubbed + 4 quality (Sync.kt:81)
- SHARPER = Dolby Vision, 4K (Sync.kt:117)
- rating placeholder: kept only 0.1 to 9.4 (Sync.kt:318)
- plot cut = 700 chars in sync, 1200 from detail, 500 per episode, 360 in rows (Sync.kt:324; Catalog.kt:280; Daos.kt ROW_COLUMNS)
- Top rank for English = rank + 1000 (Sync.kt:309)
- SyncWorker period = 8 hours; back-off = 15 minutes linear; gives up after 3 failed attempts (Sync.kt:538-541, 533)
- START_GRACE_MS = 60 000 (Watching.kt:37): wait after the app opens before updating
- CATALOG_DUE_MS = 6 hours (Watching.kt:52); CATALOG_OVERDUE_MS = 3 days (Watching.kt:53)
- programme pruning: ended more than 6 hours ago, older than 8 days (Sync.kt:246)
- channel catch-up days limited to 0 to 30 (Sync.kt:482)
- new badge = added under 10 days ago and year within the last 2 years (Catalog.kt:48)
- new episodes = added within 14 days and over 2 days after the first episode (NewEpisodes.kt:10-14)
- WhatsNew window = series with an episode added in the last 15 days (Catalog.kt:367)
- series detail freshness = 6 hours (Catalog.kt:259)
- film detail queue: batch 10, pause 1500 ms, stop after 3 failures; 150 per background run, 200 per app start (Catalog.kt:384-400; Sync.kt:529; App.kt:210)
- service shown only with 12+ titles (Catalog.kt:194)
- CONTINUE_MAX_AGE_MS = 90 days (Library.kt:416); Continue watching cap = 30 tiles from the last 300 rows (Library.kt:190)
- finished = 93% played, or under 2 minutes left on files over 10 minutes (Library.kt:127)
- minimum before a progress row exists = 60 000 ms (Library.kt:126)
- season countdown needs 3+ episodes in the season (Library.kt:150)
- ROW_IN_VIEW = 7 tiles (Recommender.kt:25)
- row minimum = 5 tiles (4 for cinema, 6 for Popular fallback / service fallback / because / popular, 8 for TMDB service rows, 4 for Watch again) (Recommender.kt:124 and callers)
- row sizes = 40 for new, genre, mix, seasonal, year, acclaimed rows; 30 for Top fallback, Sport, service rows and Because rows; 36 for Recommended; 10 per Top 10; 30 popular; "See all" = 60 (Recommender.kt)
- seasonal windows: Sinterklaas 8 Nov to 5 Dec, Christmas 15 Nov to 31 Dec, New Year's Eve 27 to 31 Dec, New Year 1 to 7 Jan, Valentine 7 to 15 Feb, Remembrance 27 Apr to 5 May, Summer 1 Jul to 31 Aug, Halloween 15 Oct to 1 Nov (Recommender.kt:92-99)
- genre prior = Action .55, Comedy .55, Thriller .5, Drama .45, Crime .45, Family .4, Sci-Fi .4, Documentary .35, Adventure .35, Romance .3, Fantasy .3, Kids .3, Horror .25, Reality .25, Animation .2, Mystery .2, History .15, War .15, Music .1, Anime .1, Western .05, Sport .05 (Recommender.kt:102-108)
- appeal = prior + taste genre score x 1.2; late night (21:00 to 03:00) +0.2 to thriller/horror/crime; weekend 07:00 to 17:00 +0.3 to family/kids/animation (Recommender.kt:225-234)
- score weights = genre 1.3, neighbours 1.8, service 0.35, lean 0.3, era 0.25, quality 0.8, freshness 0.6, trending 0.8 minus rank/250, Top flag 0.4, cinema flag 0.25, home language 0.3, jitter up to 0.2 (Recommender.kt:265-277)
- freshness half-life = exp(-days/120) (Recommender.kt:286)
- engagement: film done at 85%, stop-and-leave after 10 idle days, series after 14, fade time 150 days (like) / 365 days (dislike), floor 0.2 (Ranking.kt:25-40)
- taste weights: thumbs up +1.6, thumbs down -1.5, My List 0.5, seed threshold 0.45, recent bonus 0.5 within 21 days, watch-again idle 120 days (60 when liked) (Library.kt:315-368)
- genre affinity = 0.6 lift + 0.4 share, confidence total/(total+3), lift divisor 1.5 (Ranking.kt:67-79)
- neighbour list weight = 1 - 0.6 x position/length; soft ceiling 2.5; seeds 14 x 40 titles; dropped 10 x 25 at 0.7 (Ranking.kt:90-95; Recommender.kt:75-79)
- spread: strength 0.7, window 24, memory 4, take 36 (Ranking.kt:112; Recommender.kt:326)
- quality = (rating - 6.3) / 2.2 clamped, unknown -0.15 (Ranking.kt:143)
- era: needs 4 titles, spread clamped 4 to 25 (Library.kt:345-348)
- day parts = late 22:00 to 05:00, evening 17:00 to 22:00, weekend day, weekday day; own taste after 4 titles; mix 70/30 (Ranking.kt:134; Library.kt:363)
- trends refresh = 12 hours; 8 trending pages; service lists look back 18 months; spacing 120 ms; look-up spacing 150 ms, 6 parallel, up to 300 per round; TMDB fresh for 30 days (Trends.kt:103, 111, 119, 196, 211)
- Prefetch rest = 350 ms; keeps cards in memory until 3000 entries (Prefetch.kt:90, 82)
- TMDB logo min height 120 px, aspect 1.6+; key art aspect 1.7 to 1.8, width 1280+ (Trends.kt:230-248)
- home tab fade-in = 180 ms (MainActivity.kt:139)
- cast shown = 14 people (Trends.kt:358)
- home cache file per page: "s<subscription>-p<profile>-<all|kind>-<service|any>-<kids|main>" (ui/Home.kt:147)

### Outside services
| Service | Base URL | What for | How often | Needs a key |
| --- | --- | --- | --- | --- |
| The user's IPTV provider (Xtream Codes) | `http://<host>/player_api.php` (user and password as query parameters) | account, categories, films, series, channels, per-title details, per-series episodes, per-channel guide (`get_simple_data_table`) | account + all lists every sync (6 hours when due, forced from Settings); detail on demand | login (host, username, password) |
| The provider's XMLTV guide | `http://<host>/xmltv.php` | whole programme guide as one file | in the background after sync, waits while something plays | login |
| The provider's streams | `http://<host>/live/...`, `/movie/...`, `/series/...`, `/timeshift/...` | play channels, films, episodes, catch-up | on playback | login |
| TMDB API | `https://api.themoviedb.org/3/` | trending, per-service discovery, details with images, recommendations, credits, videos, season data, person credits, watch-provider logos, search for a film on TV | trends every 12 hours; per-title look-up once and again after 30 days; recommendations when a page opens | yes: a bearer token the maintainer puts in local properties at build time; the app runs without it |
| TMDB images | `https://image.tmdb.org/t/p/<size>/...` (w185, w300, w342, w500, w780, w1280) | posters, backdrops, logos, key art, cast photos, episode stills, service logos | as tiles show | no |
| YouTube | `https://www.youtube.com/embed/<id>` (page loaded with base `https://boschtv.github.io/`), thumbnails `https://i.ytimg.com` | trailers | when a trailer is opened | no |
| epgshare01 free guide | `https://epgshare01.online/epgshare01/epg_ripper_<code>.xml.gz` (NL1, BE2, UK1, DE1, FR1, ES1, IT1, PT1, PL1, TR1) | extra guide days, programme kinds, pictures and match teams | refetched when the kept copy is over 6 hours old and the server has a newer one | no |
| ESPN | `https://site.api.espn.com/apis/site/v2/sports`, `.../apis/v2/sports` | sport scores and match info (other inventory) | during sport features | no |
| TheIntroDB / IntroDB | `https://api.theintrodb.org/v4/media`, `https://api.introdb.app/segments` | intro and recap skip times (other inventory) | when a title plays | no (IntroDB looks up the IMDb id through TMDB `external_ids`) |
| TVmaze | `https://api.tvmaze.com/lookup/shows?imdb=<id>`, `.../shows/<id>/episodes` | the day or moment an episode comes out, to correct TMDB's | with the air dates of a series, a second between questions | no (the IMDb id comes from TMDB `external_ids`) |
| OpenSubtitles | `https://api.opensubtitles.com/api/v1` (or the host returned at sign-in) | subtitle search and download (other inventory) | when a film lacks your language or the viewer searches | yes: the viewer's own account for higher limits |
| App updates | the project's release host (see the updater inventory) | new app version | background job | no |

## Film series and the episode calendar

- `data/SeriesList.kt` with the list in `app/src/main/assets/filmseries.txt`: which films belong together. A series with at least two films in the catalog gets a tile. TMDB's own list is added to ours (`SeriesList.whole`), so new films arrive by themselves and a series TMDB splits in two (The Hunger Games and its prequels) stays one. The row is high on the page: the series you are busy with, then by taste, those seen whole last. A series' own row needs a part watched in the last month. Name, poster and backdrop come from TMDB's collection, asked once a month.
- `ui/FilmSeries.kt`: the page of a series, made of Home's own parts (`FocusedHero`, one `CardRow`, the page colour). The row starts at the film you are at (`SeriesList.at`: the one being watched, else the first not seen, all seen: the first) and keeps its two ends. Seen films say "watched" in the line under the title. The name is TMDB's without "Collection" (`SeriesList.shortName`). Back from a film lands on that film.
- `data/EpisodeDates.kt`: the series you watched in the last half year and those in My List. TMDB's air dates, from a week back to six weeks ahead, corrected with TVmaze (`EpisodeDates.better`): a channel's moment becomes the day here, and a series of Apple TV takes TVmaze's day when that is one later. TVmaze silent or unknown there: TMDB's day, or what TVmaze said last time. An episode the catalog has is "Ready to watch". One you cannot watch yet has a darker picture with a word on it: "Tomorrow", "In 3 days", or "Not here yet" when it is out and the provider does not have it. OK on that one opens a small panel (`ui/EpisodePanel.kt`) with the day and a button to the series; Back gives the remote back to the tile. The same in the row on Home and on the calendar page. Not for kids profiles.
