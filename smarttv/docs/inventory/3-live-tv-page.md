## Live TV page (channels, guide, sport)

Source: Android app 2.31.0, `app/src/main/java/nl/boschtv/tv/`. File names below are relative to that folder. Strings quoted are the English ones from `res/values/strings.xml`.

### Page layout and hero (LiveHome.kt)
| Feature | Where | Port |
| --- | --- | --- |
| The page has two parts: a big picture at the top right (66% of the width, 66.5% of the height, pinned top-right) with the text of the focused tile at the top left (left half of the screen), and rows of tiles below | LiveHome.kt: LiveTvScreen, LiveHero, PICTURE_W/PICTURE_H | same |
| The picture fades into the page: dark gradient from the left edge (opaque Bg, 35% at about 62% of the screen width, transparent at the right) and dark at the top and bottom of the picture, clear in the middle | LiveHero: drawWithCache | same |
| The live picture is the channel the page is playing, fitted (never cropped) in its area and centred, aspect from the video's real size (16:9 until known) | LiveHero, LiveSurface | player: in-page video element with object-fit contain |
| Until video plays, a still picture lies over the video area: the focused tile's programme picture (channel tile: what is on now; programme tile: film backdrop, else guide picture); no picture gives a plain Surface-coloured box; the still crossfades 350 ms when the picture changes | LiveHero: Crossfade(image, tween 350) | same |
| The still fades away (400 ms) once the focused item is the channel that is playing, the page is not in replay and the player is not buffering; while buffering or when the focus is on another channel the still returns | LiveHero: animateFloatAsState(tween 400) | player: needs buffering/first-frame events |
| Focus on a shortcut tile or nothing: the hero shows the channel that is playing (its name and what is on now) | LiveHero: item null / ShortcutTile | same |
| With no focus yet the hero shows the first tile of the first row | LiveTvScreen: LiveHero(fallback = first item) | same |
| Hero text for a channel/programme: eyebrow in capitals "CHANNEL NAME · Today 20:30 – 21:30" (blue-soft, small), a red LIVE badge in front when it is on now, then the title (displayMedium 34 sp, weight 800, max 2 lines, ends in …) | LiveHero | same |
| Under the title a meta line: episode, subtitle, first two categories joined by ", ", year, and "★ 7.4" rating (films with a TMDB match only) | LiveHero: MetaLine | same |
| A programme that is on now shows a 260 x 4 dp progress bar (accent on line colour) in the hero | LiveHero | same |
| The description (15 sp, soft) ends the text: up to 3 lines, 2 lines when the page is scrolled down; for films without a guide description the TMDB plot is used; it takes only the room left above the rows and ends in … | LiveHero | same |
| The hero text column is limited to the height above the rows (screen height x (1 - rows share) minus its top offset minus 14 dp), so text never runs under the first row | LiveHero: heightIn(max = room - top - 14dp) | same |
| Scrolling down to the second row or later makes the page "compact": hero text top moves from 84 dp to 26 dp, the rows area grows from 48.5% to 58.5% of the screen height, the picture's bottom fade starts earlier (0.665 to 0.52); all animate over 250 ms | LiveTvScreen: share/top/fadeEnd animate tween(250) | same |
| A match focused (match tile, or a channel/programme that shows a match) turns the hero into a match hero: red LIVE badge + minute + league + channel in capitals; two crests (56 dp) around the score (28 sp); "Home – Away" name line; the scorers line "⚽ 12' Name   45' Name" once there are goals | LiveHero: MatchHero | same |
| Match hero for a match that has not started shows the kick-off time instead of a score; one that is over shows "Full time"; "N channels" is added when it is on several channels | MatchHero, scoreLine | same |
| A match whose channel is not certain says "Channel not sure" in the eyebrow and shows the explanation "Your TV guide only names the league, not this match. It may be on one of these channels, or only on a channel without a guide." | MatchHero: m.unsure | same |
| The match hero ends with up to 4 channels this match is on, joined by "  ·  ", each with the commentary language in brackets, e.g. "NPO 1 (Nederlands)" | MatchHero | same |
| A match that is not football (F1) shows its title (2 lines) and the top 3 of the race as a podium with their photos instead of crests | MatchHero | same |
| A repeat of a match (a channel airing it again) shows a hero with a REPEAT tag, "LEAGUE · CHANNEL · day time – time", the two crests with "–" between (no score, so it is not given away), club names and "Played <day time>"; with a progress bar if airing now | LiveHero: RepeatHero | same |
| The Live TV page has no background of its own; the app background shows | LiveTvScreen | same |
| No channels in the catalog: the rows area shows "No channels found. Update the catalog in Settings." | LiveTvScreen: no_channels | same |
| While rows are first being built the rows area shows two rows of quiet grey tiles (after 200 ms), then the channel rows, then the rest; the rows of the last visit are shown at once when coming back, for the same profile. They are made in the background before the page is opened the first time | WaitingRows, LiveRowsCache, WarmPages | same |

