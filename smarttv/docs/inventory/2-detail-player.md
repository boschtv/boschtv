## Detail page and film/series player

### Detail page (ui/Detail.kt)
| Feature | Where | Port |
| --- | --- | --- |
| Nothing is painted until the title is read from the local catalog (a moment); then the page fades in over the previous one | Detail.kt: DetailScreen (t == null return) | same |
| Page background is a tint taken from the backdrop (or poster) colour; the backdrop fills the top-right 66% width x 66.5% height, aligned top, cropped, with a slow drift animation | Detail.kt: rememberTint, AsyncImage .drift | same |
| Backdrop fades into the background on the left (stops 0, 0.32 solid; 0.62 at 35%; 1 clear) and at the bottom (from 0.3 clear to 0.66 solid) | Detail.kt: pictureFades | same |
| Header never scrolls; only the lists underneath scroll | Detail.kt: Column header + LazyColumn | same |
| Header is full height (304 dp, 344 dp when the title wraps to 2+ lines) while focus is on its buttons; collapses to 134 dp (174 dp for a 2-line title) once focus moves down into seasons/episodes; going back up expands it again (animated) | Detail.kt: headerHeight | same |
| Header text column is 52% of the width, starts 48 dp from the left, 40 dp from the top, 6 dp gaps | Detail.kt | same |
| Eyebrow line above the title in small accent-soft caps: "NEW SEASON" or "NEW EPISODES" (only if unwatched new episodes exist), then MOVIE or SERIES, then up to 2 service names, joined with " · " | Detail.kt: eyebrow | same |
| Title shows as the title logo image when one exists, otherwise as large text (displayMedium); the header grows if the text takes two lines | Detail.kt: TitleOrLogo, titleLines | same |
| Meta line: year, length, "N seasons", "★ 7.4" rating (only if above 0), genres, each only when known | Detail.kt: MetaLine | same |
| A film's length comes from the file, TMDB runtime, or the length the player last saw, in that order | Detail.kt: filmLength | same |
| Plot (up to 3 lines, ellipsis, fixed 66 dp box) uses the viewer's-language plot first, then the provider's, then TMDB's; while loading it is blank; if none: "No description available." | Detail.kt | same |
| "With <actors>" line, one line, ellipsis, muted | Detail.kt: with_cast | same |
| Button row opens on Play (focus requested 80 ms after the page opens, first load only); buttons are 12 dp apart and may run wider than the text column | Detail.kt: LaunchedEffect, Row | same |
| Coming up from the rows below always lands on the first button (Play/Continue), not the button above the tile; moving left/right inside the row is normal | Detail.kt: buttonsHadFocus | same |
| Film, nothing watched: main button "Play" with a play icon | Detail.kt | same |
| Film, partly watched: main button "Continue · 42 min left" and a round "Start over" icon button next to it (restarts at 0) | Detail.kt: continue_left, from_start | same |
| A film counts as partly watched only when it is not finished and the position is above 0 | Detail.kt | same |
| Film with other versions: one extra grey button per extra version after the first, labelled by version token (original, English, dubbed, other, or a quality name like 4K, Dolby Vision, HEVC); OK plays that exact stream. A copy in another language gets a button only when it sounds different (6-catalog-rules.md); the rest is in the player's version list | Detail.kt: catalog.versions, versionLabel | same |
| Series main button text: "Loading…" while fetching and no resume point yet; "Continue S2 E5" when part-way through an episode; "Next: S2 E6" when you have history but the last episode is done; "Play · S1 E1" when nothing was watched; "Start over" with the round arrow when every episode is seen (it plays the first one) | Detail.kt | same |
| Series with no episodes and loading finished: the button says "Play" and OK retries the fetch instead of playing | Detail.kt: attempt++ | same |
| Series with other listings (4K etc): one grey toggle button per extra listing; the active one shows a check icon; OK turns it on or off for the whole series (Play, every episode and next episodes use it); the choice is remembered per series | Detail.kt: Playback.Quality.choose | storage |
| Series with no stored 4K choice: the sharpest listing this TV shows is on by itself; turning it off sticks as "regular" | Detail.kt: Playback.sharpest, Quality.REGULAR | same |
| Trailer round button (movie icon, caption "Trailer") appears only when a trailer id exists (provider or TMDB official trailer); it is checked after the page loads | Detail.kt: trailer | player: YouTube or HLS/MP4 trailer playback |
| My List round button toggles: bookmark-add icon with caption "My List", becomes bookmark-added with caption "In My List" | Detail.kt: toggleList | storage |
| A series has a round check button "Mark as watched" after My List (filled when every episode is seen). It opens a panel on the right: "All seasons" first when there is more than one, then each season, with a switch and "3 of 8 watched" or the number of episodes. Switching off what was switched on there brings back how it was | WatchedPanel.kt, WatchedSeasons.kt, Library.kt: markWatched, putBack | storage |
| Like (thumb up, caption "I like this") and dislike (thumb down, caption "Not for me") round buttons; each toggles off when pressed again; the active one is filled in accent colour | Detail.kt: rate | storage |
| Round icon buttons show their caption under the circle only while the remote is on them | Components.kt: IconAction | same |
| Down from the buttons goes to the seasons row (series) or episodes/cast/similar; Up from the top row of the list goes back to Play | Detail.kt: onPreviewKeyEvent DirectionUp | same |
| Series with episodes: a tab row of seasons ("Season 1 · 2001" with the year when known); the open season has a line under it, white only where the remote is; a dot marks a season with unwatched new episodes | Detail.kt: seasonLabel, NavItem dot | same |
| Page opens on the right season: if nothing is watched and a new season arrived, that one; otherwise, with every episode seen, the last season; otherwise the season of the resume episode; otherwise the first season | Detail.kt: LaunchedEffect season | same |
| A season you picked with the remote stays; until you pick, the page follows the episode list as it loads | Detail.kt: seasonPicked | same |
| More than 6 seasons: an "All seasons" tab comes first; OK opens a side panel list of seasons; the tab row goes round (Left on the first tab reaches the last, Right on the last reaches the first) | Detail.kt: many, around() | same |
| Season list panel: titled "N seasons", one row per season ("Season 5") with "2001 · 12 episodes" detail; the open season is marked and takes focus; Up on the first goes to the last; choosing closes the panel and puts the remote on that season tab | Detail.kt: SidePanel, ChoiceRow | same |
| Episode row: wide tiles (236 dp wide) with the episode picture (falls back to the series backdrop), "5. Name" title, length, "· watched" label, plot description, a progress bar for part-watched (full for finished), NEW mark when the episode is new and unwatched | Detail.kt: WideCard | same |
| Episode tiles slide under a fixed focus ring like Home rows; no wrap-around | Detail.kt: RingRow loops=false | same |
| OK on an episode plays that episode | Detail.kt: Playback.title episodeId | same |
| The episode row starts at the episode you are at (the last one when all are seen), however the page was opened; coming down from the buttons lands on it. Opened from Continue watching the remote starts there | Detail.kt: rowPut, atEpisode, episodeFocus | same |
| Coming back from the player (page resumes): the remote returns to the watched episode (when opened from Continue watching) or to the Play button | Detail.kt: ON_RESUME | same |
| Series whose episodes did not load: text "The episodes couldn't be loaded. Press Play to try again." | Detail.kt: episodes_failed | same |
| Cast round button (people icon, caption "Cast"), films and series, only with TMDB and a title TMDB knows: pressed, TMDB is asked who is in it (not before) and a cast row comes first in the list, right under the buttons, the list going to the top with it; pressed again the row goes; the button is filled in accent colour while on; off on every page; TMDB knows no one: "No cast known for this title." in its place | Detail.kt: showCast, trends.knowsCast | same |
| Cast row: round 76 dp photos with name and role under, 14 dp apart; OK opens a browse page of titles with that person | Detail.kt: cast | same |
| "More like this" row appears only when at least 5 similar titles exist; recommendations come from the local recommender | Detail.kt: similar | same |
| TMDB lookup fills in plot, genres and picture in the viewer's language when the provider's text was English only | Detail.kt: trends.lookUpOne | same |
| Back from the detail page leaves it (no extra step on this page) | Detail.kt (no BackHandler) | same |

