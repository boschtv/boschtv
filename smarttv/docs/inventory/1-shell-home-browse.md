## App shell, Home, Movies/Series, genres, search, shared rows and tiles

### App start and profile gate (MainActivity.kt)
| Feature | Where | Port |
| --- | --- | --- |
| Until the saved login is read, the screen is a plain dark background (no logo) | MainActivity.kt: Root | same |
| No configured provider shows the login screen instead of the app | MainActivity.kt: Root | same |
| "Add subscription" (adding flag) shows the login screen again, in add mode | MainActivity.kt: Root | same |
| A subscription with an empty catalog that is syncing shows a catalog-progress screen instead of empty pages | MainActivity.kt: Root, CatalogProgress | same |
| The app opens for the profile that watched last; the profile picture button at the end of the top bar opens "Who's watching?" over the app | MainActivity.kt: Root, ProfileButton | same |
| Switching profile (or turning a profile into a Kids profile) rebuilds the whole shell from the Home tab with that profile's own rows | MainActivity.kt: Root (key(me.id, me.kids)) | same |
| While "Who's watching?" is open, the shell below is not focusable and no Back handler of the shell is active | MainActivity.kt: Root, Main(covered) | same |
| The app opens on the tab it was left on, but only Home or Live TV are remembered: it opens on Live TV if the last tab was Live TV, otherwise on Home | MainActivity.kt: Main (startOnLive) | storage |
| Every tab change saves "start on live" = (tab is Live TV) | MainActivity.kt: Main | storage |
| A voice search ("search for X on BoschTV") opens the Search tab with X already typed in, closing all open pages | MainActivity.kt: link, Main deepLink "search" | platform: voice assistant / deep link (closest: launch parameter on the TV's voice search) |
| A deep link to live opens Live TV and closes open pages | MainActivity.kt: Main deepLink "live" | platform: deep link |
| A deep link "play?key=" from the TV launcher starts that title in the player straight away | MainActivity.kt: Main deepLink "play" | platform: launcher deep link |
| On start the catalog is refreshed if stale | MainActivity.kt: onCreate (refreshIfStale) | same |

### Tabs and top bar
| Feature | Where | Port |
| --- | --- | --- |
| Tabs in order: logo/service button, Search (icon only), Home, Movies, Series, Genres, My List; then (right side) Live TV (icon and label), Notifications bell (icon), Settings (icon), profile picture | MainActivity.kt: TopBar, Tab | same |
| Live TV sits apart on the right side but is an ordinary tab | MainActivity.kt: TopBar | same |
| Bar is 48 dp from the screen sides, 20 dp from the top, items 4 dp apart; a soft black gradient (60% to 30% to clear) 104 dp tall sits behind it so it stays readable over bright art | MainActivity.kt: TopBar | same |
| The first item of the bar is the logo; left from it jumps to the profile picture (last), right from the profile picture jumps to the logo (bar wraps) | MainActivity.kt: TopBar (firstItem/lastItem) | same |
| Moving focus up from the page into the bar lands on the item of the current tab, not on whatever sits above the tile | MainActivity.kt: TopBar (focusProperties enter = current) | same |
| The bar can only take focus while no page, picker, notifications, update window or profile screen is in front | MainActivity.kt: TopBar enabled = front | same |
| Choosing a tab switches at once; the new tab fades in over 180 ms | MainActivity.kt: Main (TAB_FADE) | same |
| Tab pages stay alive underneath pages opened on top so scroll position and focus survive | MainActivity.kt: Main | same |
| Once a page has fully come in over a tab (plus 300 ms), the tab below is no longer drawn (alpha 0) and gets no focus | MainActivity.kt: Main (opaque, hiddenBelow) | same |
| On Home, Movies, Series and Live TV the bar fades out when the page reports "deep" (focus is past the first row) and fades back in when focus returns to the first row | MainActivity.kt: Main (barHidden, AnimatedVisibility fade) | same |
| Switching tab always brings the bar back | MainActivity.kt: Main (LaunchedEffect(tab)) | same |
| A dot appears on the bell while a notification is unseen | MainActivity.kt: TopBar (notices.unseen) | same |
| A small 9 dp accent dot on the Settings icon says a new version is waiting (nothing interrupts) | MainActivity.kt: TopBar (updateWaiting) | platform: app-store update status (the TV store updates web apps itself; dot likely not needed) |
| Selected tab: Search and the icon tabs show the active state; the profile button has no ring and does not scale (40 dp, 12 dp corners, own focus ring) | MainActivity.kt: ProfileButton | same |
| Profile button has the accessible label "<name>, Switch profile" | MainActivity.kt: ProfileButton | same |
| Tabs by what they show: Home (all rows), Movies (movie rows), Series (series rows), Genres (browse grid with genre filters), My List (browse grid), Search, Settings, Live TV | MainActivity.kt: Main (when(tab)) | same |
| Kids profile: Home, Movies, Series and Genres only show children's titles (Genres starts with the kids genre held apart from the filters); there is no Kids tab | MainActivity.kt: Main (kids) | same |

### Streaming-service scope (logo button and picker)
| Feature | Where | Port |
| --- | --- | --- |
| The first bar item shows the BoschTV logo (everything) or the logo of the chosen streaming service, with a small down-arrow; 48 dp high, logo 36 dp with 10 dp corners | MainActivity.kt: ScopeButton | same |
| Focus on the logo button makes it a white-ish pill (Ink.Text) with dark content and scales it to 1.05 | MainActivity.kt: ScopeButton | same |
| OK on the logo opens "What do you want to watch?" picker over a dark scrim (78%) at the top-left, 668 dp wide, rounded 24 dp, 20 dp padding | MainActivity.kt: ScopePicker | same |
| Picker is a 6-column grid: first "All" (logo on accent colour, 88 dp tile, 23 dp corners) then every streaming service in the catalog, label under each (one line, ellipsis) | MainActivity.kt: ScopePicker | same |
| Focus starts on the current scope's tile in the picker (after 80 ms, once the list is loaded) | MainActivity.kt: ScopePicker | same |
| The current scope's label is bright, the others muted | MainActivity.kt: ScopePicker | same |
| Choosing a service (or All) limits Home, Movies, Series, Genres and Search to it, goes to the Home tab and closes the picker | MainActivity.kt: Main (ScopePicker onPick) | same |
| Opening a service from a services row on Home does the same: scope set, Home tab, all open pages closed | MainActivity.kt: Main (nav.openService) | same |
| Back with the picker open closes it with no change | MainActivity.kt: Main (BackHandler picker) | same |
| In a service scope the hero eyebrow leaves out the service name | Home.kt: HomeScreen (showService = service == null) | same |

### Layers, Back and leaving the app
| Feature | Where | Port |
| --- | --- | --- |
| Pages open on top of the tab as a stack: title page, browse/"See all" grid, programme page; several can stack | MainActivity.kt: Layer, layers | same |
| A new page fades in over 260 ms; Back fades it out over 180 ms and then removes it | MainActivity.kt: LAYER_FADE_IN / LAYER_FADE_OUT | same |
| Back from a page opened over another page (an actor from the cast, a title from a row on a title page, a title from a grid page) puts the remote on the tile that opened it, right away while the page fades out; without that tile, on the play button (title page) or the grid (grid page) | MainActivity.kt: Main (topAt, back, under) | same |
| Only the top page can take focus; everything below is gated | MainActivity.kt: gate(top) | same |
| A title page paints its own background (the colour of its picture); a browse grid page gets the normal dark background | MainActivity.kt: Main (layer is Browse) | same |
| Opening a title from "Continue watching" opens its title page underneath and starts playing straight away; Back from the player lands on the title page at the episode being watched | MainActivity.kt: nav.resumeTitle, Layer.Detail(atEpisode) | same |
| Actor pages: the browse page for a cast member lists what the catalog has with that person, empty until the lookup finishes | MainActivity.kt: PersonTitles | same |
| Programme page (from Live TV) opens as a layer with watch, from-the-start replay, remind me | MainActivity.kt: Layer.Programme | same |
| Back priority: update window ("Later") first, then scope picker, then top layer (fade out), then any other tab returns to Home, then on Home with a service scope returns to "everything" | MainActivity.kt: Main (BackHandler) | same |
| Back on Home with no scope does nothing at first: a toast "Press Back again to close BoschTV" shows bottom centre (36 dp up) and a second Back within 3 s closes the app; after 3 s the toast fades away and the next Back asks again | MainActivity.kt: Main (closing, back_again) | platform: exit app (webOS/Tizen/VIDAA each have their own exit call) |
| While notifications are open the shell's Back handler is off (the panel handles Back) | MainActivity.kt: Main (BackHandler !notices) | same |
| Back deep in Home rows first scrolls to the top row and puts focus on the very first tile (after 60 ms), instead of leaving | Home.kt: HomeScreen (BackHandler firstVisibleItemIndex > 0) | same |
| When all layers, picker, notifications and profile screen are gone, focus returns to the tab's content after 60 ms (to the tile left from) | MainActivity.kt: Main (LaunchedEffect picker/notices/depth) | same |
| Returning from the player or live TV puts focus back on the content | MainActivity.kt: Main (ON_RESUME) | same |
| A held arrow key is throttled: left/right steps are accepted at most every HOLD_STEP_MS, up/down at most every HOLD_ROW_MS (values in Components.kt); the first press is never dropped | MainActivity.kt: Main (onPreviewKeyEvent) | same |
| While an arrow is held, row slides get quicker (see Holding in Components) | MainActivity.kt: Main (Holding.active) | same |
| Reminder card in the corner: OK watches it, Back puts it away (only when no picker/notifications/update window) | MainActivity.kt: Main (reminderKey) | same |
| Match alert toast also takes remote keys (only when no picker/notifications/update window) | MainActivity.kt: Main (alertKey) | same |
| Card menu host, reminder card, alert toast and replay card are drawn above all pages | MainActivity.kt: Main | same |
| While an update the user asked for in Settings runs, a small pill bottom-right says "Updating catalog… N%"; background updates show nothing | MainActivity.kt: SyncBadge | same |

### Update prompt
| Feature | Where | Port |
| --- | --- | --- |
| A new version opens a centred window (560 dp wide, 24 dp corners, 32 dp padding) with the logo, "BoschTV X is here", release notes (max 6 lines) and "Your login, progress and list are kept." over a dark scrim (80%) | MainActivity.kt: UpdatePrompt | android-only: sideloaded APK updater; web TV apps update through the TV's store |
| Buttons "Update now" (primary, takes focus after 80 ms) and "Later" | MainActivity.kt: UpdatePrompt | android-only: see above |
| While downloading it shows "BoschTV X is downloading", a 6 dp progress bar and "Android will then ask whether to install it." | MainActivity.kt: UpdatePrompt | android-only: see above |
| The window only appears in the first 45 s after the app opens, while still on Home with no page open; later it is only the dot on Settings | MainActivity.kt: Main (promptAllowed) | android-only: see above |
| "Later" (or Back) hides that version for a day and for the rest of the session | MainActivity.kt: Main (later, snoozeUpdate) | android-only: see above |

### Hero (Home.kt)
| Feature | Where | Port |
| --- | --- | --- |
| Full-screen backdrop area top right (66% width, 66.5% height) with the focused tile's backdrop (poster if no backdrop) | Home.kt: Hero | same |
| The backdrop picture crossfades over 350 ms when the title changes; it drifts slowly (see HeroArt) | Home.kt: Hero, HeroArt.kt | same |
| The text follows focus at once but the big picture waits 280 ms after focus changes, so fast scrolling stays smooth (no wait for the very first title) | Home.kt: Hero (delay(280)) | same |
| The page background takes the colour of the picture (kept dark) and fades into it on the left and bottom edges of the picture | Home.kt: Hero, rememberTint | same |
| When no tile has been focused yet, the hero shows the first card of the first non-empty row | Home.kt: HomeScreen (FocusedHero fallback) | same |
| Hero text column (left, 50% width): eyebrow, title (or the title logo image), meta line, description | Home.kt: Hero | same |
| Eyebrow: "new" badge text if any, then "IN CINEMA" if flagged cinema and from this or last year, otherwise the service name in capitals (when not in a service scope), then the kind (MOVIE/SERIES) in capitals, joined by " · " | Home.kt: Hero (eyebrow) | same |
| Title shown as the title's logo picture when one exists, otherwise as large text; a two-line title leaves less room for the description | Home.kt: Hero (TitleOrLogo) | same |
| Meta line: year, "★ rating" (one decimal, only if above 0), genres, label | Home.kt: Hero (MetaLine) | same |
| Description up to 3 lines (2 if the title takes two lines; 2/1 when compact) ending in an ellipsis | Home.kt: Hero | same |
| When the focused title changes, the text fades out in 120 ms and the new text fades in in 220 ms with its picture, never old title next to a new tile | Home.kt: Hero (textAlpha) | same |
| Opening a title page takes the hero text away at once; only the picture carries over | Home.kt: Hero (textShown = active) | same |
| Description, backdrop, logo and genres fetched later for the focused tile appear in place without waiting again | Home.kt: Hero (filled) | same |
| Compact mode (deep in the rows): text block moves from 84 dp to 26 dp from the top, the picture fade ends sooner (0.665 to 0.52), all in 250 ms; picture size stays | Home.kt: Hero (compact) | same |
| Preview: after resting on a title for 2.5 s, a muted-or-half-volume video starts inside the backdrop area, fades in over 500 ms on its first frame, and stops after 30 s back to artwork | Home.kt: Preview | player: second concurrent video surface over the page (or play a muted trailer); one stream at a time |
| Preview starts where you stopped watching (3 s before) if the profile is mid-way; otherwise 4 minutes in (past logos/openings) | Home.kt: Preview (INTRO_SKIP_MS) | player: seek on start |
| Preview is switched on/off and sound on/off in Settings (default both on); sound is 50% volume | Home.kt: Hero (prefs.previews), Preview | same |
| Preview is not started if the screen was left during the wait (no sound behind other apps), and stops at once on pause/leaving; the one player is reused between previews | Home.kt: Preview | player |
| Preview has no subtitles; black bars baked into the picture are detected from frames at 1.5/3.5/5 s and cropped out so the picture fills the area | Home.kt: Preview (letterbox) | player: needs reading video frames (may not be possible; CSS crop with a fixed zoom is the fallback) |
| Preview does not run while the page is not in front | Home.kt: HomeScreen (preview = active) | same |

### Home, Movies, Series pages
| Feature | Where | Port |
| --- | --- | --- |
| Home, Movies and Series are one screen with a kind filter (all / movies / series), optional service scope and kids mode | Home.kt: HomeScreen | same |
| Rows are shown in the lower 48.5% of the screen over the hero; when the bar is hidden (deep) the rows take 58.5% (animated 250 ms) | Home.kt: HomeScreen (share) | same |
| A page seen earlier comes up at once with its stored rows and is then replaced by fresh rows when built; no logo screen | Home.kt: HomeScreen (homeRows, homeCache) | storage |
| A page never seen shows its first row as soon as it is ready, the others join below; until then two rows of quiet grey tiles (after 200 ms) | Recommender.home (early), WaitingRows | same |
| Films, Series and every streaming service are made in the background once the page in front has its rows, one at a time, not while something plays; kept 20 hours | WarmPages | waits for the remote too |
| The first-ever load of the session shows a splash: the logo springs in (scale 0.6 to 1) and "boschtv" fades and slides in from the left | Home.kt: Splash | same |
| An empty result shows "Nothing here yet" text (nothing_yet) | Home.kt: HomeScreen | same |
| Rows are rebuilt when the catalog or the library (history, My List, thumbs) changes | Home.kt: HomeScreen (catalogVersion, libraryVersion) | same |
| After a rebuild, if the tile the remote was on is gone, focus goes to the first tile of the first row; if the remote was still on the stored page's first tile, it also moves to the fresh first tile | Home.kt: HomeScreen | same |
| First focus on entering the page is the first tile of the first row (60 ms after rows load) | Home.kt: HomeScreen (first) | same |
| Coming back into the rows (from the bar, a page, the player) lands on the tile you left from if it still exists, otherwise the first tile | Home.kt: HomeScreen (restore, holds) | same |
| Focus the remote leaves a row on is remembered per row, so coming back to that row lands on the same tile | Home.kt: HomeScreen (restore, onFocusId) | same |
| Moving focus onto a tile fetches description, picture and genres for it and the next 3, and loads their big pictures and logos into the image cache | Home.kt: HomeScreen (onFocus, prefetch) | same |
| The row below the screen and the one that just left above are kept ready (260 dp ahead/behind) | Home.kt: HomeScreen (rememberAheadListState) | same |
| OK on a tile opens its title page; in the "Continue watching" row OK plays right away | Home.kt: HomeScreen (onClick) | same |
| A row with "more" ends with a "See all" tile that opens the browse grid of up to 60 titles titled like the row | Home.kt: HomeScreen (onMore) | same |
| Services row: OK on a service sets the scope to it | Home.kt: HomeScreen (onService) | same |

### Home rows: which rows, in which order (see Library/Recommender; ranking is in another inventory)
| Feature | Where | Port |
| --- | --- | --- |
| Row order on Home (rows below are left out when they have too few titles, "min" in brackets): Continue watching (any; not for Kids) | Recommender.kt: home | same |
| then Top 10 movies this week and Top 10 series this week (need 5; only the matching one on Movies/Series; only titles the provider has; kids vs not separated; "on <service>" in a service scope) | Recommender.kt: home (top10-*) | same |
| then "Recommended for you" (needs 6), then the first "Because you watched/liked X" row (needs 6), then Film series (one row, high on Home and Movies) | Recommender.kt: home, recommended | same |
| then My List (not in a service scope or Kids), then "New and popular on <service>" (service scope only, needs 6) | Recommender.kt: home | same |
| then "Recently added movies" / "New movies on X" (not on the Series tab) and "New series" (not on the Movies tab; only this or last year) | Recommender.kt: home | same |
| then seasonal rows inside their dates: Sinterklaas (8 Nov to 5 Dec, Kids only), Christmas (15 Nov to 31 Dec), New Year's Eve (27 to 31 Dec), New Year (1 to 7 Jan), Valentine (7 to 15 Feb), 4 and 5 May (27 Apr to 5 May), summer movies (1 Jul to 31 Aug), Halloween (15 Oct to 1 Nov) | Recommender.kt: seasons | same |
| then the "Choose your streaming service" row of logo tiles (only on Home with no scope and no Kids, 2 or more services) | Recommender.kt: home (services) | same |
| then "Now in cinemas" (needs 4; not on Series, not in a scope or Kids), then "Popular right now" / "Popular on X" (needs 6), then "The best of <year>" | Recommender.kt: home | same |
| then the other two "Because you watched" rows (their choice changes day to day), then up to five "New and popular on <service>" rows for the services you use most (not in a scope or Kids) | Recommender.kt: home | same |
| then genre rows in the order of this profile's taste (nudged to thrillers late at night and family on weekend days), with a genre mix row (e.g. romantic comedy) after every third genre | Recommender.kt: home (genre-*, mix-*) | same |
| then "Watch again" (needs 4; not Kids), "Critically acclaimed", and Sport (not Kids) at the very end | Recommender.kt: home | same |
| A title already in view (first 7 tiles) in an earlier row moves back past the 7th tile in later ordinary rows; Continue watching, My List, Top 10 and logo rows keep their own order | Recommender.kt: spreadOut | same |
| Titles the profile thumbed down are left out of rows | Recommender.kt: home (disliked) | same |
| Kids profile: every row only holds children's titles; seasonal Sinterklaas appears only for Kids | Recommender.kt: home | same |

### Rows (CardRow, RingRow) - Components.kt
| Feature | Where | Port |
| --- | --- | --- |
| Each row has a title line (15 sp, bold, 26 dp high, 48 dp from the left edge) above its tiles | Components.kt: CardRow, ROW_TITLE_H, ROW_TITLE_SP | same |
| Tiles are 12 dp apart; the row starts 48 dp from the left edge and has 8 dp above and 10 dp below the tiles | Components.kt: CardRow, EDGE, ROW_PAD_TOP/BOTTOM | same |
| One fixed selection ring per row: the focused tile always sits at the left edge position (48 dp) and the tiles slide under the ring; the ring only moves along to the tile where the row cannot scroll any further (end of the row, or a short row) | Components.kt: RingRow | same |
| The ring is a 3 dp near-white outline with a 1.5 dp gap outside the tile, corner = tile corner + gap; it fades in over 120 ms when the row gets focus and out when it leaves | Components.kt: RingRow, RING_GAP, RING_W | same |
| When the ring moves along inside a short/ending row it takes 160 ms (fast-out-slow-in) | Components.kt: RingRow, RING_MOVE_MS | same |
| A tile that has slid out to the left of the ring fades into the page colour (gradient over the 40 dp left of the ring, only as tall as the tiles); there is no fade at the start of a row where no tile has slid out | Components.kt: RingRow (fade) | same |
| Rows slide a step in 180 ms (decelerating); while an arrow is held the step is 120 ms | Components.kt: SCROLL_MS, HOLD_SCROLL_MS, PivotSpec | same |
| Held left/right moves one tile every 150 ms at most (steps in between are dropped); held up/down one row every 220 ms | Components.kt: HOLD_STEP_MS, HOLD_ROW_MS | same |
| Vertical movement through Home rows keeps the focused row at one fixed height (row title height + 8 dp from the top of the rows area) so the page glides under a stationary selection | Components.kt: WithPivot, Home.kt (ROW_TITLE_H + ROW_PAD_TOP) | same |
| Rows with 8 or more tiles (5 or more for wide "Continue watching" rows) go round one way: past the last tile comes the first again; the first tile has nothing to its left (left from it does nothing); once you have gone round, left goes back across the seam | Components.kt: CardRow (loops), LOOP_ROUNDS | same |
| A row that leaves the list far off screen keeps its position with its scroll: coming back, the remote lands on the same tile it was on, not one further or on whichever tile is nearest | Components.kt: RingRowState.Saver | same |
| Ranked rows (Top 10) and the services row never loop; short rows never loop (no tile shows twice at once) | Components.kt: CardRow (loops) | same |
| Non-looping rows: left at the first tile and right at the last tile stay put (focus does not jump to something else on screen) | Components.kt: railEdge | same |
| Entering a row from above or below lands on the tile that row was last on (the first tile the first time), so the ring is never at an arbitrary neighbour | Components.kt: RingRow (enter), ringEntry | same |
| A row with 12 or more tiles and a "See all" action ends with a "See all" tile (same size as a poster, text "See all" on two lines, accent glow colour); OK opens the grid; in a looping row it is part of the cycle | Components.kt: CardRow (more) | same |
| The New badge is left off tiles in rows whose id starts with "new" or "svc" (the row says it already) | Components.kt: CardRow (showNew) | same |
| Pictures for the next 12 tiles of the focused row are fetched ahead; the 2 behind it are prepared too | Components.kt: FetchAhead, AHEAD | same |
| Rows keep 400 dp ahead and 270 dp behind (520 dp ahead for wide rows) built beside the screen | Components.kt: CardRow (rememberAheadListState) | same |
| Poster rows (default): the selected tile turns wide (16:9 key art, 315 dp) while the other tiles stay 118 x 177 dp posters; the ring follows the width; the wide picture shows only once decoded (until then the poster) | Components.kt: PosterCard (wideOnFocus), FOCUS_WIDE_W, Look default Tiles.WIDE_SELECTED | same |
| Wide tile content: TMDB key art; if none, a text-free backdrop with the title's logo laid bottom-left (55% width, 36% height, gradients dark at the bottom and left); if no wide picture at all, the poster | Components.kt: wideArtUrls, WideArt, KeyArt | same |
| Wide pictures of all tiles in a row (and 2 before, 8 after the ring) are looked up and decoded ahead so a tile is wide with its picture the moment the ring arrives | Components.kt: FetchAhead (widen) | same |
| A tile without a poster asks for one at once and shows it when it arrives; until then it shows a dark tile with the title (up to 3 lines, centred) | Components.kt: PosterCard, Art | same |
| Services row (logos): square 104 dp app-icon tiles with 27 dp corners, brand colour with the service name (2 lines, white) underneath the logo picture; OK picks that service; the row does not loop and does not show the sliding ring; focus ring around each tile (not fixed) | Components.kt: ServiceCard, CardRow (SERVICES) | same |
| Own service logo files (assets/icons) win over TMDB's official logos | Components.kt: serviceLogo | android-only: bundled assets folder (web equivalent: a static folder in the app package; the repo ships none) |

### Tiles
| Feature | Where | Port |
| --- | --- | --- |
| Poster tile: 118 x 177 dp, 14 dp corners; does not scale on focus (scale 1.0); picture cropped to fill | Components.kt: PosterCard, POSTER_W/H, CORNER | same |
| "New" badge on a poster: small accent-blue pill with white label text, top-left, 6 dp in, 4 dp corners (text from the title: e.g. new season) | Components.kt: PosterCard (newBadge) | same |
| Wide tile (Continue watching): 236 x 133 dp picture, title underneath (one line), then "New · <label>" line in muted text (the "New" word in light blue semi-bold), episode description up to 3 lines when given | Components.kt: WideCard, WIDE_W/H | same |
| Wide tile picture is the wide image, else backdrop, else poster (w500) | Components.kt: WideCard | same |
| Progress bar on a wide tile: 4 dp round bar floating 10 dp from the sides and 9 dp from the bottom on a black gradient (44 dp, up to 70% black); track 35% white, fill near-white, minimum shown 3%; no bar when not started | Components.kt: WideCard (progress) | same |
| A finished tile (progress 100%): the picture is dimmed (35% black) and a solid blue circle with a white tick (28 dp) sits top-right, with a dark rim. A seen episode that is being watched again keeps the tick, next to its bar and without the dimming | Components.kt: WideCard | same |
| Top 10 tile: a huge rank numeral (132 sp, 800 weight; 92 sp and tighter for 10) stands behind the left edge of the poster, bright white at the top fading out towards the bottom; the poster covers the numeral's right edge; tile is 118 + 64 dp wide | Components.kt: RankNumeral, RANK_INSET, RANK_W | same |
| Rank numeral is the position in the list (1 to 10) | Components.kt: CardRow (RankNumeral(i + 1)) | same |
| In ranked rows the ring goes round the poster only (not the numeral) | Components.kt: RingRow (inset) | same |
| Holding OK on a poster or wide tile opens the long-press card menu (see Card menu) | Components.kt: PosterCard, WideCard (CardMenu.open) | same |
| Plain Tile (used for buttons, logo, profile, etc.): focus makes the colour lighter (Surface to SurfaceHi), a 2.5 dp near-white border when it has a ring, scale 1.07 by default | Components.kt: Tile | same |
| Grid tiles carry their own 3 dp ring outside the picture (see Browse); the ring fades in over 120 ms | Components.kt: focusRing | same |
| Pill (small button): 32 dp high, 14 dp side padding, 14 dp corners, scale 1.03, focus turns it near-white with dark text and a blue glow (10 dp, 70%); selected = SurfaceHi fill; primary = accent blue fill | Components.kt: Pill, FocusGlow | same |
| Top-bar item (NavItem): 34 dp high, 14 dp side padding (9 dp for icon-only); icon 17 dp (20 dp when icon-only) and label 15 sp semi-bold, selected is bold white; unselected muted | Components.kt: NavItem | same |
| Selected tab shows a short blue underline (22 dp, or 14 dp for icon-only, 3 dp thick, 3 dp from bottom); the underline is hidden while the item has focus; the focused item is a near-white pill with dark content, scale 1.06 | Components.kt: NavItem | same |
| A 7 dp blue dot can sit beside a bar item (new season / unseen) | Components.kt: NavItem (dot) | same |
| Missing artwork shows the title as text on SurfaceHi | Components.kt: Art | same |
| Artwork asks TMDB for a width that fits the tile (w342 posters, w500 wide tiles, w780 wide key art, w300 logos, w92/w154/w300 service logos) rather than full size | Components.kt: sized, Art | same |
| MainButton (main labelled button, e.g. Play): 34 dp high, bold label, accent blue (or 14% white wash when not primary); focus turns it near-white with dark text and blue glow; scale 1.03 | Components.kt: MainButton | same |
| IconAction (round icon button beside the main one): 31 dp circle (36 dp plain in the player), scale 1.06 (1.12 in the player), label appears underneath only while focused; "active" fills it accent blue | Components.kt: IconAction | same |
| ChoiceRow (a line in a panel): 34 dp high (42 dp with a detail line), 10 dp corners, no scale; focus makes it near-white with dark text; a chosen row has a blue tick; an on/off row has a 32 x 18 dp switch; "opens" rows show a chevron; value shown as a small chip (max 150 dp) | Components.kt: ChoiceRow, PanelSwitch | same |
| PanelHeader / PanelSection: title 14 sp (2 lines max) with muted 11 sp subtitle and a thin line; sections are upper-case 10 sp headings with 1.2 sp letter spacing | Components.kt: PanelHeader, PanelSection | same |
| Floating panel frame: 28 dp from the screen edge, 22 dp corners, tinted glass gradient (74% to 82% opaque dark blue) with a faint top-left sheen and a bright rim (30% white fading to 6%); no blur, no shadow; Down past the last line does not leave the panel (focus is trapped) | Components.kt: floatingPanel, PANEL_ALPHA | same |
| MetaLine: parts shown 15 sp semi-bold in soft colour, separated by a 4 dp round dot with 8 dp gaps; blank parts left out | Components.kt: MetaLine | same |
| Duration text: "H h M min" from one hour on, otherwise "M min" | Components.kt: duration | same |

### Title logo, page colour and picture drift (HeroArt.kt)
| Feature | Where | Port |
| --- | --- | --- |
| The title shows as its logo picture (TMDB word mark, 64 dp high, up to 460 dp wide, bottom-left aligned, never scaled up beyond its size) when one exists, otherwise as text (max 2 lines) | HeroArt.kt: TitleOrLogo | same |
| While it is not yet known whether a logo exists, an empty 64 dp gap is shown for up to 0.9 s, then the text name; no flash of text swapped for a logo | HeroArt.kt: TitleOrLogo (LOGO_WAIT_MS) | same |
| A logo that is too dark to read on the dark background (average luminance below 0.18 of the visible pixels), or that fails to load, falls back to the text title | HeroArt.kt: tooDark | player: needs reading image pixels (canvas); can be done in a web app |
| A logo fades in over 200 ms | HeroArt.kt: TitleOrLogo | same |
| The page background is a dark tint of the current picture (vibrant, else dark vibrant, muted or dominant colour; saturation capped at 0.6, lightness fixed at 0.11) and changes smoothly over 600 ms from picture to picture | HeroArt.kt: rememberTint, darkTint | same |
| A picture seen before shows its tint at once without fading from the default colour | HeroArt.kt: rememberTint | same |
| Without a picture the tint is the default night blue | HeroArt.kt: rememberTint | same |
| The big picture is never quite still: after resting 0.7 s it grows very slowly from its top-right corner by 7% over 26 s, then stays; steps every 100 ms | HeroArt.kt: drift (DRIFT, DRIFT_MS, DRIFT_WAIT_MS) | same |
| The growth of a picture is remembered per picture (last 100) so the same picture on Home and on the title page is at the same size and one fades into the other without a jump | HeroArt.kt: drift | same |
| Browse-style pages (search, genres, See all, My List) have a vertical gradient background from the colour of the poster the remote is on (top) into the usual night blue (bottom) | HeroArt.kt: PageTint | same |

### Card menu (hold OK on a tile) - CardMenu.kt
| Feature | Where | Port |
| --- | --- | --- |
| Holding OK on a poster, wide or grid tile opens a floating panel on the right, over a 40% dark scrim; titled with the film/series title, subtitle "Movie · 2023" or "Series · 2023", with a list icon (series) or movie icon | CardMenu.kt: CardMenuHost, Notifications.kt: SidePanel | same |
| Panel is 360 dp wide (28 dp from the screen edge), lines 3 dp apart | Notifications.kt: SidePanel | same |
| Lines in order: Play (shows "where you are" label under it when the title has progress), More info, My List (a switch, on if on the list), "I like this" (switch), "Not for me" (switch), and "Remove from Continue watching" only for Continue watching tiles or titles with progress | CardMenu.kt: CardMenuHost | same |
| Play starts the title (resume) and closes the menu; More info opens the title page; both close the menu without giving focus back | CardMenu.kt | same |
| My List, like and not-for-me toggle at once and keep the menu open; like and not-for-me exclude each other (choosing one clears the other; choosing it again clears it) | CardMenu.kt | same |
| "Remove from Continue watching" hides the title from the row (history is not erased) and closes the menu | CardMenu.kt: removeFromContinue | same |
| The panel holds focus until the switch states are loaded, then focus goes to Play after 80 ms | Notifications.kt: SidePanel (ready) | same |
| The button that was held to open the menu does not press anything: the OK key release and key repeats are ignored until OK is pressed anew | Notifications.kt: SidePanel (armed) | same |
| Back closes the menu (on key release) and focus returns to the tile it came from after 60 ms | Notifications.kt, CardMenu.kt: close | same |
| Focus cannot leave the panel with any direction key | Notifications.kt: SidePanel (exit = Cancel) | same |
| Where Up/Down at the top/bottom of a panel wrap to the other end (only panels that pass top and last lines; the card menu does not) | Notifications.kt: SidePanel (around) | same |
| A panel line shows an icon (filled when on), the label, a chevron when it goes somewhere | CardMenu.kt: ChoiceRow | same |

### Glow and tint
| Feature | Where | Port |
| --- | --- | --- |
| Glow under the focused tile is OFF by default and no setting turns it on any more: nothing is drawn and no poster colours are computed (the code stays but is dead). Do not build it | Prefs.kt: Look(glow=false), GlowTint.enabled=false | same (omit) |
| Buttons (Pill, MainButton, IconAction on pages) still get a soft blue light (10 dp, 70% blue) when focused | Components.kt: FocusGlow | same |
| The tile look is "wide selected" (selected poster turns wide) by default; all-wide and plain-poster layouts are no longer user options | Prefs.kt: Look(tiles=WIDE_SELECTED) | same |

### Notifications panel (bell) - Notifications.kt, Notices.kt
| Feature | Where | Port |
| --- | --- | --- |
| The bell in the top bar opens the "Notifications" side panel (same frame as the card menu); the bell dot clears as soon as it opens | Notifications.kt: NotificationsPanel (markSeen) | same |
| Section "Enabled": one line per match with alerts on (a match switched on from two places shows once), titled with the match name and the channel and time underneath, a switch at the end; sorted by the soonest match; names stay once seen | Notifications.kt: NotificationsPanel | same |
| Explanation line "Match alerts: kick-off, goals, red cards and the end." above the match lines | Notifications.kt: alerts_what | same |
| Reminder lines (Reminder . channel . time) are also under Enabled, with a switch and a bedtime-style icon; sorted by start time | Notifications.kt: NotificationsPanel | same |
| OK on an Enabled line switches it off; what was on when the panel opened stays in the list (ticked or not) so a mistake is undone with the same OK | Notifications.kt: alertsAtOpen, remindersAtOpen | same |
| Nothing on: "Nothing switched on. Hold OK on a match or a show on the Live TV page for alerts or a reminder." | strings.xml: notifications_none_on | same |
| Section "Recent": what came in over the last 7 days (max 40, newest first): title, line and time ("20:15", "Yesterday 20:15", "Tue 20:15") | Notices.kt: keep; Notifications.kt: noticeTime | same |
| OK on a recent goal/card plays the clip again; on another one goes to its channel; the panel closes first; a line with no known channel does nothing and has no chevron | Notifications.kt: NotificationsPanel (onOpen) | same |
| Empty: "No notifications yet." | strings.xml: notifications_none | same |
| "Clear the list" line at the end of Recent empties it | Notifications.kt | same |
| First focus is the first line (first Enabled line, else first reminder, else first recent) | Notifications.kt: NotificationsPanel (first) | same |
| Notifications and reminders are only delivered while the app is open (alerts need the app running) | Notices.kt | platform: no work while closed; push notifications are not possible in a web TV app |

### Browse grids: Genres tab, My List, "See all", actor page - Browse.kt
| Feature | Where | Port |
| --- | --- | --- |
| One screen serves the Genres tab (with a filter rail), My List, "See all" from a row and an actor's page (these without a rail) | Browse.kt: BrowseScreen | same |
| Page background is the poster-colour gradient (PageTint) and changes as focus moves over posters; content starts 84 dp from the top (under the top bar) | Browse.kt: BrowseScreen, HeroArt.kt: PageTint | same |
| Heading (28 sp bold): with the rail, "<genres or mix> . <year> . <service>" (genres joined with " + "; "All genres" when none); without the rail, the row title ("My List", the row name) | Browse.kt: BrowseScreen | same |
| Next to the heading, the count in muted text: "N titles" ("1 title") once known | Browse.kt: n_titles | same |
| No results: "Nothing found with these choices." under the heading | Browse.kt: nothing_found_filter | same |
| Grid of posters 118 x 177 dp, columns as many as fit (adaptive), 12 dp across and 16 dp down, 22 dp above, 64 dp below, left padding 16 dp with the rail or 48 dp without | Browse.kt: LazyVerticalGrid | same |
| One selection ring for the whole grid that slides from the tile you leave to the tile you land on (160 ms, fast-out-slow-in) and stays on the tile while the grid scrolls; first appearance snaps; the ring fades in/out over 120 ms | Components.kt: RingHostBox, RingHost | same |
| Grid tiles do not grow; they are posters (no wide-on-focus in a grid) with the New badge | Browse.kt, Components.kt: PosterCard | same |
| Pages of 60 titles; the next page loads when focus is within the last 14 tiles; a short page ends the list | Browse.kt: PAGE, itemsIndexed | same |
| Fixed lists (My List, actor titles) show everything at once, no paging | Browse.kt: fixed | same |
| My List refreshes when the list changes (add/remove from a card menu) | MainActivity.kt: MyList | same |
| Opening a poster opens its title page; hold OK opens the card menu | Browse.kt: PosterCard | same |
| With the rail (Genres tab): focus starts on the first genre ("Action") after 150 ms | Browse.kt: firstFilter | same |
| Without a rail: focus goes to the first poster as soon as the titles exist (retries for up to 2 s); so Back is not the only thing that works | Browse.kt: firstCard | same |
| Filter rail 232 dp wide (left padding 48 dp): five collapsible filters, each a 48 dp header with an upper-case small name and the current choice; an up/down arrow shows open or closed; OK opens/closes it | Browse.kt: FilterHeader | same |
| Rail order: Type (Everything, Movies, Series), Sort (Newest, Highest rated, Year, A-Z), Year, Genres, Combinations | Browse.kt: BrowseScreen | same |
| Year choices: All years, this year, last year, the year before, "2020 - <three years ago>", 2010s, 2000s, 1990s, Older (up to 1989) | Browse.kt: yearChoices | same |
| Genres section is open when the page opens; the others start closed; only one section is open at a time | Browse.kt: open | same |
| Choosing a Type, Sort, Year or Combination closes its section and puts focus on its header; choosing Newest also puts the Dutch listing first | Browse.kt: pick | same |
| Genres are multi-choice: each OK adds or removes the genre (titles must have all chosen genres) and the section stays open; the header shows "N chosen" or "Everything" | Browse.kt: genres | same |
| Genre list shows every genre in the app's order (Action, Adventure, Comedy, Drama, Thriller, Crime, Romance, Science fiction, Fantasy, Horror, Mystery, Family, Kids, Animation, Anime, Documentary, History, War, Western, Music, Reality, Sport) | Browse.kt, Taxonomy.kt: Genre | same |
| Combinations: one of 11 ready-made pairs (e.g. Romantic comedy, Crime thriller) as a single choice; choosing the active pair clears it; the header shows the pair name or a dash | Browse.kt, Taxonomy.kt: Mix | same |
| Chosen options show as selected pills (filled) in their lists | Browse.kt: Pill selected | same |
| On the Genres tab, a service scope limits the grid; a Kids profile starts with only children's titles that the genre filters cannot undo | MainActivity.kt: Tab.GENRES | same |
| Back from a "See all" or actor page fades the page out and returns to the row it came from | MainActivity.kt | same |

### Search - Search.kt
| Feature | Where | Port |
| --- | --- | --- |
| Left 300 dp: an on-screen keyboard with the typed text above it (28 sp, or the hint in muted text while empty); right: results grid | Search.kt: SearchScreen, SearchKeyboard | same |
| Hint text "Search films, series and TV" (or "Search <service>" inside a service scope) | strings.xml: search_hint, search_in | same |
| Keyboard: 36 keys, A-Z then 1-0, 6 per row (6 rows), each 38 dp square, 4 dp gaps; focused key is near-white with dark letter; keys type upper-case letters but the query is case-insensitive | Search.kt: SearchKeyboard | same |
| Left on the first key of a row jumps to the last key of that row (wraps); Right on the last key goes on to the results grid (does not wrap) | Search.kt: rowEnds | same |
| Bottom row of four 59 x 38 dp keys: Speak (blue mic), Space, Delete (one character), Clear (everything) | Search.kt | same |
| Another alphabet (Persian, Arabic, Russian, Greek, Hebrew) is there only for who has that language among the languages of films and series, or a country that speaks it among the TV countries (not one for sport only). Then the bottom row starts with one more key that says what it switches to ("فا", "ABC"); with more alphabets it goes through them. Five keys: four of 38 dp, Clear 80 x 38 dp. The typed text stays, the digits are on every keyboard, and each profile gets the alphabet it last used | Alphabet.kt: offered, chosen; Search.kt: SearchKeyboard; Prefs.kt: keyboards | same |
| Persian, Arabic and Hebrew letters run from right to left (the first letter is at the right, and there the remote starts); the digits count from left to right | Alphabet.kt: rows, first | same |
| Speak starts the TV's own speech recognition (free-form, in the language of the alphabet on the keys; with A to Z the first content language without an alphabet of its own, prompt "What do you want to watch?") and puts the first result in the box | Search.kt: voice | platform: speech recognition / voice remote (webOS, Tizen and VIDAA each have different voice APIs; may be absent) |
| Opening the Search tab puts focus on the "A" key after 120 ms | Search.kt: firstKey | same |
| Returning focus into the keyboard goes to the key it was on, else "A" | Search.kt: focusRestorer | same |
| Results update as you type: nothing below 2 characters; after 180 ms (typing pauses) up to 60 titles matching the folded text (accents/case ignored), limited to the service scope; no genre exclusions (sport and kids titles are found) | Search.kt, Catalog.kt: search | same |
| Text in Persian, Arabic, Hebrew, Greek or Russian letters is matched on the title as the provider wrote it, with the spelling rules of 6-catalog-rules.md | Catalog.kt: search; SearchText.kt | same |
| Titles appear as a poster grid (118 x 177 dp) with the sliding ring, 28 dp from the keyboard; the page colour follows the poster in focus | Search.kt | same |
| Outside a service scope live TV is searched too (after 200 ms, 2 or more letters): a section "Channels" (number, logo, name, what is on now), then "On now", "Later", "Watch again" with up to 10 rows each, shown above the titles (they arrive after the films: while the remote is not in the results the list scrolls back to the top so "On now" shows, with the remote on a result it stays put); OK on a channel plays it live, OK on a programme opens its programme page | Search.kt: rememberLiveHits, liveRows; LiveSearch.kt | same |
| When both live results and titles are shown, a heading "Films and series" separates them | Search.kt | same |
| No results (2+ letters): "Nothing found for "<text>"." (in a service scope, or when live search also has none) | Search.kt: nothing_found_for | same |
| An assistant voice search ("search for X on BoschTV") fills X into the box and shows results straight away | MainActivity.kt: searchFor | platform: voice assistant deep link |
| Inside a service scope the search is limited to that service and skips live TV | Search.kt: service | same |

### First load, empty and loading states
| Feature | Where | Port |
| --- | --- | --- |
| Very first start with no catalog: a catalog-progress screen replaces the app until titles exist | MainActivity.kt: Root (CatalogProgress) | same |
| Home before the first rows exist in the session: centred logo splash; a page switched to later shows its rows at once, or grey tiles in their places until the first are ready | Home.kt: Splash | same |
| Home with no titles: "Nothing found yet. Update the catalog in Settings." | Home.kt, strings.xml: nothing_yet | same |
| A row with too few titles is left out entirely, not shown empty | Recommender.kt: add(min) | same |
| A tile still waiting for its picture shows a dark tile with the title; a missing wide picture falls back to the poster | Components.kt: Art, KeyArt | same |
| Hero text is blank until a title is focused; the first title of the first row fills the hero before any focus | Home.kt: HomeScreen | same |

### Focus map
| Screen | Focus starts | Left | Right | Up | Down |
| --- | --- | --- | --- | --- | --- |
| Whole app / Home, Movies, Series | First tile of the first row (60 ms after rows load); tile left from when coming back | At the first tile of a non-looping row: stays; looping row: first tile stays, further in it goes round; wide-"continue" same | Last tile of a non-looping row (and the services row): stays; looping rows have no end | From the first row: to the top bar's item of the current tab (bar is shown again); from other rows: to the row above (remembered tile) | To the next row, landing on that row's remembered tile (or its first) |
| Top bar | The item of the current tab (when coming up from the page) | First item (logo) wraps to the profile picture | Profile picture wraps to the logo | Nothing (top of screen) | Back into the page content (last tile or the first) |
| Genres tab (rail) | First genre in the rail | Rail: stays; grid first column: to the rail | Rail: to the grid; grid: stays at the last column | Rail first header: top bar; grid first row: top bar | Rail: next header or option; grid: next row, loading more near the end |
| My List / See all / actor page (no rail) | First poster | First column stays | Last column stays | First row: top bar (My List, tab) or nothing on a layer page (the bar is hidden under layers) | Next grid row |
| Search | "A" key | First key of a row wraps to last key of the row | Last key of a row: results grid | Keyboard top row: top bar | Down through rows; bottom row of four keys has nothing below |
| Search results | First result is reached from the keyboard's right edge | First column: back to the keyboard | Stays | First row: top bar | Next row |
| Scope picker (logo) | Current scope's tile | Stays within the grid | Stays within the grid | Stays in the panel (focus trapped) | Stays in the panel |
| Notifications panel / card menu | First line (after 80 ms) | Trapped in panel | Trapped | Previous line; at the first line stays | Next line; at the last line stays |
| Update window | "Update now" | Between the two buttons | Between the two buttons | Trapped | Trapped |
| Title page layer, programme page layer | See other inventories; Back fades it out and returns focus to the tile on the page below | | | | |

### Look and feel constants
- CORNER = 14 dp (Components.kt:94): corner radius of tiles, buttons, pills
- EDGE = 48 dp (Components.kt:113): screen side margin for rows, bar, hero text, grids
- SCROLL_MS = 180 (Components.kt:98): one list step, decelerating (linear-out-slow-in)
- HOLD_SCROLL_MS = 120 (Components.kt:100): one list step while an arrow is held
- HOLD_STEP_MS = 150 (Components.kt:105): minimum time between held left/right steps
- HOLD_ROW_MS = 220 (Components.kt:106): minimum time between held up/down steps
- POSTER_W x POSTER_H = 118 x 177 dp (Components.kt:559-560): poster tile
- FOCUS_WIDE_W = 315 dp (Components.kt:562): selected tile in a poster row (16:9 at the poster's height)
- WIDE_W x WIDE_H = 236 x 133 dp (Components.kt:741-742): Continue watching tile
- RANK_INSET = 64 dp (Components.kt:722): room for the Top 10 numeral left of its poster; tile width 182 dp
- Rank numeral = 132 sp (92 sp for 10), weight 800, vertical gradient white 100% - 80% (55%) - 12% (Components.kt: RankNumeral)
- ROW_TITLE_H = 26 dp (Components.kt:834), ROW_TITLE_SP = 15 sp (836): row title
- ROW_PAD_TOP = 8 dp, ROW_PAD_BOTTOM = 10 dp (Components.kt:838-839): room around tiles in a row
- Gap between tiles = 12 dp (Components.kt: CardRow, grids)
- RING_GAP = 1.5 dp, RING_W = 3 dp (Components.kt:841-842): selection ring outside the tile; colour Ink.Text
- RING_MOVE_MS = 160 (Components.kt:942): ring moves along inside a row or grid, fast-out-slow-in
- Ring fade = 120 ms (Components.kt: RingRow, focusRing, RingHostBox)
- Row fade left of the ring = 40 dp (EDGE - 8) wide, 90% page colour to clear (Components.kt: RingRow)
- AHEAD = 12 tiles (Components.kt:1195): pictures fetched ahead in a row
- LOOP_ROUNDS = 2000 (Components.kt:1207): how often an endless row repeats (any large number works on the web; use modulo)
- Looping threshold = 8 tiles (5 for wide rows) (Components.kt: CardRow)
- "See all" tile appears from 12 tiles (Components.kt: CardRow)
- Ahead/behind build window = 400/270 dp (520 dp ahead for wide rows) in rows; 260/260 dp for the home list (Components.kt, Home.kt)
- PANEL_ALPHA = 0.74 (Components.kt:1291): glass panel tint; second colour +0.08; panel radius 22 dp, outside margin 28 dp, rim 1 dp white 30%-6%; panel widths 360 dp (side panels)
- Panel colours = #15153C and #0A0A22 (Components.kt: floatingPanel)
- Scrim behind side panels = Ink.Bg at 40% (Notifications.kt: SidePanel); scope picker 78%; update window 80%
- LAYER_FADE_IN = 260 ms, LAYER_FADE_OUT = 180 ms, TAB_FADE = 180 ms (MainActivity.kt:137-139)
- Layer reveal delay before the page below is dropped = 300 ms (MainActivity.kt: Main)
- Back-again toast = 3000 ms visible (MainActivity.kt: closing); toast background Ink.SurfaceHi at 96%, 18 x 10 dp padding, 36 dp above the bottom, title-medium text
- Update prompt window delay = 45 000 ms (MainActivity.kt: promptAllowed)
- Top bar: height of shade 104 dp, side margin 48 dp, top 20 dp, item gap 4 dp, item height 34 dp, logo button 48 dp (MainActivity.kt: TopBar, ScopeButton); shade = black 60% / 30% / clear
- NavItem focus scale 1.06, Pill scale 1.03, MainButton scale 1.03, IconAction 1.06 (page) / 1.12 (player), logo button 1.05, FilterHeader 1.04 (Components.kt, Browse.kt)
- Hero picture area = 66% wide x 66.5% tall, top right; picture fade ends at 0.665 (0.52 compact); text column 50% wide, left 48 dp, top 84 dp (26 dp compact); rows area 48.5% of height (58.5% when deep) (Home.kt: Hero, HomeScreen)
- Hero timings: picture waits 280 ms after focus change; backdrop crossfade 350 ms; text fade-in 220 ms, fade-out 120 ms; compact change 250 ms (Home.kt: Hero)
- Hero text sizes: eyebrow label-small 11 sp bold 1 sp spacing in AccentSoft; title display-medium 34 sp weight 800; meta 15 sp; description 15 sp / 22 sp line in Ink.Soft, max 3 lines (Home.kt, Theme.kt)
- LOGO_H = 64 dp (HeroArt.kt:37): title logo height, max width 460 dp; LOGO_WAIT_MS = 900 (39); luminance threshold 0.18
- DRIFT = 0.07, DRIFT_MS = 26 000, DRIFT_WAIT_MS = 700, DRIFT_STEP_MS = 100 (HeroArt.kt:136-139): slow zoom of the big picture, origin top-right
- Page tint: saturation max 0.6, lightness 0.11, change over 600 ms (HeroArt.kt: darkTint, rememberTint)
- Preview: starts after 2500 ms of rest, plays 30 s, resumes 3 s before saved position or starts at 240 000 ms (INTRO_SKIP_MS Home.kt:288), volume 0.5, fades in 500 ms; letterbox probes at 1.5/3.5/5 s, max crop 20%
- PAGE = 60 (Browse.kt:47): titles per page in a grid; next page when within the last 14 tiles
- Search: min 2 characters, 180 ms title delay, 200 ms live delay, max 60 titles, 10 live rows per section, keyboard 38 dp keys, 300 dp keyboard column (Search.kt)
- Colours (Theme.kt:18-26): Bg #0A0A24, Surface #15143F, SurfaceHi #1F1E5A, Line #2A2960, Accent #2979FF, AccentSoft #7FB0FF, Text #F2F5FC, Soft #C3C8E0, Muted #9096B5
- Font: Geist (weights 400-800). Sizes (Theme.kt:38-48): displayLarge 44/800 -1.2 spacing, displayMedium 34/800 -0.8, headlineLarge 28/700, headlineMedium 22/700, titleLarge 17/700, titleMedium 15/600, bodyLarge 15/400 (22 line), bodyMedium 13/400 (18 line), labelLarge 14/600, labelMedium 12/600 (0.8 spacing), labelSmall 11/700 (1.0 spacing)
- Wash (non-primary button fill) = white 14% (Components.kt: Wash); focus glow = Accent 70%, 10 dp (6 dp pressed)
- Wide tile progress: bar 4 dp, 10 dp side padding, 9 dp bottom, track white 35%, min fill 3%; finished: 35% black dim + 28 dp blue tick circle (Components.kt: WideCard)
- New badge: Accent fill, 4 dp corners, label-small white, 6 dp x 2 dp padding, 6 dp from the corner (Components.kt: PosterCard)
- Splash: logo 84 dp wide scales 0.6 to 1 (spring damping 0.55, stiffness 180), wordmark "boschtv" displayLarge fades in over 500 ms after 150 ms, slides 24 px (Home.kt: Splash)