### Rows: what they contain and their order (LiveHome.kt)
| Feature | Where | Port |
| --- | --- | --- |
| Rows are sorted by a fixed rank: Continue watching, Sport on now, On TV now, Favorites, TV channels category, Watch later, Your shows: next on, Missed? Watch it back, Popular channels, Tonight at 20:30, Films on now, Shows tonight, Series on TV, Films tonight, Talk shows & entertainment, Reality, Documentaries, News on now, the film-genre rows, For kids, Music, Sport tomorrow; the other channel categories come after | LiveHome.kt: ROW_ORDER, rowRank | same |
| Two rows are added by the screen on top of that rank: "Everything on TV" (three shortcut tiles) comes right under Continue watching (or first when there is none), then "Sport today" (match tiles of today, max 20, only matches not over or with a catch-up/repeat; left out when empty); all rows after that follow the rank | LiveTvScreen: list = ... add(...) | same |
| "Continue watching": only the channel history: channels watched in full screen for over a minute, last one first (15 max, one per channel); not the channel the big picture plays, so a fresh profile has no such row | buildRows: recent | same |
| "On TV now": what is on now on the ordinary channels (of everything, or of series) as programme tiles, in channel number order, adult genre left out; only shown with at least 3; max 40 | buildRows: now/tv | same |
| "Watch later": programmes saved for later, by start time, with "Watch back" when already over | buildRows: later | same |
| "Your shows: next on": the next airing (within 4 days) of each followed show and each show watched for a while lately (up to 60 titles), once per title, daily news/talk shows left out unless followed | buildRows: shows | same |
| "Missed? Watch it back": airings of those titles that ended already (in the catch-up window), max 30, with a "Watch back" tag | buildRows: missed | same |
| "Films on now": films airing now on channels you have, one per title, ordinary channels before film channels, best rated (TMDB) first, kids' films left out, posters, max 30 | buildRows: films/now | same |
| "Films tonight": films starting before 03:00 tomorrow, in time order, ordinary channels first, needs at least 2, max 30, posters | buildRows: films/tonight | same |
| Film genre rows (Comedy films, Action films, Drama, Thrillers & crime, Romance, Horror, Fantasy & sci-fi, Family films): films from 10 minutes ago to the end of tomorrow, one per title, now/tonight before later, then ordinary channels before film channels, then by time; needs 3 or more; max 30; posters | buildRows: films/<mask> | same |
| Only films on channels you have are listed (the guide also holds other countries' channels), each airing once; a film that started more than 10 minutes ago only counts if more than 30 minutes remain | buildRows: films filter | same |
| "Tonight at 20:30": what every ordinary channel airs at 20:30, in channel order, one per channel, shown until 21:00, needs 3, max 40 | buildRows: tonight/tv | same |
| "Shows tonight": the evening's programmes on ordinary channels until 03:00 (not films, news, kids, sport), in time order then channel number, one per title, needs 3, max 40 | buildRows: tonight/shows | same |
| "Sport on now", "News on now": what is on now by kind (films excluded), needs 3, max 30. Sport leaves out what Sport today already shows, and your sports come first | buildRows: nowRow | same |
| A programme or channel only shows a match that is really in it: names are read per sport, and a darts, tennis or motorsport programme never gets a football match | LiveSport | same |
| "Series on TV", "Talk shows & entertainment", "Documentaries", "Reality", "Music": from now to the end of tomorrow in time order, one per title, needs 3, max 30, each with its own genre filter | buildRows: ahead(...) | same |
| "For kids": kids' programmes (not films) until 03:00 tonight only | buildRows: tv/kids | same |
| "Sport tomorrow": sport programmes starting after 06:00 tomorrow until the end of tomorrow, needs 3 | buildRows: tomorrow/sport | same |
| "Favorites": every favourite channel as a channel tile | buildRows: favorites | same |
| "Popular channels": channels showing today's biggest live matches (first 3 on-air matches), then the country's most watched channels with something on (ranked by yearly viewing share), and for a country without a ranking its first 12 channels; max 16 | buildRows: popular, ChannelReach | same |
| One row per chosen country ("Channels: Iran"), in the order of the viewer's list, its ordinary channels first (no row for a "Sport only" country); then one per topic across the countries (Sport, Films, Series, Kids, Documentaries, News, Music, Events); max 60 tiles, only non-empty ones | buildRows: g/<id> | same |
| The Events category shows only the channels that have something on now | buildRows | same |
| Adult-rated programmes are left out of every programme row | buildRows: GuideGenre.ADULT | same |
| Rows follow the clock: after the first show on screen has ended the rows are built again, at most every 5 minutes (earliest end + 5 s, but not under 5 min) | LiveTvScreen: tick | same |
| Rows are also built again when the catalog changes, saved/watch-later/reminder data changes, favourites change, or film posters arrive | LiveTvScreen: LaunchedEffect(catalogVersion, savedVersion, favorites, artVersion, tick) | same |
| Today's sport is fetched at the page's start and then every 60 s (10 s timeout), repeats of matches (20 s timeout) the same way | LiveTvScreen | same |

### Tiles (LiveHome.kt)
| Feature | Where | Port |
| --- | --- | --- |
| Rows hold 236 x 133 dp wide tiles 16 dp apart, row left padding 48 dp; the title (titleMedium 15 sp, weight 600, 1 line, 10 dp under the tile) and a muted subtitle (bodyMedium 13 sp, 1 line) sit under the tile | LiveRow, LiveTile, WIDE_W/WIDE_H | same |
| Film rows hold 118 x 177 dp posters; when on it says NOW (red) or the day and time (dark) at the top left; the channel name and "★ rating" under it | FilmPoster | same |
| A film without a TMDB poster shows the guide picture with a dark bottom gradient and the title on it (3 lines) | FilmPoster | same |
| A film that is on now has a progress bar over the bottom of its poster | FilmPoster: Progress | same |
| A tile does not grow when focused: it gets a light ring (2.5 dp, Text colour, 2 dp outside) and the tile surface turns lighter | LiveTile: scale = 1f, focusRing | same |
| Channel tile: shows what is on now as the guide pictures it (640 px wide), a dark gradient, and the channel logo (48 x 26 dp) in a dark pill at the top left; without a guide picture the channel logo (160 x 84 dp) or the name stands in, centred | LiveTile: ChannelTile | same |
| Channel tile: under it the channel name (bold) and the title of what is on now (muted); a progress bar for what is on now | LiveTile | same |
| Channel tile: a red LIVE badge top right when it is the channel playing in the big picture, else a small star when it is a favourite | LiveTile | same |
| Programme tile: guide picture, else the channel logo (110 x 60 dp, 80% alpha) centred; top left a LIVE badge, "Watch back" (when it is already over), or the start time (e.g. "Today 21:00"); top right the channel logo (44 x 26) when there is a picture; progress bar when on now | LiveTile: ProgrammeTile | same |
| Programme tile text: title; under it channel name and episode or subtitle | LiveTile | same |
| Match tile: gradient background with the crests (48 dp) around the score (22 sp), top left LIVE + minute while live, else the league tag; a bell top right when alerts are on for it; for F1 a red "F1" | LiveTile: MatchTile | same |
| Match tile text: match title; under it the best channel and "N channels" when there are several, "Channel1 / Channel2 / Channel3?" when unsure, or "Channel · Watch again" for a finished match | LiveTile | same |
| A channel or programme tile that shows a match gets a band at its bottom (crests + score, minute in red while live, "Full time" when over) and the match title and "channel · league" as its text | MatchBand, LiveTile | same |
| A channel or programme tile showing a repeat of a match is titled with the match and "Channel · Repeat" | LiveTile: tileRepeat | same |
| Shortcut tiles in "Everything on TV": TV guide ("Every channel, hour by hour"), All channels ("By category, with favourites"), Search live TV (the explanation sentence); blue-purple gradient, 44 dp icon and name | LiveTile: ShortcutTile | same |
| A match is matched to a channel's airing when the match is on that channel from up to 30 minutes before its programme ends (build-up counts) | matchOn | same |
| Tile pictures are loaded sharp from the guide (640 px for tiles, 480 px for posters, 1280 px for the big picture) | GuideImage usage | same |

### Page focus and keys (LiveHome.kt)
| Feature | Where | Port |
| --- | --- | --- |
| Focus starts on the first tile of the first row when the rows first appear (60 ms after) and the page is active | LiveTvScreen | same |
| Rows scroll vertically so the focused row sits at a fixed spot (just under its title); a step takes 180 ms (120 ms while a direction key is held); in a row the tile stays at a fixed spot as the row slides | WithPivot, PivotSpec | same |
| Rows glide in steady steps when a key is held: one step per 150 ms | HOLD_STEP_MS | same |
| Up from the first row leaves the page to the menu bar; the page remembers it was left with a key | LiveTvScreen: leftRows | same |
| Back while scrolled below the first row scrolls to the top and puts focus on the first tile; Back at the top leaves the page (as on the other tabs) | LiveTvScreen: BackHandler | same |
| Sport the guide has no picture for: the crests in the clubs' colours with the score, or the first three drivers and the circuit; else the official art of a fight night; else the sport's own design. The guide's own picture always comes first | LiveTile, SportArt, KindArt | same |
| OK on a channel tile opens the channel full screen (player) | open: ChannelTile | same |
| OK on a programme tile: a film opens its programme page; a programme on now plays its channel; a programme that is over and has catch-up plays from its start; any other opens its programme page | open: ProgrammeTile | same |
| OK on a match tile: a finished match plays from its start from catch-up; a match not yet on opens its programme page (to be reminded; marked as sport so it offers alerts); a match on several channels (or not sure) opens the channel choice; else plays its channel | open: MatchTile | same |
| OK on Search live TV opens the live search over the page; OK on TV guide / All channels opens the full-screen guide / channel list in the player | open: ShortcutTile | same |
| Holding OK on any tile except a shortcut opens the tile menu (see below) | onLongClick | same |
| After a page, menu, choice or the live search closes, focus returns to the exact tile it was opened from (poster rows too), not the first tile of the first row; while that tile is waited for, the rows' focus restorer falls back to it (or the same place in its row if that tile is gone, e.g. removed from favourites) | restoreTo / restore; covering = overlay or searching | same |
| Coming back from the full screen player puts the focus on the tile the remote was on (also when the main screen was closed behind the player) | leftAt / LaunchedEffect(list, backAt) | same |
| If the rows are made again while you look and the focused tile vanishes, focus goes back to the same place in its row, not another row | LiveTvScreen: spot logic | same |
| Typing channel numbers on the remote (up to 4 digits) shows them large at the top right (44 sp on a dark rounded box); 1.4 s after the last digit the channel with that number plays full screen | LiveTvScreen: digits | same |
| The Guide key on the remote plays the current channel full screen | KEYCODE_GUIDE | platform: Guide key may not exist; map to a colour key |
| Number keys and the Guide key do nothing while a page, menu or choice is open | onPreviewKeyEvent: overlay | same |

### Live preview in the page (LiveHome.kt)
| Feature | Where | Port |
| --- | --- | --- |
| The channel last watched starts playing in the big picture when the page shows (silent) | LiveTvScreen: session.start(null) | player: autoplay muted |
| Resting the remote for 2.5 s on a channel tile, a match tile that is on air (its best channel), or a programme tile that is on now tunes the big picture to that channel; moving on before 2.5 s cancels it | LiveTvScreen: snapshotFlow ... delay(2500) | player: fast channel switch |
| Shortcut tiles, programmes not on now and matches not on air do not change the picture | LiveTvScreen | same |
| The preview is always silent (volume 0); sound belongs to full screen | LiveTvScreen: session.player.volume = 0f | player: muted playback |
| If Settings previews is off for the page, no video plays: only still pictures | previews.first | same |
| The preview plays only while the page is on screen (started when the app is visible, detached when it stops); going to the full-screen player hands the same playing channel over; Back returns with the same channel still playing | lifecycle observer, session.attach/detach | player: one player shared |
| The big picture shows only once the channel has played (LiveState.started, false from every tune, retry or replay until it plays): until then the picture of the programme stays, so the last frame of the channel before never shows over one that keeps failing | LiveHero: playing && showVideo && !buffering && started | same |
| Tuning from the page switches at once (no fade) and also leaves a catch-up replay or "behind live" state back to live | session.tune(immediate = true) | player |
| The preview picture is on its own video layer under the page; nothing full-screen is drawn over it (a TV's graphics chip has little to spare) | LiveSurface | player: video underneath, UI overlays with transparent areas |

### Tile menu (hold OK) (LiveHome.kt)
| Feature | Where | Port |
| --- | --- | --- |
| Holding OK on a tile opens a side panel titled with the channel name, programme title or match title, with a subtitle line (programme and times / "League · channel · kick-off" / "channel · times") and a live-TV icon | LiveTileMenu | same |
| First line "Watch" for a channel, a programme that is on now, or a live match (a match on several channels opens the channel choice first) | LiveTileMenu | same |
| "Watch from the start" for a finished match with a repeat, and for any programme on or past on a channel with catch-up | LiveTileMenu | same |
| "Alerts for this match" ("On" when on; OK switches them on and opens the alerts panel) for a match not over, or an upcoming sport programme named by two sides ("A - B", "A vs B") or a race / Grand Prix | LiveTileMenu: alert | same |
| "Remind me" (switch) for a programme that has not started | LiveTileMenu | same |
| "Watch later" (switch) for programme and match tiles except news | LiveTileMenu | same |
| "Follow this show" (switch) for programmes that are not matches | LiveTileMenu | same |
| "About this show" opens the programme page (menu closes; Back from the page returns to the tile, not the menu) | LiveTileMenu | same |
| "Favorite channel" (switch) adds or removes the channel from favourites | LiveTileMenu | same |
| Switch lines stay in the panel and show a tick when on; a second OK turns them off; lines that go somewhere show an arrow | LiveTileMenu: ChoiceRow | same |
| First line takes focus when the menu opens | LiveTileMenu | same |

### Match on several channels (LiveHome.kt)
| Feature | Where | Port |
| --- | --- | --- |
| A side panel titled with the match, subtitle the league, listing every channel showing it, the viewer's language first; each line shows commentary language and "start – end" times and a play icon | MatchVersions | same |
| A channel that switches between several matches (a "conference" feed) says "Switches between all matches" | MatchVersions | same |
| An unsure match shows the "Your TV guide only names the league ..." note on top | MatchVersions | same |
| OK on a line plays that channel full screen | MatchVersions | same |


### Programme page (ProgrammePage.kt)
| Feature | Where | Port |
| --- | --- | --- |
| Opens over the Live TV page as a full-screen page (opaque background) built like a film page: picture top right (66% x 66.5%, fading left/top/bottom), text top left (56 dp from the top, 55% of the width) | ProgrammePage | same |
| Picture: the TMDB backdrop for a film, else the guide picture (1280 px wide); none shows plain background | ProgrammePage: picture | same |
| Eyebrow in capitals: "CHANNEL · day time – time" with a red LIVE badge when on now; title (34 sp, 1 line when a list of other airings is shown, else 2) | ProgrammePage | same |
| Meta line: episode, subtitle (left out when the description starts with it), first two categories, year, "★ rating", and the length (from start to stop) | ProgrammePage: MetaLine, duration | same |
| Description (guide, else TMDB plot): 4 lines without a lower list, 3 with, 2 when a catch-up note shows; ends in … | ProgrammePage | same |
| Main button by state: on now = "Watch now" (plays the channel); over and in catch-up = "Watch" (plays from the start); still to come = "Remind me" / "Cancel reminder"; over and out of catch-up but a library copy exists = "Watch now from your library"; else "Follow this show" | ProgrammePage: MainButton | same |
| The main button takes focus 80 ms after the page opens (and after another airing is chosen) | ProgrammePage | same |
| A film that is in your own library: an extra secondary button "Watch now from your library" (film icon) when it is on now or still to come | ProgrammePage | same |
| A round "Watch from the start" button while it is on now and the channel has catch-up that covers its start | ProgrammePage: IconAction | same |
| A round "Watch later" / "Remove from Watch later" button (bookmark, filled when saved) on channels with catch-up | ProgrammePage | same |
| A bell button with caption for match alerts: for a match on the scoreboard that is not over, or a sport programme named by two sides / a race that has not started | ProgrammePage: AlertBell | same |
| A round star button "Follow this show" / "Stop following" (filled when followed) | ProgrammePage | same |
| A channel without catch-up and a programme not on yet: note "This channel has no catch-up: Watch later is not possible, a reminder is." | ProgrammePage: noArchive | same |
| A programme that is over and out of the catch-up window: note "This channel doesn't offer catch-up" | ProgrammePage: gone | same |
| Catch-up window is the largest "archive days" of the channel's copies (2 days when unknown) | ProgrammePage: inArchive | same |
| Bottom row "When it's on": the next 24 other airings of the same title (another channel or another day), wide tiles (picture, LIVE or day/time chip top left, channel logo bottom right); under each: kind and channel ("Highlights · Channel", "Full match · Channel", or the episode) and "day time – time" | ProgrammePage: airings, airingKind | same |
| A programme with no other airing and a film: the bottom row is "More films on TV": the other films (not adult/news) on channels you have in the next 24 h, one per title, max 20 | ProgrammePage: moreFilms | same |
| OK on a tile of the bottom row: an airing that is on now (in the "When it's on" row) plays; any other airing replaces what the page shows (same page, new programme, new focus) | ProgrammePage | same |
| An airing is called Highlights when it is sport and its description starts with a summary word (samenvatting, hoogtepunten, highlights, zusammenfassung, résumé, resumen) or is under 40 minutes; Full match when sport, named by two sides and 80+ minutes | airingKind | same |
| Back closes the page and returns to the tile it was opened from | BackHandler / restoreTo | same |

### Guide pictures (GuideImage.kt)
| Feature | Where | Port |
| --- | --- | --- |
| For one guide whose pictures are upright posters on an image service, the app asks the service for the wide version of the same picture (3840 x 2160) at the width shown ("?w=640", 1280 for the big picture) | GuideImage.kt: GuideImages.wide/sized | same |
| Order of tries: wide picture, then the picture as it is (scaled where the service can); an error moves to the next; wide frames crop the picture to fill | GuideImage | same |
| Other guides' pictures are used as they are | GuideImages.sized | same |

### Live search (LiveSearch.kt, data/LiveSearch.kt)
| Feature | Where | Port |
| --- | --- | --- |
| The "Search live TV" tile opens a full-screen search over the Live page with a dark left-to-right gradient background, 48 dp from the top | LiveSearchPanel | same |
| Left: an on-screen letter keyboard 300 dp wide (a-z, 0-9, 6 per row) with the typed text above it ("Channel, match, show" as hint); focus starts on the first key 120 ms after opening | LiveSearchPanel, SearchKeyboard | same |
| Keyboard: Left on the first key of a row jumps to the last key of that row; Right on the last key goes to the results | SearchKeyboard | same |
| A microphone key speaks the search with the TV's speech recogniser, in the home language | SearchKeyboard: speak | platform: speech input (webOS/Tizen have their own; VIDAA unknown) |
| Right: results list, 28 dp from the keyboard; before two letters are typed it explains: "A channel, a match or a club, a competition, a sport or a show: what is on now, later, and what you can still watch from catch-up." | LiveSearchPanel | same |
| Searching starts 200 ms after the last key and needs at least 2 letters in total | rememberLiveHits | same |
| Nothing matching shows "Nothing found for “<text>”." | LiveSearchPanel | same |
| Results are grouped under headings: Channels, On now, Later, Watch again; each at most 40 rows in the live search | liveRows | same |
| Every typed word must be found; a word matches the start of a word, or anywhere in the text when it has 4+ letters; accents and capitals ignored ("ajax psv" finds "PSV - Ajax") | LiveSearch: words/all/fold; core/SearchText.kt | same |
| Persian, Arabic, Hebrew, Greek and Russian follow the spelling rules of 6-catalog-rules.md; a word in Arabic or Hebrew letters is found inside a word from 3 letters | core/SearchText.kt | same |
| Channels: by name, or by number when only digits typed (exact number first), then names starting with the first word, then by number; max 30 | LiveSearch.find | same |
| A programme on several copies of one channel (same family and start) shows the listing of the copy that comes first in channel order (lowest sort), in every list and search: the queries grouped by family also order by it | ChannelDao: FAMILY, MIN(c.sort) | same |
| Programmes are searched on title, subtitle, categories and channel name, in the next 8 days (later) and the last 7 days (watch again); adult programmes left out | LiveSearch.find | same |
| Today's matches are searched by clubs (and their aliases), league and title even if the guide only names the league; one hit per channel that shows it, marked "Channel not sure" when guessed | LiveSearch.find: matches | same |
| "On now" sorted by channel number, max 30; "Later" shows each show once at its next time (matches once per channel), max 40; "Watch again" only on channels with catch-up and within their days, one per title, max 30 | LiveSearch.find | same |
| A channel row (60 dp high): number, logo (52 x 32), name and what is on it now (looked up 250 ms after it shows); OK plays the channel full screen | ChannelHitRow | same |
| A programme row (64 dp high): channel logo, a LIVE badge with "start – end" when on now else the day and time, title, and "episode or subtitle · channel" | AiringHitRow | same |
| A focused row turns white with dark text and grows 2% | Tile(scale 1.02, focusedColor Text) | same |
| OK on a programme row opens its programme page over the search; Back from it returns to the same result (or the keyboard) | LiveSearchPanel: covered / wasCovered | same |
| Back from the search (when no programme page is open) closes it and returns to the Live page, with the remote on the "Search live TV" tile | LiveTvScreen: BackHandler | same |
| Focus stays inside the search: the page below cannot be reached by going past an edge | LiveSearchPanel: focusProperties exit | same |
| The same live results also appear as part of the app's main search (a few rows per part there, all of them in live search) | LiveSearch.kt: liveHits(max) | same |

### Channel rules: copies, kinds, categories, numbers, reach (LiveChannels.kt, ChannelCopies.kt, ChannelKind.kt, ChannelReach.kt)
| Feature | Where | Port |
| --- | --- | --- |
| A channel is shown once, however many copies the provider lists ("NPO 1 HD", "NPO 1 FHD 50FPS", "NPO 1 4K", "NPO 1 (B)"): copies share one key made from the name with quality words, backup marks and small-capital letters removed | ChannelCopies.key/family, LiveChannels.build | same |
| Channels with the same name but from different language groups (the English "Discovery" next to the Dutch one) stay apart: the key starts with the language group | ChannelCopies.family(lang, name) | same |
| "ESPN" and "ESPN 1" with the same guide id are one channel | ChannelCopies.numberOne | same |
| The shown name is the best-labelled copy's name with quality and backup words dropped ("RTL 4 HD (B)" shows "RTL 4"); the provider's own spelling is kept | ChannelCopies.base, LiveChannels.build | same |
| The logo is the first copy that has one | LiveChannels.build | same |
| A copy's quality is read from its name: SD=1, HD=2 (also no mark), Full HD=3, 4K=4, 8K=5; the score also favours a labelled copy and puts a copy that calls itself a backup after its equal | ChannelCopies.quality | same |
| A copy is labelled "8K", "4K", "Full HD", "HD", "SD" plus extras (HEVC, H.264, 50 fps, 60 fps, 25 fps, RAW, HDR, Dolby Vision) and "backup", joined by " · "; a plain name is called "Standard" | ChannelCopies.label | same |
| Which copy plays first: the one you chose before for that channel (kept by its label), else the best that the screen can show (4K screen: the "8K" copy, which is in practice a 4K picture at a higher bitrate; Full HD screen: Full HD; HD screen: HD), then the sharper ones, a failed copy goes to the back | LiveChannels.versions/screenTier, ChannelCopies.order | player: screen size check; tier from window.screen |
| Screen tier: a display of 3000+ px wide = 5, 1600+ = 3, otherwise 2 | LiveChannels.screenTier | platform: screen resolution (screen.width x devicePixelRatio) |
| The choice of versions for a channel lists copies best first | LiveChannels.offered | same |
| The channel list holds every channel once and numbers them 1..n: the main Dutch channels first in TV order (NPO 1, NPO 2, NPO 3, RTL 4, RTL 5, SBS6, RTL 7, Veronica, Net5, RTL 8, SBS9 = 1-11), then category by category with your first country first; number keys dial those numbers | LiveChannels.build, ChannelKinds.dutchNumber | same |
| The channel list has a group per chosen country with all its channels, and a group per topic across the countries (Sport, Films, Series, Kids, Documentaries, News, Music, Events); never the provider's lists (which are packages and qualities) | LiveChannels.build | same |
| A general channel is only in its country's group; what is kept of a "Sport only" country counts as sport | LiveChannels.build | same |
| A channel's kind is decided in this order: the 11 main Dutch channels are always general; its own name (event, kids, sport, news, documentary, music, films, series words in many languages, checked in that order); the guide's mix over the next 24 h; the provider's list names | ChannelKinds.of | same |
| By guide mix a channel is: sport at 60% sport programmes, kids at 60%, news/talk at 60%, films at 50%, docs/nature/history at 60%, music at 60%, series/soap/comedy/reality at 70%; needs at least 4 programmes with a known kind; a mixed channel is general | ChannelKinds.fromGuide | same |
| Event channels stay "Events" even when their list is called Sport; the Events row/category shows only channels with something on now | ChannelKinds.of, buildRows | same |
| "Popular channels" uses a fixed list of the most watched channels per home language (Dutch, Flemish, German, English, French, Spanish, Italian, Turkish) from yearly viewing shares; most watched first | ChannelReach.rank | same |
| Channel numbers typed on the remote find the channel by that number; a number not in the list does nothing | LiveTvScreen: digits | same |
| Hiding channels: this page has no way to hide a channel; a channel only disappears when it is no longer in the catalog (Events channels also vanish while nothing is on) | LiveChannels / buildRows | same |

### Favourites, recents, watch later, follow (LiveLibrary.kt, LiveUser.kt)
| Feature | Where | Port |
| --- | --- | --- |
| Favourite channels are per profile; adding or removing one is done from the tile menu ("Favorite channel" switch) or from the full-screen channel list; they show in the Favorites row and as a star on the tile | LiveTileMenu, c.library.toggleFavorite | storage |
| "Continue watching" holds channels watched in full screen for over a minute, most recent first, one per channel, at most 15 on the page; the channel the big picture plays does not lead or join it | buildRows, LiveLibrary.recentChannels | storage |
| Watch history of channels is kept 60 days, per profile, with the programme and how long it was watched | LiveLibrary.recentChannels/pruneHistory | storage |
| Watch later saves one programme (kept after it is over for 8 days past its end, then removed); it shows in "Watch later" with "Watch back" once over | LiveLibrary.toggleLater/prune | storage |
| Follow a show saves its title (all channels); the page then shows its next airing and what was missed | LiveLibrary.toggleFollow | storage |
| Shows that count as "watched for a while": watched at least 10 minutes in the last 21 days, newest first | LiveLibrary.watchedTitles | storage |
| Everything above is kept per profile and survives updates, logout and another provider (channel families and titles are the keys, not provider numbers) | LiveLibrary, LiveUser.kt | storage |
| Per-channel settings (picture size, version chosen, audio and subtitle language) are kept for everyone on the TV, by channel family | ChannelSettingEntity | storage |

### Guide data (Epg.kt, ExtraGuide.kt, XmlTv.kt, GuideGenre.kt, SportTitles.kt, LiveArt.kt)
| Feature | Where | Port |
| --- | --- | --- |
| Two guides are combined: the provider's own XMLTV file (the whole guide in one download, from 1 h ago to 36 h ahead, stored in one go; refreshed at most twice a day and only when nothing is playing) and a free community guide per country | Epg.fillAll, App.refreshGuide | platform: needs a large download; XMLTV parsing in a worker; CORS on a plain-http provider |
| The provider's guide, when it has no file, is fetched per channel on demand and kept; refetched when the stored list ends within 3 h and was last fetched more than 30 minutes ago, or after 6 h | Epg.upcoming/fetch | same |
| The free guide ("epg share") gives 4 days ahead, genres, pictures, episode titles and match teams; one gzip file per country the viewer chose | ExtraGuide.files | same |
| Free guide channels are matched to yours by name (the file's display names, or its id "NPO.1.nl" read as "NPO 1"); "ESPN" in the guide matches "ESPN 1" when no real "ESPN" exists | Epg.fillExtra | same |
| For channels the free guide covers, its listings replace the provider's (not written over) as long as they reach 12 h ahead; when the free guide stops reaching ahead the provider's guide takes over again | Epg.fillAll: covered | same |
| The free guide is refreshed every 6 hours (also while something plays) and after a catalog update; the file is only downloaded when the kept copy is older than 6 h and the server has a newer one (If-Modified-Since); if it fails the page retries in about an hour; when new data comes in the Live page rebuilds | App.refreshFreeGuide, ExtraGuide.fetch | same |
| A failed or missing free guide never breaks anything: the provider's guide stays | ExtraGuide | same |
| Channels keep up to 7 days of aired programmes only when they have catch-up | Epg.fillAll: archived | storage |
| Copies of a channel without a guide id (4K ones) borrow the guide of a copy that has one | Epg.upcoming: twinWithGuide | same |
| Each programme gets genre bits (film, series, news, sport, kids, documentary, comedy, drama, crime, action, romance, horror, fantasy, reality, entertainment, music, nature, lifestyle, talk, football, motorsport, animation, adult, soap, history) from the guide's category words in many languages, and from the title when there are no categories (news, sport titles) | GuideGenre.of | same |
| Programmes with the adult genre never show in rows or search | GuideGenre.ADULT | same |
| A sport programme with the match in its subtitle ("UEFA Europa League" + "Ajax - PSV") is stored as the match title with the competition as subtitle, so every screen shows which match it is; the match can also be read from a description ("... de wedstrijd X - Y ...") | SportTitles.of | same |
| Only two-sided sports count (football, basketball, hockey, tennis, darts, etc.); magazines, docs, shows, quizzes and race-with-place-name titles ("Davos - Mannen") are not matches | SportTitles | same |
| Episode numbers are kept only when readable ("S2 E167"); an internal number is dropped. Descriptions are cut at 400 characters, titles at 160 | XmlTv, Epg.entity | same |
| Times in the guide are read with their zone offset (UTC when missing) | XmlTv.time | same |
| Film posters, ratings and plots: first from your own library (also lets "Watch now from your library" show), else TMDB search by title and year (matching title, 6 at a time, up to 120 films per batch); a film nobody knows is not asked again; the page rebuilds with posters when answers arrive | LiveArt | same |
| Library matches need the same title and a year within 1 | LiveArt.look | same |

### Reminders (Reminders.kt, Alerts.kt)
| Feature | Where | Port |
| --- | --- | --- |
| "Remind me" is offered for a programme that has not started: on the programme page (main button, "Cancel reminder" when set) and in the tile menu | ProgrammePage, LiveTileMenu | storage |
| The app checks every 20 seconds for reminders starting within a minute (or begun up to 5 minutes ago), for every profile; old ones (10 min past) are removed | Reminders.start, LiveLibrary.dueReminders | platform: only while the app is open (no background work) |
| A due reminder shows as a small card at the bottom right on every screen (also over a film or series; at the top when a film or series plays): channel logo, "STARTS AT 20:30" (capitals), programme title, channel name, and an "OK Watch now" hint; it takes no focus | ReminderCard | same |
| OK on the card goes to the channel and removes it; Back puts it away; after 60 seconds it goes by itself; it does not come back | reminderKey, Reminders.done | same |
| A reminder also lands in the list of notifications with channel and time | Reminders.check: notices.add | same |
| A reminder for a channel that is gone from the catalog is dropped silently | Reminders.check | same |
| In the live player a reminder for another channel shows as a note at the top; OK tunes to it; for the channel already on screen it is just removed | LiveActivity: reminders.due | same |
| Reminders are not delivered when the app is closed or the TV is off | design | android-only: closed-app alerts; web TV apps cannot wake themselves; platform notification APIs are limited |

### Match alerts (MatchAlerts.kt, Alerts.kt)
| Feature | Where | Port |
| --- | --- | --- |
| Alerts for a match are switched on from the tile menu, the programme page ("Alerts for this match" as a labelled button next to Remind me; "Alerts on" when on), or the bell in the player. One OK switches them on and opens the alerts panel; OK on one that is on opens the panel without changing anything | AlertBell, AlertPanel.start | same |
| The alerts panel: a switch for the match, "Tell me about" (kick-off, goals, red cards, half time, full time; a race has its start and winner; other sports their start and end), "Without the score", and "How it shows": a card in the corner, a small line at the top, or only in Notifications. Back closes it and the bell has the remote again | AlertPanel.kt | same |
| The last choice is where the next match starts. Switched off and on again a match keeps its own until the app closes. A followed club has its own choice, in its lines of "Your sports" | MatchAlerts.choose/begin, AlertChoice.kt | storage |
| A small line goes after 8 seconds and takes no buttons; "Only in Notifications" shows nothing over what you watch | AlertToast: AlertLine | same |
| What an alert says: kick-off ("Kick-off · Home - Away" or "Started" for F1), every goal ("⚽ Goal Heracles · 23' Bakker", with the scorer when ESPN has it), red cards, "Half time", "Full time", and for a race its winner ("X wins") | alertText, MatchAlerts.changes | same |
| The second line is the score ("AZ 1 – 0 STU") plus the channel when it is sure | alertText | same |
| An alert shows as a card in the corner for 20 seconds, at the bottom right (top right over a film or series). On top the match: both clubs' colours with their crests, what happened and the score, with the other side dimmed for a goal or red card; darts has the two players, a race its winner and the track. Under it who, the competition with its logo and the channel, and an "OK Watch now" hint, or "OK Watch again" for a goal or card | AlertToast, AlertCard.kt | same |
| A match that is a repeat has no bell and no alerts line: not when the guide says so, and not when the same match was on before | MatchFinder.mayBeLive, LiveSport.shownBefore | same |
| A whole competition can be followed in "Your sports", with its own alerts. They cover its matches that your channels show; a club you follow goes before its competition | Follows.LEAGUE, MatchAlerts | storage |
| OK on a goal/card alert fetches and plays that moment from catch-up; OK on another alert opens its channel; Back puts the card away; full-time alerts have no OK | alertKey, openNotice | same |
| A goal ESPN counts before it names the scorer still alerts (from the score going up), with the side from whose score rose | MatchAlerts.changes | same |
| Nothing alerts the first time a match is seen already under way; only changes while alerts are on | MatchAlerts.changes | same |
| The scoreboard is read once a minute, and only when an alert is on and the match is within 30 minutes of starting | MatchAlerts.watch | same |
| An alert is kept until the match ends: the end estimate or start + 4 h, plus 1 h; it turns itself off when the match is over | MatchAlerts.until/check | storage |
| A match is keyed by its scoreboard id and by each of its airings (channel + start), so alerts set from a programme page for a match on another day are found on the scoreboard on its day | MatchAlerts.keysOf | same |
| A sport programme counts as a match for alerts if its title has two sides (" - ", " – ", " vs ", " v ") or says race / Grand Prix / GP | LiveTileMenu: twoSides | same |
| An alert for a match whose channel is not sure shows without a channel and without OK | MatchAlerts.check: sure | same |
| Each alert that is on has a name ("Elche - Sevilla · Channel 2 · 21:00") for the list in notifications; the same match switched on twice is one line | MatchAlerts.names/matchOf | storage |
| The alerts list and replays list live in the notifications panel (own inventory) | Notifications.kt | same |
| Alerts are not delivered while the app is closed | design | android-only: closed-app alerts |

### Sport today row and match data (data/sport/*)
| Feature | Where | Port |
| --- | --- | --- |
| Scores come from ESPN's free scoreboard (no key) for these competitions: Eredivisie, Keuken Kampioen Divisie, KNVB Beker, Champions League, Europa League, Conference League, Premier League, LaLiga, Bundesliga, Serie A, Ligue 1, World Cup, European Championship, Nations League, World Cup qualifying (UEFA), Euro qualifying, UEFA Super Cup, Friendlies, plus Formula 1 | Leagues.soccer, Espn.events | platform: needs HTTPS fetch to ESPN (CORS: ESPN site API allows browser calls; check on device) |
| Answers are kept 1 minute while a match is live or starts within 15 minutes, 5 minutes when something starts within 3 hours, else 30 minutes; a failed request returns the last answer; at most 4 requests at once | Espn.eventsTtl | same |
| "Sport today" shows matches and F1 sessions, in this order: on now, starting within 3 hours, rest of the next 24 hours, finished within the last 3 hours; inside each: Dutch clubs / Eredivisie / KNVB Beker first, then Champions League and tournaments, then Europa/Conference League and the second division, then the big five leagues, then the rest; within the same weight by start time (finished ones newest first) | SportRanking.rank/weight | same |
| F1: a race ranks with the Dutch matches, qualifying and sprint with the Champions League, sprint qualifying with the cups, practice below the big five | SportRanking.weight | same |
| A match is only on the page if at least one of your channels shows it (an event with no channel is left out) | LiveSport.find | same |
| Which channels show a match is worked out from the guide: both clubs (by name, alias or a distinctive word of 4+ letters) must appear in the title/subtitle, the programme must be at least 40 minutes, and begin from 30 minutes before to 20 minutes after kick-off (or be running at kick-off) | MatchFinder.find | same |
| Studio shows, highlights, previews, radio, talk shows, documentaries, replays, youth/other formulas and kids programmes never count as the match | MatchFinder: notTheMatch* | same |
| Club nicknames are known ("Man Utd", "PSG", "Spurs", "Juve", "Oranje" for Netherlands, "Duitsland" for Germany, etc.) and accents/letters like ø, ß are folded; words like FC, SC, AC are ignored | Names | same |
| F1: a guide programme with an F1 word (F1, Formule 1, Grand Prix, GP ...) of at least 30 minutes counts for the session; if it names a session (race, qualifying, sprint, practice 1-3) it must be that one; each session's length is estimated as race 2 h, sprint 45 min, other 1 h | MatchFinder.isSession, EspnParser.length | same |
| Matches the guide names only by league (a round of ten matches on ESPN 2, 3, 4): every programme of that league at kick-off that no named match took is offered, marked "Channel not sure", with the "switches between matches" show last; they show together | MatchFinder.round | same |
| One match, many channels ("versions"): the viewer's own language first, then a regional form (Flemish for Dutch), then English, then the rest; the language is guessed from the channel's country group and name (BE channels with RTBF/La Une/RTL TVI are French) | MatchFinder.order/languageOf | same |
| The best channel is the first version; a match is "on air" when live, or its channel has started the build-up (not over) | LiveSport.Match | same |
| A match is over when ESPN says so; then OK plays it from the start from the first channel with catch-up ("Watch again"); when none of its channels has catch-up, a finished match is not listed as playable | LiveSport.again/open | same |
| A finished match stays in Sport today for 3 hours after it ended; the row also drops matches that are over and have no catch-up | SportRanking, LiveTvScreen | same |
| Today's matches are cached for one minute | LiveSport.today | same |
| Repeats: matches played in the last 3 days (football, finished) that the guide shows again from 3 h ago to 12 h ahead (programme of 40+ minutes starting at least 1 hour after kick-off, naming both clubs in title, subtitle or description) show as repeats; cached 10 minutes | LiveSport.repeats, MatchFinder.repeats | same |
| A repeat is shown with its REPEAT tag and without the score; the tile says "Channel · Repeat" | RepeatHero, LiveTile | same |
| A programme tile or channel tile "knows" its match: matched by channel, time overlap and the match's versions (also when it is a build-up) | matchOn | same |
| NBA, NHL, NFL and rugby games come from the same scoreboard: in Sport today after the football, with crests and scores on their programmes; only of today, without goals, cards or statistics | Leagues.other, Espn.events, EspnParser.other | same |
| Which sport a programme is follows from its categories, title and subtitle | SportTile.kindOf | same |
| Fight nights (UFC, WWE, boxing...) get their official art from TMDB: a numbered night by that number, "X vs Y" by both last names, any other name of two or more words only within a week of its release date; when several fit, the nearest in time; never a countdown or post-show | FightNight, Trends.fightOnTv, LiveArt.fight | same |
| Match statistics (possession, shots, on target, corners, fouls, yellow cards, goals with scorers, red cards, moments with clock times) come from ESPN's match summary; kept 1 minute while live, 30 minutes otherwise | Espn.summary | same |
| F1 standings are shown in the player (Standings); league tables are fetched by the code but not shown anywhere in the app | Espn.table/f1Standings | same |

### Match panel (MatchStats.kt)
| Feature | Where | Port |
| --- | --- | --- |
| The match panel is a floating panel 460 dp wide on the right of the live player showing the match of the channel being watched; it takes focus | MatchPanel | same |
| Top: LIVE badge (when live) + "LEAGUE · CHANNEL" in capitals; then the two crests (48 dp) with short names (2 lines) around the score (28 sp) with the clock under it (red when live, "Full time" when over, kick-off day/time before) | MatchPanel | same |
| Goals and red cards list in two columns under the score: home goals right-aligned, away goals left-aligned: "⚽ 23' Pavlidis", "(P)" for a penalty, "(OG)" for an own goal, a red mark with minute and name for a red card; "?" if the scorer is not known | Events, goalText | same |
| "Watch again" section (only on channels with catch-up and when a moment has a time): goals and cards newest first as rows "⚽ 23' Name" / "🟨 41' Name" / "🟥 ..." with the team name and a replay icon; OK plays that moment | MatchPanel: canReplay | player: needs catch-up and a short seek-able clip |
| "Match stats": lines Possession, Shots, On target, Corners, Fouls, Yellow cards; each with home value left, label centre, away value right and a 4 dp bar split by share (blue = home, grey-blue = away); possession is rounded so the two add to 100 | statLines, StatRow | same |
| Lines with no number on either side are left out; before numbers exist: "No numbers yet: they come in once the match is under way." (a "…" while loading) | MatchPanel | same |
| Footer: "Updated every minute · ESPN" | MatchPanel | same |
| The panel refreshes every 30 seconds until the match is over | MatchPanel | same |
| First focus goes to the first "Watch again" row if there are replays, else to the panel itself | MatchPanel: LaunchedEffect(canReplay) | same |
| Down on the last line / Up on the first scrolls the panel by 320 px instead of doing nothing, so everything can be read | MatchPanel: onPreviewKeyEvent | same |

### Moments and replays (Moments.kt, Replays.kt, ClipFetch.kt, ClipActivity.kt)
| Feature | Where | Port |
| --- | --- | --- |
| "Moments" panel (440 dp, floating, right side of the live player) lists the goals and cards so far of today's matches (not before kick-off) that are on your channels with catch-up, grouped per match | MomentsPanel, LiveSport.moments | same |
| Heading "Moments" and "Goals and cards on your channels with catch-up. Nothing is fetched until you pick one."; empty: "No goals or cards yet in matches on your channels with catch-up." | MomentsPanel | same |
| Order: the match on the channel you are watching first, then the others, newest match first; within a match the latest moment on top | MomentsPanel: groups | same |
| Each match has a header with crests and "Home 1 – 0 Away" and a line "channel · clock"; each moment is a row with the text, the team and its crest | MomentsPanel | same |
| OK on a moment expands two choices under it: "Watch now" (play icon) and the break choice ("At half time" in the first half, "At full time" in the second half, "When this show ends" when there is no match); picking the break choice shows "At the break" on the row and the choice then reads "Not at the break"; focus returns to that row | MomentsPanel | same |
| Saved moments are offered at the break: when the match reaches half time (or full time), or the show ends, a note appears for 30 s "Half time / Full time / <Show> ended" with "Your saved moments are ready (N) · watch them now"; OK plays them one after another | LiveActivity: queue | same |
| Moments play in a small window over the channel (OK for full screen, up arrow for bigger, Back closes), then come back to live ("Back to live when it ends · Back: live now") | LiveActivity: ClipWindow (see the player inventory) | player: second video / seek in same player |
| A moment is found in catch-up from its wall-clock time with 25 s before and 30 s after; a moment only a moment ago is waited for (catch-up lags about 30 s plus the clip's tail, at most 4 minutes) | LiveSession.clipReadyAt, CLIP_* | player |
| The clip is cut out of the provider's HLS catch-up: only the pieces that touch the moment (plus 3 s before and 2 s after) are downloaded, and of a long piece only the part needed (cut on whole 188-byte TS packets) | ClipFetch | player: HLS catch-up access; needs byte-range or full fetch of segments; probably played as a seek in the HLS stream instead |
| Each copy of a channel is tried in turn; a copy whose catch-up is missing is not asked again; after 3 misses no more are asked (a run of failed requests can get the account refused for a while) | ClipTries | same |
| Replays from a notification: the card "Fetching the replay…" with the moment's label ("⚽ 23' Bakker · Heracles 1–0 Ajax") and "Back: cancel" appears bottom right while you stay where you are; a pulsing blue dot (0.3 to 1 alpha, 600 ms) shows it is working; Back cancels | Replays.start, ReplayCard | same |
| When it is fetched it plays full screen with a REPLAY badge and the label top left, a thin progress bar at the bottom (4 dp, blue on 20% white), a hint "◀ ▶ 10 s · OK pause · Back" bottom left | ClipActivity | same |
| Clip keys: Left/Right seek 10 s (right past the end closes it), OK or Play/Pause toggles, Back or Down closes; Up does nothing; when it ends or the app is left it closes and you are back where you were | ClipActivity: dispatchKeyEvent | same |
| While a replay is fetched the screen's own live stream stops for the few seconds of the download (one stream per line, one decoder) and starts again when it fails or is cancelled | Replays.Holder | player: one stream limit |
| Failure texts shown for 6 seconds in the same card: "This moment can't be fetched", or "Not known which channel shows this match, so it can't be replayed" | Replays.fail | same |
| A moment from a notification is found again by kind, minute and player; if ESPN changed the minute ("45'" to "45'+2'") or wrote the name in full it still matches; only a channel known to show the match (not a guess) is used, preferring the channel you pass | Replays.find | same |

### Programme and match details on tiles (cross-cutting)
| Feature | Where | Port |
| --- | --- | --- |
| Times use "Today HH:mm", "Tomorrow HH:mm", or weekday + time (shared helper dayTime) and "HH:mm" (hm) in the TV's locale | dayTime / hm | same |
| Live badge text is "LIVE" (red, 4 dp corners, 12 sp bold) | LiveBadge | same |

### Preview needs
What the page asks of the video engine for the in-page preview:
- One video, one stream at a time (a provider line allows one stream; the page does not play a picture per tile). It shares that stream with the full-screen player, so going full screen and Back keeps the same channel playing without a restart.
- Size and place: the video box is 66% of the screen width by 66.5% of its height, pinned top-right; the video is scaled to fit inside (letterboxed if it is not about 16:9), centred, never cropped. The page's UI (hero text, row titles, tiles) draws over its left, bottom and top edges, with gradients; the rest of the screen is the app background. A web version needs a video element that can sit under transparent UI layers (no opaque full-screen layer over it).
- Start: when the page shows and previews are on in Settings, the last watched channel starts immediately (also on first open). Without a last channel nothing plays and the still picture shows.
- Switch timing: resting on a channel / live match / programme that is on now for 2.5 s tunes the preview to that channel; any move before that cancels it (no switch per key press). A switch is immediate (no fade of its own), and the still picture of the focused item crossfades 350 ms while the video fades in over 400 ms once frames are playing.
- While buffering the still picture shows over the video again; a spinner is not drawn on the page.
- Sound: always muted on the page. Sound only in full screen.
- Stop: the preview stops when the page is not visible (another tab, app in the background, TV off); it resumes when it shows again. Opening full screen hands the same player to the full-screen screen.
- Replays and catch-up: while the page is in a catch-up or "behind live" state, resting on a live channel (even the same one) resets to live.
- Fast switching: the page may tune many times a minute; each tune should drop the old stream and show the new channel within a second or two. Channel tune tries copies in order (best for the screen first) and moves to the next copy on failure.
- No more than one hardware decoder is assumed: while a clip/replay downloads, the live stream is stopped.

### Look and feel constants
- EDGE = 48 dp (ui/Components.kt:113): left padding of rows, titles and hero text.
- WIDE_W x WIDE_H = 236 x 133 dp (Components.kt:741): programme/channel/match tile picture; 16 dp gap between tiles (LiveHome.kt: spacedBy(16.dp)).
- POSTER_W x POSTER_H = 118 x 177 dp (Components.kt:559): film posters.
- ROW_TITLE_H = 26, ROW_TITLE_SP = 15, ROW_PAD_TOP = 8, ROW_PAD_BOTTOM = 10 (Components.kt:834-839): row title box height, font size, spacing.
- PICTURE_W = 0.66, PICTURE_H = 0.665 (LiveHome.kt:1052-1053): share of the screen the big picture takes, top-right.
- rows share = 0.485 of the screen height, 0.585 when scrolled below the first row (LiveHome.kt:485), animation tween(250 ms).
- hero text top = 84 dp, 26 dp when compact (LiveHome.kt:608); hero fade end = 0.665 / 0.52 compact (LiveHome.kt:609).
- hero text column width = 50% of the screen (LiveHome.kt:655); description lines 3 (2 compact).
- hero title = displayMedium 34 sp weight 800, letterSpacing -0.8 (Theme.kt:39); description = bodyLarge 15 sp/22 sp; eyebrow = labelSmall 11 sp bold, letterSpacing 1, capitals, colour AccentSoft.
- Hero picture gradients: horizontal Bg 100% to Bg 35% at about 0.62 of the screen width to transparent; vertical Bg 55% at the top clearing by 0.26 x fade end; Bg returns from 0.65 x fade end to fade end (LiveHome.kt:639-652).
- Still-to-video crossfade = 400 ms (LiveHome.kt:630); still crossfade = 350 ms (LiveHome.kt:632).
- Preview delay on focus = 2500 ms (LiveHome.kt:382).
- Number-key entry: up to 4 digits, delay 1400 ms (LiveHome.kt:474); digit overlay displayLarge 44 sp weight 800 on Bg at 85% alpha, 16 dp radius, 24 x 8 dp padding, 40 dp from the top-right.
- Scroll step = 180 ms, held = 120 ms, held pace = 150 ms between steps (Components.kt:98-105), LinearOutSlowIn easing.
- Focus ring on tiles = 2.5 dp white-ish (Ink.Text) ring, fades in 120 ms (Components.kt:325, 164); tiles do not scale (scale 1.0); search rows scale 1.02.
- Live tiles keep the same surface colour (Ink.Surface) when focused; only the ring shows focus (focusedColor = Ink.Surface). Search rows and buttons use Ink.Text as focused colour.
- Ink colours (Theme.kt:17-27): Bg 0xFF0A0D22, Surface 0xFF141A40, SurfaceHi 0xFF1E275C, Line 0xFF2A3468, Accent 0xFF3B6CFF, AccentSoft 0xFFB9BEFF, Text 0xFFF1F0FF, Soft 0xFFC4C8E6, Muted 0xFF9098B8.
- LiveRed = 0xFFE5484D (player/LiveActivity.kt:865): LIVE badge background, the minute, red-card mark.
- LIVE badge = labelMedium 12 sp weight 600, white, 4 dp corners, padding 7 x 2 dp (LiveActivity.kt:977).
- Progress bar on tiles = 4 dp high, track 35% white (0x59FFFFFF), fill Ink.Text, side padding 10 dp, bottom 9 dp, minimum fill 3% (LiveHome.kt:935-941); hero/repeat progress = 260 x 4 dp, track Line, fill Accent.
- Corner tags (OverTag) = labelLarge 14 sp white on 0xD90A0D22, 6 dp corners, padding 8 x 3 dp (LiveHome.kt:1084); poster chip = labelSmall on red (live) or 0xD90A0D22, 6 dp corners, padding 6 x 2 dp.
- Channel tile gradient (with picture): top 0x66000000 to transparent to bottom 0xB3000000 (LiveHome.kt:851); no picture: transparent to 0xB3000000; logo pill = 0xB3000000, 8 dp corners, 8 x 4 dp padding, logo 48 x 26 dp; large logo 160 x 84 dp (LiveHome.kt:854-860).
- Programme tile logo: 110 x 60 dp at 80% alpha when no picture; 44 x 26 dp top right when there is one (LiveHome.kt:872,881).
- MatchBand = 0xCC0A0D22, 10 dp corners, padding 10 x 6, spacing 10, crests 30 dp, score titleLarge 17 sp bold; sits 8 dp from the left, 16 dp from the bottom (LiveHome.kt:588-600, 866).
- Match tile = gradient 0xFF14354F to 0xFF1B1446; crests 48 dp; score headlineMedium 22 sp bold; F1 = displaySmall red; bell icon 20 dp (LiveHome.kt:892-911).
- Shortcut tile = gradient 0xFF2A2370 to 0xFF14123A, icon 44 dp, name titleLarge (LiveHome.kt:886-889).
- Match hero crests = 56 dp; score = displaySmall (not overridden in Theme.kt, so the TV Material 3 default, about 36 sp); team line = headlineSmall (Material default, about 24 sp); scorers line = titleMedium 15 sp semi-bold, one line.
- Programme page = picture 66% x 66.5% top-right, text 55% wide at 56 dp from the top, buttons 10 dp below, 12 dp between buttons; bottom row 22 dp from the bottom, tiles 236 x 133 dp with 16 dp gaps (ProgrammePage.kt).
- Programme page picture gradient stops: horizontal Bg at 0 and 0.34, Bg 35% at 0.62, transparent at 1; vertical Bg 40% at 0, clear from 0.2 to 0.45, Bg at 0.665 (ProgrammePage.kt: pictureFades).
- Live search = 48 dp top padding, keyboard 300 dp wide, results list padding start 28 / end 48 dp, rows 8 dp apart, channel row 60 dp, programme row 64 dp, row logo box 52 x 32 dp, time column 170 dp (LiveSearch.kt).
- Search start delay = 200 ms; channel now-line lookup = 250 ms; keyboard focus delay = 120 ms (LiveSearch.kt).
- Search limits: 30 channels, 30 on now, 40 later, 30 again (LiveSearch.find); 40 rows per part in live search; word needs >= 2 letters.
- Alert card = a picture of the match over a text part, see AlertCard.kt for its sizes. Reminder / replay cards = max 440 dp wide, 28 dp from the screen edge, Bg at 92% alpha, 10 dp corners, padding 14 x 9 dp; logo 36 x 22 dp; title titleSmall, line bodySmall; alert shows 20 s, reminder 60 s, failure 6 s (Alerts.kt, Reminders.kt:49).
- OK hint chip = "OK" labelSmall on Text colour with Bg text colour, 4 dp corners, padding 7 x 2 dp (Alerts.kt: OkHint).
- Match panel width = 460 dp, padding 24 x 22 dp, spacing 6 dp; moments panel 440 dp, padding 22 dp; stat bar = 4 dp, 4 dp gap, home share clamped 2% to 98%, away colour 0xFF6B7194 (MatchStats.kt, Moments.kt).
- Moments pulse dot = 10 dp, alpha 0.3 to 1 over 600 ms (Alerts.kt:146).
- Clip: 10 s seek, margins 3 s before / 2 s after, whole-piece threshold 10 s, 64 KB minimum, 3 misses (ClipFetch.kt, LiveSession.kt:55-60: CLIP_BEFORE_MS 25 s, CLIP_AFTER_MS 30 s, CLIP_LAG_MS 30 s).
- Reminder check every 20 s, window 60 s ahead / 5 min late (Reminders.kt, LiveLibrary.dueReminders).
- Sport refresh on the page: every 60 s (matches 10 s timeout, repeats 20 s timeout) (LiveHome.kt:338-344); LiveSport cache 60 s (matches), 10 min (repeats).
- Row rebuild throttle = at least 5 min (LiveHome.kt:327).
- Free guide refresh = 6 h; provider guide = 12 h (App.kt:149-160); provider guide window = 1 h ago to 36 h ahead; free guide = 1 h ago to 4 days ahead; archive keeps up to 7 days back.
- Row limits: continue 15, on now 40, later all, shows 4-day lookahead 60 titles, missed 30, films 30, tonight 40, per-kind rows 30, popular 16, channel categories 60; every list row needs 3 tiles (films tonight needs 2) except Continue, Favorites, Watch later, Your shows, Popular, categories which show with 1+.

## One tile per event: tournaments, fight nights and race weekends

- `data/sport/Tournament.kt`: one model for darts, tennis and fights: sessions, bouts, sides, the best averages. `Darts.kt` reads the World Darts Championship from Wikipedia (credit in the panel), `Espn.kt` tennis and UFC. Free sources, so a few minutes behind.
- `FightNight.nights`: a boxing or kickboxing night only the guide knows is made of the channels that name the same two fighters. At least two channels at the same time, or a pay-per-view channel, and one of them has to say it is a fight. Such a night has channels and a time, and no results switch.
- `EventChannels.kt`: pay-per-view channels carry the event in their own name, with a date. That name is read as a programme; on screen only the channel's own part stays ("PPV EVENT 2").
- `ui/TournamentPanel.kt`: opens from the tile (with the channels on top) and from the button in the player's bar (without). For tennis and fights the results start hidden every time, behind a switch; darts always shows them.
- `ui/WeekendPanel.kt`: a Grand Prix: channels, cameras, earlier sessions with catch-up, standings.

## The darts panel

- `ui/DartsPanel.kt`, opened by `ui/TournamentPanel.kt` for darts; tennis and fights keep the plain list. Always 484 dp high: header, tabs, a list that scrolls, and the source at the bottom. `ui/MatchParts.kt` has the parts other sports use too: tabs, two-sided bars, the line chart.
- Tabs: Channels (only from the tile, and first), Overview, Sets (only when the sets are known), Draw and Averages. Moving over a tab opens it. Up from the list goes to the tab that is open. Choosing a match anywhere opens it in Overview.
- Darts has one stage: only the first match of a session has a time; the next says "After that", and "Up next" once the one before is over (`Tournament.before`).
- Darts is green everywhere, after Paddy Power, whose name the worlds carry (`SportTile.look`); the two bar colours only tell the players apart.
- Results always show here, also with "Hide scores" on: who opens the panel wants to see them. The tiles and the alerts still follow that setting. Where a tab has nothing to select, the focus stays on the tab and Up and Down scroll the list. After choosing a match the focus is back on the tab and the list at its top.
- `Tournament.kt`: `bracket` (the last eight, winners moved on by the score when the page is behind), `run` (a player's matches so far), `opening` (which match the panel starts with).
- Photos come from Wikipedia, only free ones, and always with the maker and the licence at the bottom. Without a photo there are initials. "Updated" is when the page was last changed.

## Line-ups

- `data/sport/Formation.kt` puts the eleven on the pitch by the formation the scoreboard gives; without a formation there is a list. `ui/LineUps.kt` draws it in the match panel. Goals and cards are left off while scores are hidden.

## Matches that run late

- `data/sport/LiveSport.kt` (`runningLate`): when the guide's end has passed and the match is still on, its channels keep it, for at most four hours. A channel that stopped well before the others had another part of it. A tournament stays for up to three hours, as long as its scores say it is not over (`Tournament.kt`).
- `data/sport/SecondHalf.kt`: a football match watched for ten minutes and left in the break gives one card when it goes on. Darts and tennis have no such signal in free score data.

## Your clubs and drivers

- The tile is called "Your sports": its first page chooses sports. The Live TV page shows only those sports (all of them with none chosen); the last tile of Sport today, "All sports", opens a row for every sport.
- A club you follow is always shown, also when its sport is not chosen.
- `data/sport/Follows.kt`, kept per profile. `ui/ClubsPanel.kt` opens from its tile next to "TV guide"; a match's menu and the star in the F1 standings follow as well. A followed club comes first in Sport today. A page of clubs begins with "The whole competition", with its logo: that follows all of it. Alerts are off until you switch them on for that club or competition; then what to tell and how opens under it, as in the alerts panel.

## Hidden scores

- `data/sport/Scores.kt` and the switch in Settings > Sport. With it on, scores, goalscorers, the podium and goal alerts stay away; the menu of a match shows its score for that match only.