### Starting playback: which file, where, retries, stalls (PlayerActivity.kt, Playback.kt)
| Feature | Where | Port |
| --- | --- | --- |
| Playing a film opens the player on the title's backdrop (or poster) with its title logo in front of black until the first video frame is drawn | PlayerActivity.kt: load, ui.image, ui.curtain, onRenderedFirstFrame | player: first-frame event |
| A film starts at the saved position; at 0 when "Start over" was chosen or when it was finished | PlayerActivity.kt: load (restart / saved?.finished) | same |
| A series starts on the episode asked for (tile OK), or on the resume point (Play button); with no resume point the player closes | PlayerActivity.kt: load | same |
| A series with no episode list loaded fetches it fresh before starting | PlayerActivity.kt: catalog.detail(maxAgeMs=0) | same |
| An episode starts at its saved position, or at 0 if restart or finished | PlayerActivity.kt: load | same |
| Film file choice: the stream passed in (a version button) > the version watched last time (if the provider still has it) > the sharpest version this TV shows > the title's own file | PlayerActivity.kt: load | same |
| "Sharpest first": a 4K version is only used on a screen of 3000+ px; Dolby Vision only on a 4K screen whose display and decoder both support Dolby Vision; same language and same subtitles as the regular one | Playback.kt: Screen, sharpest, startVersion | player: display resolution and Dolby Vision support query |
| A remembered choice per title (regular, or a given listing) overrides the automatic sharpest pick; choosing "regular" sticks; a stored listing that no longer exists falls back to the automatic pick | Playback.kt: startVersion, Quality | storage |
| A series plays from the chosen listing for every episode: Play, episode tiles, Continue watching and next episode | PlayerActivity.kt: startEpisode (chosen) | same |
| When the chosen listing lacks an episode, the series' own file plays and a notice says "This episode is not there in that quality: playing the regular one" (not shown for the automatic pick) | PlayerActivity.kt: startEpisode, choice_missing | same |
| An automatic sharper file is checked for subtitles in your language once its tracks are read; if missing, it waits 4 s for late track names, then tries saved/online subtitles that fit, else goes back to the regular file at the same moment with the notice "The sharper version has no subtitles in your language: playing the regular one" | PlayerActivity.kt: checkSubtitles, SETTLE_MS | player: read track list with languages |
| Going back to regular for missing subtitles is remembered for that title (unless only today's online downloads ran out, then it tries the sharper one again next time) | PlayerActivity.kt: toRegular remember | storage |
| An automatic sharper film or episode that errors before showing a picture goes back to the regular file and is remembered as regular | PlayerActivity.kt: onPlayerError (unproven) | player: error event |
| A lighter copy that fails before its first picture goes back to the file before, and is never offered again for this episode (and not for later episodes if it was the chosen listing) | PlayerActivity.kt: onPlayerError | same |
| Playback error: retry up to 3 times, waiting 1.2 s, 2.4 s, 3.6 s, each time prepare again at the same position and play | PlayerActivity.kt: onPlayerError retries | player: error event, re-prepare |
| After 3 failed retries an error text shows: "Can't play this. Check your connection or try another version." Retries reset when playback reaches ready | PlayerActivity.kt: play_failed | same |
| Stall rule for episodes: loading in the middle of playing 3 times within 120 s, or one load longer than 20 s, moves the episode to a lighter copy (another of the provider's listings) at the same moment, with the notice "Lighter version" | PlayerActivity.kt: stalled, lighter, STALLS_TOO_MANY, STALL_WINDOW_MS, STALL_TOO_LONG_MS | player: buffering state events |
| Loading after a seek does not count as a stall | PlayerActivity.kt: onPositionDiscontinuity | player: seek vs buffering events |
| No lighter copy left: notice "Provider is slow" once | PlayerActivity.kt: lighter, slow_provider | same |
| The lighter copy is kept for later episodes of that season for 30 minutes, then the best copy is tried again | PlayerActivity.kt: LIGHTER_FOR_MS, Playback.lighter | same |
| Film stall rule (automatic sharper film only): same 3 stalls or 20 s load sends it back to the regular file with "Lighter version" | PlayerActivity.kt: stalled filmSharp | same |
| Choosing a lighter copy picks the lowest-bitrate untried copy | Copies.kt: lighter | same |
| A notice (short line over the picture) disappears after 8 s | PlayerActivity.kt: notice | same |
| Screen stays on while playing or buffering; when paused the TV's own screensaver can start | Playback.kt: keepScreenOnWhilePlaying | platform: keep-screen-on / screensaver control |
| The player is released and holds no connection when the screen is not shown; it never reconnects by itself when off screen (one-stream line); returning plays on only if it was playing when left | PlayerActivity.kt: released, onScreen, wasPlaying | platform: app visibility/suspend events |
| Position is saved every 10 s (every 20th 500 ms tick) while playing, and on leaving and at the end | PlayerActivity.kt: tick % 20 | storage |
| A voice assistant or the TV can pause and play the player (media session with title and subtitle) | PlayerActivity.kt: MediaSession | platform: media session / voice control |
| Moving to another version (film file or series listing) from the panel restarts at the same moment | PlayerActivity.kt: showVersions select | player: switch source and seek |
| Version list in the panel shows per version: its name, then a detail line (resolution, codec, HDR, bitrate) read from the provider; the playing one is read from the player's own video format; the part already in the name is left out | PlayerActivity.kt: showVersions, fileLine | same |
| Each file is buffered ahead: starts after 1.5 s of picture, resumes after a stall at 4 s, keeps 30 s minimum and up to 3 minutes ahead | Playback.kt: DefaultLoadControl | player: buffering policy |
| Connection timeouts 12 s connect, 20 s read; retries every 0.9 s at most, up to 12 times, so a one-stream provider that still counts the old connection after a skip is retried quickly | Playback.kt: patient, http | player: network retry policy |
| Streams are sent a fixed app User-Agent; cross-protocol redirects (http to https) are followed | Playback.kt: http | platform: custom request headers |
| MPEG-TS files without clean keyframes play (non-IDR keyframes allowed) and constant-bitrate files can be seeked | Playback.kt: extractors | player: TS and MKV/MP4 container support |
| Dolby (AC-3, E-AC-3) and DTS pass through to the TV when it can; otherwise the app decodes them so Bluetooth headphones and Chromecast have sound | Playback.kt: renderers | player: AC3/EAC3/DTS decode |
| Playing a title opens the player with a fade in over the page | Playback.kt: fade | same |
| .m3u8 URLs are recognised as HLS | Playback.kt: item | player: HLS |
| Video decode stays on the box's own decoders; no software video fallback (except emulator) | Playback.kt: renderers | player: hardware decode |


### Controls overlay and remote keys (PlayerActivity.kt: VodScreen, dispatchKeyEvent)
| Feature | Where | Port |
| --- | --- | --- |
| Video is full screen on black; the player draws no controls of its own | PlayerActivity.kt: VodScreen, PlayerView useController=false | same |
| Controls are shown on opening and after every start/skip/switch; they fade in and out | PlayerActivity.kt: start, show, AnimatedVisibility | same |
| Controls hide by themselves 4.5 s after the last key, but only while playing, with no panel open and not mid-skip; paused controls stay | PlayerActivity.kt: tick loop (4500) | same |
| Top-left: title logo (or title text, one line) and under it the subtitle line: "S2 · E5 · Episode name" for a series, the year for a film; width 70%, 48 dp from the left, 36 dp from the top | PlayerActivity.kt: VodScreen, startEpisode | same |
| While paused (not buffering, no error) the plot shows under the title, up to 3 lines | PlayerActivity.kt: ui.plot | same |
| Dark gradients over the picture while controls show: top 60% black fading to clear at 25%, bottom clear from 60% to 90% black | PlayerActivity.kt: Brush.verticalGradient | same |
| Bottom block: time bar row on top, then a row of buttons; 48 dp side padding, 32 dp bottom, 14 dp apart | PlayerActivity.kt: VodScreen | same |
| Time bar row: round Play/Pause button (40 dp), elapsed time, the bar, "-remaining" time | PlayerActivity.kt: SeekBar | same |
| Button row below the bar, left to right: Start over, Next episode (only if there is a next), Episodes (series only), Subtitles and audio (only if there are subtitles, more than one audio track, or more than one version), Speed (shows "1×"/"1.5×" as the button face) | PlayerActivity.kt: VodScreen | same |
| The Subtitles button is named "Subtitles and audio", or "Subtitles, audio and version" when the title has more than one version | PlayerActivity.kt: subs_audio(_version) | same |
| Buttons are plain icons (36 dp) without a disc until focused; the focused one turns white and shows its name under it | Components.kt: IconAction plain | same |
| Controls shown: the remote starts on Play/Pause (after 80 ms); after a skip it starts on the time bar instead; during an intro/recap the skip button takes it | PlayerActivity.kt: LaunchedEffect seekFocus/playFocus/floatFocus | same |
| Down from Play/Pause or from the time bar goes to the first button (Start over), not the one under the middle | PlayerActivity.kt: focusProperties down | same |
| Start over seeks to 0 and plays | PlayerActivity.kt: restart | same |
| Episodes button closes the player and lands on the series page (episode list) | PlayerActivity.kt: onClose | same |
| OK on Play/Pause toggles pause and keeps the controls up | PlayerActivity.kt: toggle | same |
| Controls hidden, press OK: toggles play/pause (and shows controls) | PlayerActivity.kt: dispatchKeyEvent | same |
| Controls hidden, press Left/Right: starts skipping at once (controls come up, bar shows the target) | PlayerActivity.kt: dispatchKeyEvent | same |
| Controls hidden, press Up/Down: only brings the controls up | PlayerActivity.kt: dispatchKeyEvent | same |
| Controls shown, Left/Right on the time bar: skips like above; elsewhere they move between buttons | PlayerActivity.kt: SeekBar onKeyEvent | same |
| Skipping: each press moves the target 10 s; fast presses (within 450 ms of each other) or holding speed it up: under 4 steps 10 s, 4-9 steps 30 s, 10-19 steps 60 s, 20+ steps 3 min; target stays within 0 and 3 s before the end | PlayerActivity.kt: scrub | same |
| While skipping, the bar and clock move at once; a big target time and a "+0:30"/"−1:00" difference show above the bar (difference in accent colour); the button row hides while skipping | PlayerActivity.kt: SeekBar, scrubTo | same |
| The video jumps only once: 0.9 s after the last press, or on OK; then it plays (also if it was paused) | PlayerActivity.kt: commitScrub, delay(900) | player: seek |
| No thumbnail preview while seeking: only time and difference | PlayerActivity.kt: SeekBar | same |
| After a jump the remote stays on the time bar and Left/Right keep skipping (step pace restarts) until Up or Down moves to the buttons; OK during that toggles play/pause | PlayerActivity.kt: ui.seeking | same |
| OK while a skip target is pending applies it now | PlayerActivity.kt: commitScrub | same |
| Back while a skip target is pending cancels it (stay where you are) | PlayerActivity.kt: cancelScrub | same |
| Time bar: thin (4 dp, accent fill on a faint track) normally; thick (8 dp, white fill, white round knob 18 dp) while it has the remote or while skipping | PlayerActivity.kt: SeekBar | same |
| After a jump, if no frame is drawn within 5 s (8 s more if still loading) the stream is reopened at that position, once | PlayerActivity.kt: watchForPicture | player: first-frame detection, reopen |
| Media keys: Play/Pause, Play, Pause toggle; Fast-forward/Rewind skip with the same pacing (hold counts); Next plays the next episode | PlayerActivity.kt: dispatchKeyEvent | platform: remote media keys |
| Back, in order: closes an open panel; cancels a pending skip; hides the controls if they are up and it is playing; otherwise leaves the player (to the detail page). Paused with controls up: Back leaves | PlayerActivity.kt: dispatchKeyEvent | same |
| Leaving the player saves the position | PlayerActivity.kt: releasePlayer/save | storage |
| Buffering shows a comet spinner (46 dp, bright head, tail 110-280 degrees, 1.1 s a turn) in the centre | PlayerActivity.kt: Spinner | same |
| Error: the controls come up and show the message and a "Back" button centred | PlayerActivity.kt: ui.error | same |
| Curtain until first picture: black with the title's picture at 50% and a bottom dark gradient; it fades out in 450 ms; for a file with no picture it goes after 4 s of playing | PlayerActivity.kt: ui.curtain | same |
| Notices ("Lighter version", subtitle messages) sit top-right, 36 dp down and 48 dp in, white one-line text on 80% black rounded box | PlayerActivity.kt: ui.notice | same |
| Match alerts, reminders and replay cards appear at the top while a film plays; OK/Back on them is handled before the player's own keys | PlayerActivity.kt: dispatchKeyEvent (reminderKey, alertKey) | android-only: depends on the Sport alerts feature |
| Pressing any key counts as "someone is here" and resets the unattended counter | PlayerActivity.kt: unattended | same |
| Speed button opens a right-side panel (280 dp) titled "Speed": Normal, 1.25×, 1.5×, 1.75×, 2×; opens on the current speed; choosing closes it | PlayerActivity.kt: SpeedPanel, Playback.SPEEDS | player: playback rate 1-2x |
| Speed lasts for the current film or episode; the next episode starts at normal speed | PlayerActivity.kt: playNext | same |
| Changing speed needs the sound decoded in the app (Dolby/DTS passthrough cannot change speed): the file is reopened at the same moment; back to 1× reopens once more | PlayerActivity.kt: setSpeed, SoundRoute | player: speed with AC3/EAC3/DTS audio |
| Speed label uses the TV language's decimal mark ("1,5×") | Playback.kt: speedLabel | same |

### Subtitle and audio panel (PlayerActivity.kt: TrackPanel, readTracks)
| Feature | Where | Port |
| --- | --- | --- |
| Right-side floating panel 360 dp wide, vertically centred; the first row has the remote after 80 ms; choosing any row closes the panel; Back closes it | PlayerActivity.kt: TrackPanel | same |
| While the panel is open the controls do not hide and keys go to the panel only | PlayerActivity.kt: panelOpen | same |
| Sections in order: Version (only if more than one), Subtitles, subtitle timing row (only with downloaded subtitles on), "Play the <language> version" (see below), In other versions, Search online / OpenSubtitles results, Audio (only if more than one audio track; the sound the film was made with says "(original)", and the word is not repeated from the track name) | PlayerActivity.kt: TrackPanel | same |
| Version rows: one per version with its name and a detail line "2160p · HEVC · HDR · 18 Mbps"; the playing one is marked; choosing switches at the same moment in the film/episode | PlayerActivity.kt: showVersions | player: switch source and seek |
| Choosing a series listing makes it the remembered choice for the whole series (also on its page); choosing the regular one sticks as regular | PlayerActivity.kt: showVersions | storage |
| Subtitles list starts with "Off", then the file's tracks; the active one is marked; Off disables text tracks | PlayerActivity.kt: readTracks | player: text track list and disable |
| Track names: the language in the TV's language (capitalised), then " · foreign dialogue only" or " · for the hard of hearing" or the file's own label if it adds information and is 28 characters or fewer; unnamed tracks "Track N"; duplicate names get a number | PlayerActivity.kt: readTracks, TrackList.distinct | player: track language/label metadata |
| Track order: the viewer's languages first (their list, the TV language, English), others folded behind a "More languages (N)" row that opens the rest, but only when the list has more than 6 tracks and at least one is in your languages; a selected folded track is always shown. Within a language: plain, then hard-of-hearing, then foreign-dialogue-only; the rest in file order | TrackList.kt: order, folded | same |
| Unsupported tracks are not listed | PlayerActivity.kt: isTrackSupported | player: track support flag |
| When a dubbed version exists, the Audio list also has the sound of the title's other versions ("Persian (dubbed)"); choosing one plays that version from the same moment | PlayerActivity.kt: otherAudio; Catalog.kt: otherSounds | same |
| Audio list has no entry when there is only one sound to choose | PlayerActivity.kt: TrackPanel | same |
| Choosing a file's own subtitle track while downloaded ones are on puts the downloaded ones away | PlayerActivity.kt: readTracks | same |
| "<Language> · OpenSubtitles" row appears in the subtitle list when subtitles were downloaded for this file; selecting turns them on and the file's own tracks off | PlayerActivity.kt: readTracks, setOnline | same |
| "Subtitle timing" row with a value ("+0.3 s", "−1.2 s", "0.0 s") and hint "Left: earlier · Right: later"; Left/Right change it by 0.1 s, up to 60 s either way; OK does nothing; saved per film or episode | PlayerActivity.kt: TimingRow, TIMING_STEP_MS, TIMING_MAX_MS | storage |
| Timing row only exists for downloaded subtitles (the file's own tracks have no offset control) | PlayerActivity.kt: shiftSubs | player: external subtitle offset |
| "Play the <Dutch> version" row appears when downloaded subtitles are on over an automatically chosen sharper file; OK goes to the regular file and remembers it | PlayerActivity.kt: useRegular, toRegular | same |
| "In other versions" rows, e.g. "Dutch · 4K": subtitles in your language or English that another version has (known only from versions that played before on this TV); choosing switches to that version and turns that language on | PlayerActivity.kt: otherVersionSubs, Playback.seenText | storage |
| "Search online…" row opens a list: heading "OpenSubtitles", then while searching "Searching OpenSubtitles…", or "Nothing found on OpenSubtitles"; the row only exists when OpenSubtitles is switched on in Settings | PlayerActivity.kt: searchOnline | platform: HTTPS to OpenSubtitles |
| Search results: up to 12 per language (your language and English), ranked; each shows the release name and a detail line "Dutch · 1,200 downloads · fits this file · trusted · for the hard of hearing" (or "made for another frame rate") | PlayerActivity.kt: searchOnline, ONLINE_SHOWN | same |
| Picking a result downloads it (counts against the day's quota), shows it, and a notice "<Language> subtitles from OpenSubtitles" appears if it is your language; on failure "Downloading failed. Try another one."; quota gone "Today's subtitle downloads are used up: playing without" (said once) | PlayerActivity.kt: pickOnline | platform: HTTPS to OpenSubtitles |

### Automatic audio and subtitle choice (PlayerActivity.kt, Playback.kt, SubtitleCheck.kt, SubtitlePick.kt)
| Feature | Where | Port |
| --- | --- | --- |
| Audio for films and episodes: prefers English (the original sound); otherwise the file's default track; a Dutch dub is never preferred | Playback.kt: setPreferredAudioLanguages("en","eng") | player: preferred audio language / track selection |
| Subtitles: prefers your language (first the title's home language setting, then the TV language), in all its spellings (nl, nld, dut); tracks with no language set are not chosen | PlayerActivity.kt: languages, codes; Playback.kt | player: preferred text language |
| After the first tracks are read, a late track list re-checks the choice; subtitles named late (up to 4 s) are waited for before concluding they are missing | PlayerActivity.kt: SETTLE_MS, fillGap | player: track change events |
| If the sound being played is already in your language, nothing is added | PlayerActivity.kt: fillGap audioIn | same |
| File has no subtitle track in your language (and sound is not in your language): the player first tries saved online subtitles for this film/episode, then downloads the best match from OpenSubtitles (if switched on and quota left), and switches the file's tracks off while they show | PlayerActivity.kt: fillGap, online | platform: HTTPS to OpenSubtitles |
| If no subtitles in your language exist online either: the file's own English track, or English from OpenSubtitles, with the notice "No <Dutch> subtitles found: English instead" | PlayerActivity.kt: fillGap | same |
| A file with no subtitle tracks at all that is the title's own listing in your language is left alone (its subtitles are in the picture) | PlayerActivity.kt: fillGap | same |
| When the file's own track in your language shows up after an automatic download is on, the file's own track wins and the download goes away (your own pick stays) | PlayerActivity.kt: onTracksChanged | same |
| A fitting track is a non-forced one in your language; forced or foreign-dialogue-only tracks do not count | SubtitleCheck.kt: fits | same |
| Online subtitle pick: for the automatic check on a sharper file only a good match counts; otherwise the best; matched on frame rate and, on 4K video (height 1700+), a 4K release | SubtitlePick.kt: good, best | same |
| Downloaded subtitle timing is scaled to the file's frame rate (e.g. 25 vs 23.976 fps) | SubtitleCues.kt: scale | same |


### Subtitle drawing (player/Subtitles.kt)
| Feature | Where | Port |
| --- | --- | --- |
| The player's own subtitle view is hidden; the app draws text subtitles itself | Subtitles.kt: hideOwnSubtitles, Subtitles | same |
| Text: white, medium weight, centred, with a thin round black outline (5.5% of letter height) and a sharp drop shadow down-right (6% across, 8% down, 90% black, no blur); no box behind | Subtitles.kt: Subtitles | same |
| Letter height is 4.6% of the screen height, line height 1.2x | Subtitles.kt: SIZE | same |
| Lines sit at the bottom: 8% of screen height from the bottom edge (minus a quarter letter); side padding 10% of the width; they do not move when the controls show or hide | Subtitles.kt: EDGE; PlayerActivity.kt | same |
| A line the file places in the top half (signs, positioned lines) is drawn at the top, at the same distance from the top edge | Subtitles.kt: nearTop | player: cue position info |
| Italic, bold and underline from the file are kept; colours, fonts and sizes from the file are ignored | Subtitles.kt: annotated | same |
| Picture subtitles (Blu-ray/DVD/broadcast bitmaps) are shown as they come, in the player's own subtitle view | Subtitles.kt: pictures | player: bitmap subtitle tracks (PGS/VobSub); likely unavailable on web TVs |
| Subtitles stay on screen while the controls, panels and skip button show | PlayerActivity.kt: VodScreen | same |
| Downloaded (SRT) subtitles show the lines for the current position, checked every 50 ms, up to 8 overlapping lines considered | Subtitles.kt, SubtitleCues.kt: at | same |
| Downloaded subtitles are shifted by the viewer's timing (0.1 s steps) and stretched when made for another frame rate (25 fps copy vs 23.976/24 film; 47-49 and 49-51 count as 24 and 25) | SubtitleCues.kt: scale, at | same |
| SRT reading: removes a byte-order mark, accepts "," or "." in times, skips broken blocks, keeps <i> <b> <u>, strips fonts, colours and {\an8} tags, sorts by start time | SubtitleCues.kt: parseSrt | same |
| The "frame-rate fix" is the stretch above, based on the subtitle file's frame rate and the playing video's frame rate; it is automatic, not a setting | PlayerActivity.kt: showOnline | player: video frame rate report |
| A subtitle file's timing offset is remembered per film or episode | PlayerActivity.kt: onlineSubs.offset/setOffset | storage |


### Skip intro / recap, next episode, still watching, end of film (PlayerActivity.kt, SkipTimes.kt)
| Feature | Where | Port |
| --- | --- | --- |
| Skip times (intro, recap, credits start) are looked up for series episodes that have a TMDB id, once the file's length is known; films have none | PlayerActivity.kt: tick loop; SkipTimes.kt: forEpisode | platform: HTTPS to TheIntroDB, IntroDB, TMDB |
| Sources: TheIntroDB (by TMDB id, with the file length to pick the right release) and IntroDB (by IMDb id found through TMDB); results combined and cached | SkipTimes.kt | same |
| Intro and recap: a single submission is used; two sources that disagree by more than 10 s with neither clearly better (2+ submissions and twice the other) give no button | SkipTimes.kt: opening | same |
| Intro must be under 3 min and end before 40% of the file; recap under 5 min and end before 30% | SkipTimes.kt: opening | same |
| Credits start: the latest start any reliable source gives (counted from the end of the file); an episode with credits far earlier than neighbours' is moved to the series' usual length; credits must start after 60% of the file | SkipTimes.kt: segments | same |
| A "Skip recap" or "Skip intro" button floats bottom-right (48 dp from the right, 150 dp from the bottom while the controls show, 48 dp when they are hidden) while the recap/intro plays, from its start to 1.5 s before its end; recap wins if both overlap | PlayerActivity.kt: VodUi.skip, floating | same |
| The skip button appears by itself when the intro/recap begins and stays 8 s, then steps aside; any key (OK, Up or Down) brings it back together with the controls, already selected; a second OK skips | PlayerActivity.kt: SKIP_SHOWN_MS, dispatchKeyEvent | same |
| OK on the skip button seeks to the end of the intro/recap; with the controls hidden a single OK is enough because the button has focus | PlayerActivity.kt: Floating.Skip | same |
| While the controls show, the remote starts on the skip button instead of Play (unless in the middle of skipping with Left/Right) | PlayerActivity.kt: LaunchedEffect floatFocus | same |
| The skip and next buttons are small dark-glass pills: 34 dp high, 10 dp corners, 1 dp outline at 45% white, turn white with dark text when focused, scale 1.04; label bold plus an arrow in a fixed 22 dp slot so the width never changes | PlayerActivity.kt: OverPicture | same |
| Next episode appears as a card when the credits start (if known) or in the last 10 s of the file: 300 dp wide, the episode's still (16:9, 169 dp high; falls back to the series backdrop), "Next episode" bold and the countdown number on the right, then "S2 · E6 · Name" | PlayerActivity.kt: NextCard, nearEnd | same |
| The card has a thin progress bar along the bottom of the still (4 dp, accent on faint white) that fills over the 10 s countdown (linear, updating each second) | PlayerActivity.kt: NextCard filled | same |
| The countdown is 10 s from the credits start, or the seconds left in the file when credits are unknown; at zero the next episode starts by itself (also at the end of the file) | PlayerActivity.kt: AUTO_NEXT_MS, autoNext, onEnded | same |
| Above the card a pill says "2 episodes left" or "1 episode left" when that many remain in the season (seasons of 3+ episodes only) | PlayerActivity.kt: seasonLeft; Library.kt: leftInSeason | same |
| Under the card a grey button "Keep watching this episode" cancels the countdown and the card; the credits roll on | PlayerActivity.kt: keep_watching_this | same |
| OK on the card (controls hidden) starts the next episode; OK with the remote on "Keep watching this episode" presses that instead | PlayerActivity.kt: ui.onKeep | same |
| Back while the card shows (controls hidden) keeps you in this episode (cancels countdown) instead of leaving | PlayerActivity.kt: dispatchKeyEvent | same |
| Any other key during the credits also cancels the autoplay; arrows with the card up and controls hidden move to the Keep button | PlayerActivity.kt: stayInCredits | same |
| In the controls, the Next episode button says "Next episode" or counts "Next episode in 7 s" (always visible with the count) during the countdown; OK plays it now | PlayerActivity.kt: next_ep_in | same |
| The Next episode media key (and the control) starts the next episode at once; the position of the old one is saved as finished | PlayerActivity.kt: playNext | same |
| Starting the next episode: controls hide, speed resets to 1×, the new episode opens at 0 (or its chosen listing), and nothing about "next" shows until it is loaded | PlayerActivity.kt: playNext, switching | same |
| The next episode is the one after this in the catalog's order (crosses into the next season); none after the last episode | Library.kt: nextEpisode | same |
| Last episode of a series ends: the player closes and returns to the series page; a film ends the same way (saved as finished) | PlayerActivity.kt: onEnded | same |
| After 3 episodes in a row that started by themselves with no key pressed, the player pauses, dims to 85% black and asks "Still watching?" with the title and next episode, buttons "Keep watching" (focused) and "Stop"; Back also stops; no answer for 5 minutes closes the whole app. Can be switched off in Settings ("Ask Still watching?") | PlayerActivity.kt: autoNext, StillWatching, sleepCheck | platform: exit the app |
| Keep watching goes straight on to the next episode and resets the counter | PlayerActivity.kt: keepWatching | same |

### Saving position and watched state (Library.kt, PlayerActivity.kt)
| Feature | Where | Port |
| --- | --- | --- |
| Position is written every 10 s, on pause-by-leaving, on closing and when an episode ends | PlayerActivity.kt: save | storage |
| Nothing is saved if you are under 1 minute in and had no history for that title | Library.kt: save | storage |
| An item counts as watched at 93% of its length, or with under 2 minutes left when it is longer than 10 minutes | Library.kt: save | same |
| When an episode ends, it is saved at its full length (finished) | PlayerActivity.kt: save(ended) | same |
| Watching something already seen keeps its checkmark; after five minutes its place is kept and it is in Continue watching | Library.kt: rewatching | storage |
| A saved length of 0 never replaces a known length (so the Continue bar and time left stay) | Library.kt: save | storage |
| Series Play button: the unfinished episode (at its saved position), else the episode after the last finished one | Library.kt: resumePoint | same |
| A film saves the stream id and container watched, so it resumes on the same version | Library.kt: saveMovie | storage |
| Continue watching in a film uses the saved position; a finished film starts from 0 | PlayerActivity.kt: load | same |
| Finishing an episode queues the next one for Continue watching / Watch Next | Library.kt: queueNext; PlayerActivity.kt: watchNext.publish | platform: TV home "Continue watching" channel (Android TV) |
| Leaving the player after 600 ms updates the system's Watch Next row | PlayerActivity.kt: onStop | android-only: Android TV Watch Next row; none on web TV platforms |
| Background updates wait while any player is open | Watching.kt | same |

### Sleep timer (SleepTimer.kt, PlayerActivity.kt)
| Feature | Where | Port |
| --- | --- | --- |
| One app-wide sleep timer: it keeps counting over episodes and from film to live TV | SleepTimer.kt | same |
| Steps: Off, 15, 30, 60, 90 minutes; each press of its button gives the next longer one, after 90 it is off again | SleepTimer.kt: STEPS, cycle | same |
| The timer is set in the live TV options and Settings, not in the film player; the film player only obeys it | LiveActivity.kt: sleep.set; PlayerActivity.kt | same |
| When time is up, the film player saves the position and closes the whole app so the TV can sleep; checked twice a second | PlayerActivity.kt: sleep.due, finishAffinity | platform: exit the app |

### Frame-rate matching (FrameRateMatch.kt, FrameRate.kt)
| Feature | Where | Port |
| --- | --- | --- |
| The TV screen is switched to the video's frame rate (23.976, 24, 25, 29.97, 30, 50, 59.94, 60) so films do not judder | FrameRateMatch.kt | platform: display refresh-rate control; probably none on web TVs (TV may do it itself) |
| It uses the TV's own "Match content frame rate" setting: Never leaves it alone; Seamless only switches without a black flash; Always switches every time | FrameRateMatch.kt: apply (SDK 31+) | platform: not available on web |
| Older TVs: picks the screen mode with the same resolution whose refresh rate is the frame rate or a whole multiple (25 on 50 Hz); between equals the higher rate | FrameRates.kt: refreshFor | platform: not available on web |
| The rate comes from the file's header before the first picture; if the file does not say, it is measured from 24 evenly spaced pictures and snapped to a standard rate (within 0.4%) | FrameRateMatch.kt, FrameRateMeter | player: per-frame timestamps |
| A rate already applied is not applied again | FrameRateMatch.kt: applied | same |
| Frame rate also feeds the online subtitle match (frame-rate fit) | PlayerActivity.kt | player: video frame rate report |

### Trailers (TrailerActivity.kt)
| Feature | Where | Port |
| --- | --- | --- |
| A trailer plays full screen from YouTube's embedded player (no video file is available), autoplaying, with YouTube's own controls hidden | TrailerActivity.kt: page | platform: YouTube iframe player in a web view (works in a TV browser engine if YouTube embeds are allowed) |
| Until the video really plays the title's backdrop (55%) with a dark bottom gradient, a spinner, the title (30 sp bold) and "Trailer" shows in front; it fades out 0.4 s after play begins | TrailerActivity.kt: setContent | same |
| OK, Enter and the media play/pause keys toggle pause; Left and Rewind skip back 10 s; Right and Fast-forward skip 10 s; Back closes | TrailerActivity.kt: dispatchKeyEvent | same |
| Closes by itself when the trailer ends | TrailerActivity.kt: Bridge.ended | same |
| If playback has not started within 25 s, or YouTube reports an error, a message "This trailer can't be played here." shows and it closes | TrailerActivity.kt: TIMEOUT_MS, failed | same |
| Screen stays on; sound stops at once when the screen is left | TrailerActivity.kt | same |
| Counts as watching (pauses background downloads) | TrailerActivity.kt: countAsWatching | same |

### Live TV timeline guide (player/Timeline.kt; documented here because the file was assigned, belongs to the Live TV inventory)
| Feature | Where | Port |
| --- | --- | --- |
| Top 40% shows the selected programme large (channel number and name in caps, title, day/time/length with "N min left" if live, episode, subtitle, up to 2 categories, year, a live progress bar, 2-line description, small 240x135 picture) over the live picture | Timeline.kt: Timeline | same |
| The line under it says what OK does: "OK to watch" (live or nothing selected), "OK to replay" (past on a channel with archive), "already aired" (past, no archive), "OK for options" (future) | Timeline.kt: action | same |
| Bottom 60% is a grid: 214 dp channel column, 2.5 hours across (150 min), time labels each half hour (the first of a day says the day), faint half-hour lines, a red "now" line with a dot | Timeline.kt | same |
| The remote picks a channel row and a moment, not a block; Up/Down keeps the moment; Left/Right jump to the previous/next programme (or 30 min when none); the media skip keys jump a day; you can go back 2 days and ahead 4 days | Timeline.kt: TimelineUi.move/day | same |
| Rows are 54 dp, 5 dp apart; the selected row starts 2 rows from the top; programmes under 15 min that follow each other join into one block | Timeline.kt: ROW_H, segments | same |
| A thin coloured line under a block marks its kind: green sport, amber film, blue news, pink children, purple series/drama, teal documentary | Timeline.kt: genreColor | same |
| A strip of days (yesterday-2 to today+4) under the grid lights the day in view and lets you pick one (hold OK) | Timeline.kt: DayStrip | same |
| Each row's guide loads when the row first shows ("Loading guide", "No guide now", "No guide") | Timeline.kt: ChannelRow | same |

### Look and feel constants
- headerHeight = 304 dp full / 344 dp two-line title / 134 dp collapsed / 174 dp collapsed two-line (Detail.kt:162): detail header height
- Detail header text column = 52% width, start padding EDGE 48 dp, top 40 dp, gap 6 dp (Detail.kt:164)
- Detail plot box = 66 dp high, 3 lines (Detail.kt:183)
- Detail backdrop = top-right, 66% width x 66.5% height (Detail.kt:150)
- Detail buttons gap = 12 dp, row top padding 10 dp (Detail.kt:191-194)
- MainButton = 34 dp high, 16 dp side padding (12 dp start with icon), icon 19 dp, scale 1.03 on focus, accent fill / "Wash" fill for secondary, white when focused (Components.kt:374)
- IconAction on page = 31 dp circle, icon 55% of size, scale 1.06 on focus; in player = 36 dp plain, icon 62% (Components.kt:407)
- Detail seasons tab row: contentPadding EDGE-14 dp, gap 4 dp; many seasons threshold = more than 6 (Detail.kt:254, 263)
- Detail episode tile = WIDE_W 236 dp (Components.kt:741), gap 12 dp
- Cast photo = 76 dp circle, column 92 dp, gap 14 dp; cast row only after the Cast button; "More like this" only when 5+ (Detail.kt:336-352)
- Detail first focus delay = 80 ms (Detail.kt:113); season focus delay 60 ms
- Player controls auto-hide = 4500 ms idle (PlayerActivity.kt:398)
- Player tick = 500 ms; position save every 20 ticks = 10 s (PlayerActivity.kt:377-399)
- Player side padding = 48 dp, bottom 32 dp, row gap 14 dp, top title 36 dp (PlayerActivity.kt:1244, 1258)
- Seek step = 10 s (<4 paces), 30 s (<10), 60 s (<20), 180 s (20+); streak window 450 ms; commit delay 900 ms; keep 3 s from the end (PlayerActivity.kt:991-1003)
- Play/Pause button = 40 dp (PlayerActivity.kt:1263)
- Seek bar = 18 dp hit height; track 4 dp (8 dp focused/skipping); track colour 33% white; knob 18 dp white; filled accent, white when focused (PlayerActivity.kt:1353-1371)
- Seek target time = displayMedium; difference = titleLarge in AccentSoft, "+"/"−" prefix (PlayerActivity.kt:1345-1346)
- Gradients = top 0x99000000 to clear at 25%; clear until 60%; bottom 0xE6000000 (PlayerActivity.kt:1243)
- Curtain = picture at 50% alpha, bottom gradient to 0xD9000000 from 35%, fade out 450 ms (PlayerActivity.kt:1229-1232); no-picture fallback 4000 ms
- Notice = top-right 36 dp from top, 48 dp from end, background 0xCC000000, 8 dp corners, 16x10 dp padding, shown 8000 ms (PlayerActivity.kt:1238, 910)
- Track panel = floatingPanel 360 dp wide, 14x18 dp padding, rows 3 dp apart; speed panel = 280 dp (PlayerActivity.kt:1386, 1430)
- Panel focus delay = 80 ms (PlayerActivity.kt:1381)
- Speeds = 1, 1.25, 1.5, 1.75, 2 (Playback.kt:186)
- Skip pill = 34 dp high, 10 dp corners, fill 0xD90A0D22, outline 1 dp 0x73FFFFFF, focus scale 1.04, label inset 14 dp start / 10 dp end, arrow slot 22 dp (PlayerActivity.kt:1463-1488)
- Skip pill countdown fill = 0x33FFFFFF (accent 28% when focused), linear 1000 ms (PlayerActivity.kt:1466, 1483)
- Next card = 300 dp wide, 12 dp corners, still 169 dp high, countdown bar 4 dp, focused border 3 dp white (PlayerActivity.kt:1510-1527)
- Episodes-left pill = 12x4 dp padding, 50% rounded, 0xB3000000 (PlayerActivity.kt:1310)
- Floating button offset = end 48 dp, bottom 150 dp (controls shown) / 48 dp (hidden) (PlayerActivity.kt:1299)
- SKIP_SHOWN_MS = 8000 (PlayerActivity.kt:204)
- AUTO_NEXT_MS = 10000 (PlayerActivity.kt:220)
- STALLS_TOO_MANY = 3, STALL_WINDOW_MS = 120000, STALL_TOO_LONG_MS = 20000, LIGHTER_FOR_MS = 1800000 (PlayerActivity.kt:206-217)
- SETTLE_MS = 4000 (late subtitle names) (PlayerActivity.kt:210)
- TIMING_STEP_MS = 100, TIMING_MAX_MS = 60000 (PlayerActivity.kt:213-214)
- ONLINE_SHOWN = 12 results per language (PlayerActivity.kt:212)
- Retry waits = 1200 ms x attempt, max 3 retries (PlayerActivity.kt:354-358)
- After-jump picture watch = 5000 ms, plus 8000 ms if still loading (PlayerActivity.kt:1028-1031)
- Still-watching trigger = 3 unattended episodes; exit after 5 minutes (PlayerActivity.kt:931, 937); scrim 0xD9000000 (PlayerActivity.kt:1548)
- Buffering = min 30 s, max 180 s, start 1.5 s, resume after stall 4 s (Playback.kt:242)
- Connect timeout 12 s, read timeout 20 s, retry delay at most 900 ms, 12 attempts (Playback.kt:198-212)
- Subtitle size = 4.6% of screen height; bottom margin 8%; outline 5.5% of letter; shadow 6% right 8% down at 90% black no blur; side margin 10% of width; line height 1.2; medium weight (Subtitles.kt:SIZE, EDGE, 66-72)
- Downloaded subtitle refresh = every 50 ms (Subtitles.kt:62)
- Spinner = 46 dp, stroke 3.5 dp, 1100 ms per turn, tail 110-280 degrees over 1400 ms (PlayerActivity.kt:1564-1571)
- Track list fold = only when more than 6 tracks and one is in the viewer's languages (TrackList.kt:folded)
- Watched threshold = 93% or under 2 min left on content over 10 min; no save under 1 min with no history (Library.kt:127, 124)
- Trailer timeout = 25000 ms; skip step 10 s; poster fade 400 ms, start delay 500 ms (TrailerActivity.kt)
- Frame-rate meter = 24 consecutive evenly spaced frames, 0.4% snap tolerance (FrameRate.kt)
- Lighter copy rule = at most 3/4 of the current bitrate, highest such; unknown weight is last resort (Copies.kt:lighter)
- Version detail line resolution names: 4K (width 3200+ or height 2000+), 1080p (1800+/1000+), 720p (1200+/700+), SD (FileInfo.kt:resolution)
- Sharpest-first screen test = largest display mode side 3000 px or more (Playback.kt:59)

### Player needs
What the code asks of the video engine. "Media3" = androidx.media3 ExoPlayer.

| Need | Kotlin place | Notes for web TV |
| --- | --- | --- |
| Play a progressive HTTP URL (MP4, MKV, MPEG-TS) and HLS (.m3u8) with a custom User-Agent and cross-protocol redirects | Playback.kt: player, item | MKV and TS in a web player vary by TV; check the TV's media support |
| Start at a given position | PlayerActivity.kt: start (setMediaItem position) | seek after loadedmetadata |
| Pause, play, play-when-ready | PlayerActivity.kt: toggle | same |
| Seek to an exact position (skip, resume, switch version, skip intro) | PlayerActivity.kt: commitScrub, seekTo | same |
| Current position and duration, polled every 500 ms | PlayerActivity.kt: tick loop | same |
| Playback state: buffering, ready, ended, idle, plus isPlaying | PlayerActivity.kt: onPlaybackStateChanged, onIsPlayingChanged | map to waiting/playing/ended events |
| Tell a seek-caused buffering from a mid-play stall | PlayerActivity.kt: onPositionDiscontinuity | web: track own seek flag |
| Playback errors with a retry (re-prepare at same position) | PlayerActivity.kt: onPlayerError | same |
| First video frame drawn event | PlayerActivity.kt: onRenderedFirstFrame | web: requestVideoFrameCallback or first timeupdate |
| Frame rate of the video (header) and per-frame timestamps to measure it | FrameRateMatch.kt; PlayerActivity.kt: videoFormat.frameRate | usually not available on web |
| Video size and format (width, height, codec mime, HDR transfer, Dolby Vision) of the playing file | PlayerActivity.kt: videoFormat; FileInfo.kt: of(Format) | partly via MediaCapabilities |
| List all audio tracks with language, label, supported flag and which is selected | PlayerActivity.kt: readTracks | web: audioTracks API (spotty), or own demuxer |
| Switch audio track | PlayerActivity.kt: readTracks select (setOverrideForType) | same |
| Preferred audio language order for automatic choice (English first for films) | Playback.kt: setPreferredAudioLanguages | do in app code |
| Decode AC-3, E-AC-3, DTS in the app when the TV cannot pass them through; pass-through to HDMI otherwise | Playback.kt: renderers, SoundRoute | TV decides; report honestly |
| Playback speed 1 to 2x with Dolby/DTS audio decoded | PlayerActivity.kt: setSpeed | playbackRate; check audio behaviour |
| List all embedded text tracks with language, label, forced, hearing-impaired flags; select one; turn all off | PlayerActivity.kt: readTracks, textInfos | web: textTracks only for sidecar/HLS; embedded in MKV/TS usually need own parsing |
| Receive subtitle cues (text with italic/bold/underline, position line, bitmap pictures) to draw them ourselves | Subtitles.kt: onCues | web: cuechange events or own parser |
| Show externally downloaded SRT subtitles at the position plus an offset and frame-rate scale | Subtitles.kt: online | app code; needs accurate currentTime |
| Notice when the track list changes after loading (late subtitle names) | PlayerActivity.kt: onTracksChanged | same |
| Stop and release the connection when the screen is left (one-stream line), and reopen on return | PlayerActivity.kt: onStop, onStart, releasePlayer | web: unload the media element |
| Keep the screen on while playing | Playback.kt: keepScreenOnWhilePlaying | platform |
| Media session so voice assistants and the remote can play/pause | PlayerActivity.kt: MediaSession | platform keys |
| Buffer policy: 30 to 180 s ahead, start at 1.5 s | Playback.kt: DefaultLoadControl | MSE-based players only |
| Network retry policy: 12 tries, short delay | Playback.kt: patient | same |
| Preload: start loading the next episode's picture (still) before it is needed | PlayerActivity.kt: startEpisode (Coil enqueue) | same |
| Display refresh-rate control and Dolby Vision display capability | FrameRateMatch.kt; Playback.kt: Screen | usually not available |
