## Live TV player
### Starting a channel, retries, stalls, versions (LiveSession.kt)
| Feature | Where | Port |
| --- | --- | --- |
| One live player for the whole app: the Live TV page shows the channel in its big picture, OK takes the same picture full screen, Back returns to the page without reopening the stream | LiveSession class doc; LiveActivity class doc | same |
| When nothing shows live TV (app in background, a film starts) the stream is closed (stopped, not paused) so the provider's one stream slot is free; it opens again when live TV is shown again | LiveSession.detach / attach | platform: app visibility events |
| The stream is never reconnected from the background | LiveSession.retry: `if (!shown) return` | platform: app visibility events |
| Opening live TV picks the channel: the one asked for, else the one already on, else the last watched (by family, then by id), else the first channel; with no channels it says "no channels" | LiveSession.start; R.string.no_channels | same |
| Opening live TV again on the same channel that is already playing does nothing (no reopen) | LiveSession.start (last check) | same |
| Zap list restored: the current zap group is kept, else the last saved group, else All channels; if the channel is not in that list the list falls back to All | LiveSession.start | same |
| Last channel and its group are saved after each tune (per family, and the id of the copy) | LiveSession.tune: saveLastFamily / saveLastChannel | storage |
| Switching channel via up/down waits 280 ms before opening the stream (so holding the key zaps past channels without opening them); picks from list, numbers, last channel and notes open at once | LiveSession.tune: `delay(280)` unless immediate | same |
| While switching: buffering state on, problem and hint cleared, programme list is reloaded for the new channel (now and next) | LiveSession.tune | same |
| Each channel has several copies ("versions", e.g. 4K, FHD, HD, SD); the one used is the saved choice for the channel, else the best untried copy | LiveSession.tune: c.live.versions, state.version | same |
| Choosing a version in the panel plays it now and remembers it for this channel | LiveSession.chooseVersion | storage |
| The picture size (original, 16:9, 4:3, stretch, zoom) is remembered per channel and restored when the channel opens | LiveSession.tune, setSize; PictureSize | same |
| Live stream address uses a container extension, "ts" first (saved preference) | LiveSession.start: c.prefs.liveExt(); open() | player: MPEG-TS and HLS playback |
| Stream drop or end: retry. Attempt 1 retries after 900 ms; delay grows 900 ms per attempt up to 8 s | LiveSession.retry: `delay(minOf(8000, 900*attempt))` | same |
| The second attempt switches the container (ts to m3u8 or back) | LiveSession.retry: attempt == 2 | player: MPEG-TS and HLS playback |
| After the third attempt the copy is marked tried and the next untried copy takes over, with the hint "moved to <version label>" and attempts reset | LiveSession.retry; R.string.version_moved | same |
| Only when every copy failed and attempts pass 6 does the screen say the channel is down | LiveSession.retry; R.string.channel_down | same |
| Stream ended (playback ended) counts as a failure and retries | LiveSession listener: STATE_ENDED -> retry | player: ended event |
| A first frame ready resets attempts, clears the problem and marks the stream as having played | LiveSession listener: STATE_READY | player: ready event |
| A copy the box cannot decode (decoder init/query fail, format exceeds capabilities, format unsupported, decoding failed, or the video track is unsupported) skips to the next copy at once, with the "moved to" hint; if none are left it falls back to normal retry | LiveSession.beyondBox, undecodable | player: report unsupported tracks / decoder errors |
| Stall rule: three buffering stalls within two minutes while playing live moves to the next lighter copy (lower tier) with the "moved to" hint; not while paused, behind live or in a replay | LiveSession.stalled | player: buffering events |
| Watchdog, once a second: loading while it should play, nothing arriving, not paused, not tuning. A stream that played then froze reopens after 4 s; one that never started gets 15 s | LiveSession.unstick | player: buffered position |
| A stream whose buffer is still growing is left alone (a slow line only filling up is not reopened) | LiveSession.unstick: `arriving` | player: buffered position |
| After a watchdog reopen the longer wait applies, no reopen every 4 s | LiveSession.unstick: wasReady = false | same |
| In a replay or timeshift the watchdog restarts the same item at the same position instead of reopening live | LiveSession.unstick | player: seek after re-prepare |
| Programme changes: once a second, when the first programme in the list has ended the list reloads (banner and page follow) | LiveSession init loop | same |
| Programme list is now plus next, with a programme cut in two by the guide joined (same title and subtitle, gap under 60 s); two matches under one title are not joined | LiveSession.schedule | same |
| The stream stats (resolution, fps, codec, audio, bitrate, buffered, stall count) refresh every second for the info panel | LiveSession.readStats | player: video format, bitrate, buffered duration |

### Pause, rewind, start over, return to live (LiveSession.kt)
| Feature | Where | Port |
| --- | --- | --- |
| Pause live: the picture freezes and the state becomes "behind live"; the lag counts from the moment of pausing | LiveSession.pause | same |
| Resume after a short pause (20 s or less) plays on from memory | LiveSession.resume | player: pause live stream and resume |
| Resume after a longer pause on a channel with catch-up opens catch-up at the paused moment; a channel without catch-up plays what is in memory, then returns to live | LiveSession.resume: gap > 20_000 and ch.archive | player: seekable catch-up URL |
| Skip back/forward is 30 s | LiveSession.skip(ms); LiveActivity keys +-30_000 | same |
| Skip forward within 10 s of the live moment (or past it) goes back to live | LiveSession.skip: target >= now - 10_000 | same |
| Skip inside the already-loaded catch-up piece seeks inside it; outside it the catch-up opens at the new clock time (whole minutes) | LiveSession.skip, openShift | player: seekable catch-up URL |
| On a channel without catch-up, rewind only goes as far as the stream's own buffer allows (seekable and more than 5 s in); otherwise the hint "this channel cannot be rewound" shows | LiveSession.skip; R.string.no_rewind | player: seekable live window |
| Skipping from paused un-pauses | LiveSession.skip | same |
| Catch-up address: starts on a whole minute, length = time to now (2 to 360 minutes) plus 3, using the server time zone | LiveSession.openShift; c.prefs.serverZone | same |
| Watching a programme from its start (replay) uses the programme's start and a length of its duration (5 to 360 min) plus 5 | LiveSession.replay | same |
| Replay picks a copy that has catch-up; if the current copy has none, the first copy with catch-up | LiveSession.replay | same |
| Replay failure shows the replay-failed text and does not retry | LiveSession.retry; R.string.replay_failed | same |
| Behind live and the archive piece runs out (or memory of a pause is used up): back to live | LiveSession.retry: state.behind | same |
| Back to live (To live / Back) reopens the current channel on the same copy | LiveSession.goLive | same |
| The clock position of the picture is tracked (now minus lag; frozen while paused; start plus position in catch-up) | LiveSession.position | same |
| The lag is shown and updates once a second while behind live | LiveSession init loop; state.lagMs | same |
| Tuning to another channel always leaves replay, pause and lag | LiveSession.tune / toLive | same |
| The previous channel is remembered for the "last channel" key; replays count too | LiveSession.tune, replay | same |

### Clips of goals and cards (LiveSession.kt)
| Feature | Where | Port |
| --- | --- | --- |
| A goal or card can play as a short clip from catch-up: 25 s before to 30 s after the moment, shifted 30 s for broadcast lag; then back to live by itself | LiveSession.playClip; CLIP_BEFORE_MS, CLIP_AFTER_MS, CLIP_LAG_MS | player: seekable catch-up URL |
| A clip is refused when the channel has no catch-up or the moment is within 10 s of now | LiveSession.playClip | same |
| A clip that played to its end returns to live | LiveSession init loop | same |
| A clip is only offered once catch-up has it whole (moment + lag + after + 5 s) | LiveSession.clipReadyAt, clipSources | same |
| Clip sources: the copy playing first, then the channel's other copies with catch-up | LiveSession.clipSources | same |
| While a clip is fetched on a line with one stream, the programme is stopped and reopens where it was (live at live; behind live from the same place; replay at the same position) | LiveSession.hold / release | player: stop and resume |
| While a clip plays over the programme, the programme's sound is muted and its video track is disabled (to free the hardware decoder) | LiveSession.mute, picture | player: disable video track, mute |

### Sound and subtitle tracks (LiveSession.kt)
| Feature | Where | Port |
| --- | --- | --- |
| Track lists order your languages first (device language, Dutch, English), forced and hearing-impaired handled | LiveSession.readTracks; core.TrackList.order | player: list audio/text tracks |
| Track name is the language's display name, else the track label, else "Track N" | LiveSession.readTracks | player: track language and label |
| Sound entries show a detail (codec and layout, e.g. "Dolby Digital 5.1"); subtitle entries show "SDH" when hearing-impaired | LiveSession.readTracks; audioName | player: audio codec and channel count |
| A single sound track is named "Original" (the language tag is often the channel's country) | LiveSession.readTracks; R.string.sound_original | same |
| Duplicate names are made distinct | TrackList.distinct | same |
| Subtitle list starts with "Off" (selected when no text track is selected); no subtitle list at all when the stream has none | LiveSession.readTracks | player: text tracks (embedded subtitles) |
| Choosing a sound or subtitle language is remembered per channel and re-applied when the tracks appear | LiveSession.applySaved, readTracks | storage |
| Audio key: next sound track, wraps | LiveSession.nextAudio | same |
| Subtitle key: with fewer than two entries the hint "no subtitles" shows; otherwise toggles between Off and the first track | LiveSession.toggleSubtitles; R.string.no_subtitles | same |
| Audio names: AC3 "Dolby Digital", EAC3 "Dolby Digital Plus", AC4 "Dolby AC-4", AAC, MPEG, DTS; layouts Mono, Stereo, 5.1, 7.1, "N ch" | LiveSession.audioName | player: AC3/EAC3/DTS audio |
| Video codec names: H.264, HEVC, MPEG-2, AV1, VP9 | LiveSession.codecName | same |

### Saving what you watch (LiveSession.kt)
| Feature | Where | Port |
| --- | --- | --- |
| A channel enters "Continue watching" after one minute of playing in full screen; after that every 30 s adds to the watch time | LiveSession.remember | storage |
| The page preview does not count as watching; replays do not count | LiveSession.remember: counted, replay == null | same |
| The watched programme is saved with its start, so a programme counts as one of "your shows" after enough time | LiveSession.remember | storage |
| Catalog and app updates wait while full-screen live TV plays | LiveSession.count: Watching.started/stopped | android-only: updates come from the TV's app store |
| Favourites: the families starred by the profile feed the Favourites zap list | LiveSession init: favoriteChannelIds | storage |

### Keys: full-screen live TV with nothing open (LiveActivity.kt dispatchKeyEvent)
| Feature | Where | Port |
| --- | --- | --- |
| Opening the player shows the channel banner for 5 s; a banner also shows after every zap, pick, number entry, last-channel, favourite toggle, picture size change and audio/subtitle key | LiveActivity.showBanner (delay 5000) | same |
| Down arrow, Channel up and Media next go to the NEXT channel in the list (1 to 2); Up arrow, Channel down and Media previous go to the previous one | LiveActivity.dispatchKeyEvent; zap | same |
| Zapping wraps round at both ends of the zap list | LiveActivity.zap (modulo) | same |
| Zapping only works when live at the live moment; while paused, behind live or watching from the start the up/down/channel keys do nothing (so you do not lose your place) | LiveActivity: `if (!shifted)` | same |
| Zap list is the list the viewer last picked from (All, Favourites, or a provider category), shown in the guide corner | LiveSession.state.zapList; LiveActivity.groupName | same |
| Left opens the channel list; Right opens the TV guide (when live) | LiveActivity.dispatchKeyEvent | same |
| Left and Right while behind live or in a replay skip 30 s back and forward and show the playback bar | LiveActivity.dispatchKeyEvent: shifted | same |
| Number keys (0-9, numpad too) collect up to 4 digits shown bottom right in a rounded dark box; 1.4 s after the last digit the channel with that number (its place in the full list) opens at once | LiveActivity.digit: takeLast(4), delay(1400) | same |
| A number that matches no channel does nothing (digits clear) | LiveActivity.digit | same |
| A number for a channel outside the current zap list switches the zap list to All channels | LiveActivity.digit | same |
| Last channel key goes back to the previous channel at once and shows the banner | KEYCODE_LAST_CHANNEL; LiveSession.previous | platform: a Last/Recall remote key |
| Short OK (released before the hold) opens the playback bar with the Play button focused | LiveActivity: OK ACTION_UP -> showBar | same |
| Long OK (held, repeat count 2 or more) opens the settings panel; the press is decided on release or hold so it never lands on the first button of what it opened | LiveActivity: okDown / okLong | same |
| The OK that opened a panel, still held, is swallowed (its repeats and release are not passed on) | LiveActivity: `if (ok && okDown)` | same |
| Play/Pause key toggles pause (ignores key repeat) and shows the bar | LiveActivity: MEDIA_PLAY_PAUSE / PAUSE | same |
| Play key resumes if paused; shows the bar if behind live | LiveActivity: MEDIA_PLAY | same |
| Rewind key skips back 30 s and shows the bar (starts rewinding from live) | LiveActivity: MEDIA_REWIND | same |
| Fast forward key skips 30 s ahead, only when behind live or in a replay | LiveActivity: MEDIA_FAST_FORWARD | same |
| Back with nothing open: behind live or in a replay goes back to live (banner shows); with the banner showing it hides the banner; otherwise it leaves full screen back to the Live TV page | LiveActivity: KEYCODE_BACK | same |
| Media Stop leaves the player | LiveActivity: MEDIA_STOP -> finish | same |
| Info key opens/closes the info panel; Guide key opens/closes the guide; Menu or Settings key opens/closes the settings; Search key opens the search panel | LiveActivity: "keys that do the same wherever you are" | platform: Info/Guide/Menu remote keys |
| Captions key toggles subtitles and shows the banner; Audio track key moves to the next sound track and shows its name as the banner hint | LiveActivity | platform: Captions/Audio remote keys |
| Zoom mode key cycles the picture size (Original, 16:9, 4:3, Stretch, Zoom) and shows its name in the banner | LiveActivity.cycleSize | platform: remote key |
| Red key toggles the favourite on the current channel; green opens Version; yellow opens Sound; blue opens Picture size | LiveActivity: PROG_RED/GREEN/YELLOW/BLUE | platform: colour keys |
| A key the app does not know is remembered and shown as "Unknown key" in the info panel (to find out what a remote sends) | LiveActivity: unknownKey, passOn set | same |
| Volume, mute, home, power, input, assist, sleep, wake and search are left to the system | LiveActivity.passOn | platform |
| While the player is on screen the screen stays awake only while playing or loading; paused or stopped lets the TV's own timer run | LiveActivity.keepOn | platform: screen-keep-awake |
| Sleep timer: checked once a second; when it runs out the app stops and closes (so the TV can sleep) | LiveActivity init loop: c.sleep.due() -> finishAffinity | platform: exit the app |

### The playback bar (LiveActivity.kt PlaybackBar)
| Feature | Where | Port |
| --- | --- | --- |
| The bar shows when paused, behind live, or watching from the start: it opens by itself within a second of entering such a state (unless a panel is open or a clip shows) | LiveActivity init loop (delay 1000) | same |
| Bar hides itself 6 s after the last key; while paused it stays up | LiveActivity.showBar: delay(6000), while paused | same |
| Opening the bar focuses the Play/Pause button (after 80 ms); Left and Right on that button skip 30 s; off that button they move focus | LiveActivity: barOnPlay; PlaybackBar | same |
| Back on the bar closes it; if behind live or replaying it also goes back to live and shows the banner | LiveActivity: ui.bar BACK | same |
| Channel up/down while the bar is up: ignored behind live; at live the bar closes and the zap happens | LiveActivity: CHANNEL_UP/DOWN in bar | same |
| Every other key while the bar is up restarts its 6 s timer and goes to the focused button | LiveActivity: showBar then super | same |
| Top left: "channel name · start - end" in capitals (accent colour), the programme title (large, one line), episode and subtitle line; a REPEAT tag before it when the programme is a repeat of a match | PlaybackBar | same |
| While paused the programme description (up to 3 lines) shows under the title | PlaybackBar: if (s.paused) | same |
| Bottom: Play/Pause icon button (40 dp), the clock time of the picture, a thin progress bar over the programme's whole length, then a LIVE badge or "-mm:ss" behind live | PlaybackBar | same |
| The bar has three layers: the dim full-length track, a lighter part up to the live moment, and the bright accent part up to the picture's position; at live a red tick marks the live moment (not in replays) | PlaybackBar | same |
| Bar's second row of icon buttons: TV guide, Channels, Search, then (only when relevant) Back to live, Start over, match alert bell, Match stats, Moments, About this show; Settings last | PlaybackBar | same |
| "Back to live" shows only when behind live or replaying; closes the bar, goes live, shows the banner | PlaybackBar | same |
| "Start over" shows only on channels with catch-up, when there is a current programme and it is not already being replayed; plays it from its start through catch-up | PlaybackBar | player: seekable catch-up URL |
| Match stats and alert bell show only for a soccer match that has started on this channel | PlaybackBar; ui.match | same |
| Moments shows only when there are moments in the list | PlaybackBar | same |
| "About this show" closes the bar and opens the programme page (watch, remind, save, follow) | PlaybackBar; ui.actions | same |
| The bar sits over a vertical dark gradient (top 0x99 black, clear from 25% to 60%, bottom 0xE6 black) | PlaybackBar | same |
| The bar and banner fade in and out; panels slide in from the side with a fade | LiveActivity Screen AnimatedVisibility | same |

### The cameras of a race (ui/Cameras.kt, core/Cameras.kt)
| Feature | Where | Port |
| --- | --- | --- |
| A provider group with a Formula 1 broadcast and the drivers' own channels counts as one race: the broadcast, the track map, the live timing and a camera per driver, found by the names of the channels | core/Cameras.kt; LiveChannels.cameras | same; contracts/vectors/Cameras.json |
| The playback bar gets a Cameras button (video camera) only when the channel on screen belongs to such a race | PlaybackBar | same |
| The Cameras panel (right side, 388 dp) has the race, session and lap with the outline of the circuit on top, then Broadcast (every broadcast of the race, by language or broadcaster), Track map and Live timing, then the drivers two by two in running order: place, three-letter code, name, points and the photo on the team colour; a tick marks the one on screen and gets the focus | CamerasPanel | same |
| OK switches the camera and leaves the panel open, so you can go on to the next; it closes 5 s after the last key | CamerasPanel: STAY_MS | same |
| Only one stream plays at a time: the camera takes the place of the broadcast | LiveSession.tune | player |
| On a camera, Down and Up go to the next and previous camera; Channel up and down still zap, counted from the broadcast | LiveActivity.nextCamera; zap | same |
| Back on a camera returns to the main broadcast | LiveActivity: KEYCODE_BACK | same |
| The banner and the bar name the driver, with place, points and team, in place of the channel number and the programme title; the banner has the driver's photo | Banner; PlaybackBar | same |
| A camera is not saved as the last channel; one that does not start says so and points back to the broadcast | LiveSession | same |
| Once each time the player opens, a note says that the race on screen has cameras; OK opens them | LiveActivity: camerasSaid | same |
| The cameras, track map and timing are left out of the channel lists and numbered after all other channels; search still finds them | LiveChannels | same |

### The standings of a race (ui/RacePanel.kt, data/sport/RaceBoard.kt)
| Feature | Where | Port |
| --- | --- | --- |
| The playback bar gets a Standings button when the channel on screen shows a Formula 1 race | PlaybackBar | same |
| The panel (right side) has the session and lap, the circuit outline, a podium with photos, the rest of the order in two columns and both championships with a bar for the points | RacePanel | same |
| Order and lap come from the free scoreboard about once a minute, results after the race from f1api.dev; without them the panel shows what there is | RaceBoard; F1Api | same |
| After the race the times switch between the gap to the winner and the gap to the car ahead, with OK or a click; a lapped car keeps its laps. During a session there is no switch: the free source has no gaps then | RacePanel; RaceBoard | same |
| Driver photos are fetched while running and are not in the app; without one the card stays without a photo | DriverPhoto | same |

### The info banner (LiveActivity.kt Banner)
| Feature | Where | Port |
| --- | --- | --- |
| The banner sits at the bottom, over a transparent-to-dark gradient, full width; shows channel number (large, accent), logo, channel name | Banner | same |
| A version tag (e.g. "Full HD") shows next to the name when the channel has more than one copy; a star shows when it is a favourite; a REPEAT tag when the programme is a repeat of a match | Banner | same |
| Live: "HH:mm  Title  .  subtitle", a progress line for how far the programme is (half the width), and "Next HH:mm Title" | Banner | same |
| Behind live shows "Paused", "Just behind live" (under a minute) or "N min behind live" instead of the programme | Banner | same |
| In a replay shows "From the start  .  HH:mm Title" | Banner | same |
| A hint line (accent) shows under it: for example the "moved to ..." text, the "cannot be rewound" text, the chosen audio name or picture size | Banner: s.hint | same |
| A soccer match on the channel adds the two team logos and the score, with the match clock in red while live or "Full time" | Banner | same |
| At the right it lists the keys: "OK pause . hold OK settings . left channels . right guide . up/down zap" (with "pause & match stats" when a match is on); not shown behind live or in a replay | Banner; R.string.live_keys / live_keys_match | same |
| The banner hides its hint when it hides | LiveActivity.showBanner | same |
| While buffering, or until the stream opened last has played (LiveState.started, also between attempts at a channel that does not start), with no problem a comet-style spinner shows in the middle (not over the guide) | Screen; Spinner | same |
| A problem (no channels, channel down, catch-up failed) shows in the middle in a rounded dark box (24 dp padding, 16 dp radius) | Screen | same |
| Texts: "No channels found. Update the catalog in Settings." / "This channel isn't working right now" / "Catch-up doesn't work for this show" / "Switched to %s: the other version kept stopping" / "This channel can't be rewound" / "No subtitles to switch on: many channels show them in the picture itself" | strings.xml | same |

### Channel list (LiveActivity.kt ChannelList)
| Feature | Where | Port |
| --- | --- | --- |
| Left (or Channels button) opens a three-pane panel that slides in from the left: lists, channels, and the focused channel's schedule | LiveActivity Screen; ChannelList | same |
| Opening it focuses the current channel (after 120 ms) and scrolls so it is the third row | ChannelList: startIndex - 2 | same |
| Left pane: TV guide button, Search button, then the lists: Favorites, each provider category, All channels | ChannelList: groups | same |
| Picking a list shows its channels; it opens on the channel you are watching if it is in it, otherwise at its top | ChannelList: scrollToItem | same |
| Each channel row (60 dp high): number, logo, name, what is on now (loads after 350 ms), version label of the copy that plays on this TV, star if favourite | ChannelList Tile | same |
| The current channel has a lighter row; the focused row turns light with dark text and grows 3% | ChannelList: scale 1.03 | same |
| OK on a channel plays it, makes that list the zap list, closes the panel and shows the banner | LiveActivity.pick | same |
| Holding OK on a channel toggles it as a favourite | ChannelList: onLongClick | same |
| Right pane: the focused channel's name and up to 8 programmes with start time; the first is large with a progress line and description (3 lines) | ChannelList | same |
| A title that appears more than once in the list shows its subtitle or episode to tell them apart | ChannelList | same |
| On the first programme: "Watch from the start" (with a round "Remind, save, follow" button) on channels with catch-up, otherwise just "Remind, save, follow" | ChannelList | same |
| Empty states: "No favorites yet. Hold OK on a channel to add it." / "No channels in this list." / "No guide for this channel." | ChannelList | same |
| Footer line: "OK watch . hold OK: favorite" | R.string.guide_keys | same |
| Back closes the panel | LiveActivity: panel BACK -> close | same |

### TV guide in the player (Timeline.kt, LiveActivity.kt)
| Feature | Where | Port |
| --- | --- | --- |
| Right (or Guide key, or the Guide button) opens the guide full screen over the picture; it opens on the playing channel at the current time | LiveActivity.open(GUIDE); TimelineUi.open | same |
| Layout: the top 40% shows the selected programme (channel, title, time and length, minutes left if live, episode, categories, year, progress, description, picture), the bottom 60% is the grid, and a day strip sits under it | Timeline | same |
| The grid: channels down the left (214 dp column: number, logo, name), 150 minutes of time across, half-hour lines, a red "now" line with a dot | Timeline | same |
| Remote moves a channel row plus a moment in time: up/down keeps the moment and lands on whatever is on then | TimelineUi.move | same |
| Up and Down move one row; Channel up/Page down jump 6 rows down, Channel down/Page up 6 up; rows stop at the ends (no wrap) | LiveActivity guide keys; TimelineUi.move | same |
| Left and Right (and rewind/fast-forward) move to the previous or next programme; with no programme they move half an hour | TimelineUi.move | same |
| Left stops 2 days back (what catch-up still has); right stops 4 days ahead | TimelineUi.open: earliest, latest | same |
| Media next / previous jump a day later or earlier at the same time of day; going back from a future time past now lands on now | TimelineUi.day | same |
| The day strip shows Yesterday-1.. Today, Tomorrow and the days ahead (7 chips), the viewed day lit, with the keys beside it | DayStrip | same |
| Holding OK goes to the day strip, and so does Down on the last channel: there Left and Right go a day back or on (same time of day, today is now), OK, Up or Back return to the channels; a click picks a day | LiveActivity guide keys; TimelineUi.pickDay | same |
| Down again from the days goes to the lists of channels (countries, Sport, Films, ... All channels), a line that only shows while the remote is on the strips: Left and Right put another list in the guide, OK or Back returns to the channels, and a click on a list or on the list's name above the channels works too; the channel being watched stays selected when it is in the list | ListStrip; TimelineUi.toLists | same |
| The time window scrolls half an hour at a time as the cursor nears the end (keeps half an hour of room) | TimelineUi.follow | same |
| Time header labels every half hour; the first label and each midnight include the day name | Timeline | same |
| The guide for each row loads only when the row is on screen; until then a plain placeholder; "Loading guide..." and "No guide for this moment" texts for the selection; rows with nothing show "No guide" | ChannelRow; Timeline | same |
| Short programmes (under 15 min) in a row join into one block with their titles joined by " . " | Timeline.segments | same |
| Past programmes on a channel without catch-up are dimmed ("gone"); with catch-up they stay readable | ChannelRow | same |
| A coloured line under a block marks the genre: sport/football/motorsport green, films amber, news blue, kids/animation pink, series/drama purple, documentaries cyan | Timeline.genreColor | same |
| Blocks too narrow to read show no text (selecting them shows the title above); text appears over 46 dp, a second line (time and episode) over 80 dp; a "<" shows when a programme began before the window | ChannelRow | same |
| Action line under the selected programme: "OK watch" (on now), "OK watch from the beginning" (past, with catch-up), "Already aired" (past, no catch-up), "OK remind, save or follow" (future) | Timeline: action | same |
| OK on a programme that is on now (or no programme) plays that channel and closes the guide; on any other programme it opens the programme page | LiveActivity.guideOk | same |
| Programme page choices: watch the channel, or from the start (catch-up) | LiveActivity: ProgrammePage onWatch/onReplay | same |
| Back or the Guide key closes the guide | LiveActivity | same |
| The picture keeps playing behind; the spinner hides while the guide is open | Screen | same |
| The guide's corner shows the name of the zap list (All channels, Favorites or the category) | LiveActivity.groupName | same |

### Settings panel and other panels (LiveActivity.kt)
| Feature | Where | Port |
| --- | --- | --- |
| Hold OK or Menu opens the settings: a floating glass panel at the right, 360 dp wide, sliding in from the right | LiveActivity SettingsPanel; floatingPanel | same |
| Main page lines (each shows its current value): Channel (only when the match, race or tournament is on more channels), Version (only with more than one copy), Sound, Subtitles, Picture size, Sleep timer, Favorite channel (switch), Alerts for this match (opens the alerts panel; only for an unfinished match on the channel), Show and stream info, Notifications | SettingsPanel MAIN | same |
| Header shows the channel and what is on | PanelHeader(about) | same |
| First line takes focus 80 ms after a page opens | SettingsPanel | same |
| Back inside a sub-page returns to the main page; Back on the main page closes the panel | LiveActivity: panel BACK | same |
| Version page: lists each copy with its label (e.g. 4K, Full HD), channel name when different and "best for this screen" on the first; picking one closes the panel, plays it now and remembers it | SettingsPage.VERSION | same |
| Sound page: lists the tracks with the codec and layout; picking one closes the panel; "Nothing to choose on this channel" when none | SettingsPage.SOUND | player: audio track switching |
| Channel page: the other channels with the same match, race or tournament, each with its language; picking one closes the panel and switches to it. The same channels are listed on the Sound page, under the tracks of this channel | SettingsPage.CHANNEL | same |
| Subtitles page: Off plus the tracks; "No subtitles to switch on..." line when the stream has none (OK returns to main) | SettingsPage.SUBTITLES | player: text track switching |
| Picture size page: Original ("As the channel sends it"), 16:9, 4:3 ("Black bars left and right"), Stretch ("Fills the screen, distorts"), Zoom ("Fills the screen, crops the edges"); stays open so you can compare | SettingsPage.SIZE | same |
| Picture size: 16:9 and 4:3 fill a box of that ratio; Stretch fills; Zoom crops; Original fits | LiveActivity.Picture | player: object-fit contain/fill/cover |
| Sleep timer page: Off, 15, 30, 60, 90 minutes; picking one sets it and returns to main; the main line shows "Stops in N min" | SettingsPage.SLEEP; SleepTimer.STEPS | same |
| One app-wide sleep timer: it keeps counting across films and live TV | SleepTimer | storage |
| Info panel (Info key or "Show and stream info"): slides in at the right, 400 dp; shows channel number and name, programme title, day-time range, episode, subtitle, categories, year, picture, description, "Next HH:mm title"; "No guide for this channel." when none | InfoPanel | same |
| Info panel stream block: Version, Picture (WxH . fps . codec), Bitrate (Mbit/s), Sound, Buffer (seconds), Stalls (count, only above 0) and the last unknown key | InfoPanel | player: video format, bitrate, buffered duration |
| Search panel (Search key or Search button): a channel plays at once, a programme opens its page | LivePanel.SEARCH | same |
| Only one panel is open at a time; opening one hides the banner and bar | LiveActivity.open | same |
| Toggling the same key (Info, Guide, Menu) closes its panel | LiveActivity | same |

### Sport notes, moments and clips (LiveActivity.kt)
| Feature | Where | Port |
| --- | --- | --- |
| Once a minute the soccer match on the channel is looked up; its stats panel and bell appear only after kick-off | Screen LaunchedEffect (delay 60 s) | same |
| A repeat of a match is flagged in the banner and bar | ui.repeatAt | same |
| Moments list refreshes every minute; a new goal or red card gives a note "<moment> . Added to Moments . watch it whenever you like" (OK opens Moments); yellow cards and matches with alerts on give no extra note | Screen LaunchedEffect | same |
| Alert for a followed match: the same card as elsewhere (AlertCard.kt) for 20 s (chosen as a small line: 8 s and no OK; only in Notifications: no note); OK plays the goal or card again (when catch-up exists) or goes to the match's channel | Screen LaunchedEffect (alerts) | same |
| Reminder due ("Starts at HH:mm"): note; OK goes to that channel; on that channel already it says nothing | Screen LaunchedEffect (reminders) | same |
| Notes show top right (top left when a right-hand panel is open), 8 s by default, a newer one replaces the older; a note with an action shows a small OK chip; OK does it, Back dismisses | NoteCard; LiveActivity.note | same |
| Moments saved "for the break" are offered (not started) at half time, full time or when the show ends: note "Half time / Full time / <show> has ended" with "Your saved moments are ready (N) . watch them now", 30 s | Screen LaunchedEffect (queue) | same |
| Watching clips: a "Fetching <label>..." box bottom right with a pulsing dot while it is fetched (waits up to 4 minutes for a very recent goal) | ClipLoading; watchClips | player: fetch a catch-up segment |
| Clips play in a window (40%, 60% or full width) or full screen over the programme, which goes on silent and without picture underneath | ClipWindow; ClipSize | player: second video element (hardware decoder limit) |
| Clip keys: Left/Right (and rewind/ff) 10 s, OK pause/play, Back or Down closes it; Up does nothing; the last clip ending closes it | LiveActivity.dispatchKeyEvent (clip) | same |
| Clip shows a REPLAY badge, its label, "n/N" for several, a thin progress line, and key help ("Left Right 10 s . OK pause . Back to the channel") | ClipWindow | same |
| When a clip cannot be fetched the note "This moment can't be fetched" shows; with an unknown channel "Not known which channel shows this match, so it can't be replayed" | watchClips; replayMoment | same |
| A clip played from catch-up in the programme's place shows a REPLAY badge card top left with its label, a progress line and "Back to live when it ends . Back: live now" | ClipBadge | same |
| Clips are deleted when closed or the screen stops | LiveActivity.closeClip | storage: temporary files |
| Leaving the player (screen stops) closes a clip | LiveActivity.onStop | same |

### Entering the player (LiveActivity.kt)
| Feature | Where | Port |
| --- | --- | --- |
| Opens on a given channel, or the last watched; may open straight into the guide panel or the channel list (from the Live TV page buttons) | LiveActivity.onCreate: Playback.CHANNEL, PANEL | same |
| May open on a programme that already aired, from catch-up, with the bar showing | LiveActivity: REPLAY_START | player: seekable catch-up URL |
| May open from a goal notification and play that moment at once | LiveActivity: EVENT, MOMENT | platform: notifications (android-only; none on web) |
| A voice assistant or the TV's own pause goes through the same pause/resume that tracks lag | LiveActivity: ForwardingPlayer, MediaSession | android-only: system media session; web TV needs the platform's media keys |
| The picture follows the video's frame rate when the TV allows it (Match content frame rate setting; older TVs best fitting mode) | FrameRateMatch | android-only: no frame-rate control on the web; the TV may do it itself |
| The player's own subtitles are hidden; the app draws them (below) | LiveActivity.Picture: hideOwnSubtitles | same |

### Subtitle drawing (Subtitles.kt)
| Feature | Where | Port |
| --- | --- | --- |
| Subtitles are white, medium weight, centred, with a thin black outline and a sharp black drop shadow down-right, no box behind them | Subtitles.kt: Stroke, Shadow | player: custom cue rendering |
| Letter height is 4.6% of screen height; bottom lines sit 8% (minus a quarter letter) from the bottom edge | Subtitles.kt: SIZE, EDGE | same |
| Lines the file places in the top half are drawn at the top (signs, speaker names) | Subtitles.kt.nearTop | player: cue line position |
| Picture-based subtitles (Blu-ray, DVD, broadcast) are shown as they come | Subtitles.kt | player: bitmap cues (often not available on web TVs) |
| Italic, bold and underline are kept; colours and sizes from the file are dropped | Subtitles.kt.annotated | same |

### Look and feel constants
zap_open_delay = 280 ms (LiveSession.kt:214): wait before opening a channel when zapping with up/down
digit_commit_delay = 1400 ms (LiveActivity.kt:362): wait after last digit
digit_max = 4 (LiveActivity.kt:359): digits kept
banner_visible = 5000 ms (LiveActivity.kt:326): banner time; fade in and out
bar_visible = 6000 ms (LiveActivity.kt:333): playback bar time after last key; stays while paused
bar_focus_delay = 80 ms (LiveActivity.kt:727): Play button gets focus
channel_list_focus_delay = 120 ms (LiveActivity.kt:1125); schedule of focused row loads after 300 ms (1171); now-line per row after 350 ms (1156)
skip_step = 30 s (LiveActivity.kt:493-512): rewind / fast forward / left / right
clip_skip_step = 10 s (LiveActivity.kt:423)
ok_hold = repeatCount >= 2 (LiveActivity.kt:432): holding OK opens settings
note_default = 8000 ms (LiveActivity.kt:228); alert note 20000 ms (584); break note 30000 ms (607); reminder note = Reminders.SHOWN_MS
sport_poll = 60000 ms (LiveActivity.kt:553, 569): match, moments
retry_delay = min(8000, 900 * attempt) ms (LiveSession.kt:300)
retry_steps = attempt 2 swaps ts/m3u8; attempt 3 next copy; attempt over 6 with none left = "channel down" (LiveSession.kt:288-297)
stall_rule = 3 stalls in 120000 ms -> lighter copy (LiveSession.kt:312-314)
watchdog = 4 s after having played, 15 s if never started (LiveSession.kt:521)
long_pause = 20000 ms (LiveSession.kt:358): beyond it resume uses catch-up
live_edge = 10000 ms (LiveSession.kt:483): skip within it = live
catchup_minute_rounding = 60000 ms; length clamp 2..360 min + 3 (LiveSession.kt:383-384); replay length clamp 5..360 + 5 (374)
programme_join_gap = 60000 ms (LiveSession.kt:255)
clip = 25000 before, 30000 after, 30000 lag, 3 misses (LiveSession.kt:55-60)
history_save = first after 60000 ms, then every 30000 ms (LiveSession.kt:563)
guide_span = 150 min across, window half-hour steps (Timeline.kt:65); earliest = now - 2 days, latest = now + 4 days (Timeline.kt:89-90); start of window = now - 15 min floored to half hour (88)
guide_channel_column = 214 dp (Timeline.kt:261); row height 54 dp (156); row gap 5 dp (284); top 40% / grid 60% (219, 260); selected picture 240 x 135 dp, radius 12 (254); short programme join under 15 min (165); block radius 10 dp (334); genre line 3 dp high (380); text shows above 46 dp, second line above 80 dp (373, 377)
guide_jump = 6 rows for channel up/down (LiveActivity.kt:468)
channel_list_widths = lists 206 dp, channels 390 dp, schedule takes the rest (LiveActivity.kt:1128, 1134); channel row 60 dp, focused scale 1.03 (1146-1147); logo 44x30 dp; up to 8 programmes (1171)
channel_list_background = horizontal gradient Bg 100% -> 94% at 70% -> 55% (LiveActivity.kt:1127)
settings_panel = 360 dp wide (LiveActivity.kt:791); info panel 400 dp (1052); floatingPanel: radius 22 dp, padding 28 dp, glass alpha 0.74 / 0.82, sheen 0.09 white, rim 0.30 to 0.06 white (Components.kt:1291-1305)
panel_slide = slide in/out by a third of its width plus fade (LiveActivity.kt:644-659)
banner_gradient = transparent to 0xF00A0A24; padding start/end 48, top 72, bottom 40 dp (LiveActivity.kt:986); number displayLarge 44 sp; logo 72x48 dp; team logos 36 dp; progress line 4 dp, half width (1007)
bar_gradient = top 0x99000000 to clear at 25%, clear to 60%, bottom 0xE6000000 (LiveActivity.kt:728); padding 48 dp sides; title headlineLarge 28 sp; Play button 40 dp; progress track 4 dp with 18 dp hit height; live tick 3x14 dp (LiveActivity.kt:750-758)
bar_track_colours = 0x33FFFFFF track, 0x55FFFFFF up to live, accent to position, LiveRed tick (LiveActivity.kt:754-758)
LiveRed = 0xFFE5484D (LiveActivity.kt:865); LIVE badge: 4 dp radius, 7x2 dp padding, labelMedium white
digits_box = displayLarge 44 sp, Bg 85% alpha, radius 16 dp, bottom right 40 dp (LiveActivity.kt:621)
problem_box = headlineMedium 22 sp, Bg 85% alpha, radius 16, padding 24 dp, centred (LiveActivity.kt:618)
note_card = max 440 dp wide, radius 10, padding 14 x 9 dp, Bg 90%, outer 28 dp (LiveActivity.kt:934)
clip_window = widths 40% / 60% / 100%, radius 14 dp (0 full), 16:9, outer padding 40 dp, progress 4 dp (LiveActivity.kt:107, 898-919)
spinner = 46 dp comet, stroke 3.5 dp, rotation 1100 ms linear, tail 110 to 280 degrees over 1400 ms reverse (PlayerActivity.kt:1563-1577)
colours = Bg 0xFF0A0A24, Surface 0xFF15143F, SurfaceHi 0xFF1F1E5A, Line 0xFF2A2960, Accent 0xFF2979FF, AccentSoft 0xFF7FB0FF, Text 0xFFF2F5FC, Soft 0xFFC3C8E0, Muted 0xFF9096B5 (ui/Theme.kt:18-26)
type_scale = displayLarge 44/800, headlineLarge 28/700, headlineMedium 22/700, titleLarge 17/700, titleMedium 15/600, bodyLarge 15/400 lh 22, bodyMedium 13/400 lh 18, labelLarge 14/600, labelMedium 12/600, labelSmall 11/700 (ui/Theme.kt:38-48)
subtitles = size 4.6% of height, edge 8%, outline 5.5% of letter, shadow offset 6% / 8% of letter at 90% black, side padding 10% of width (Subtitles.kt:82-108, 142-143)
genre_colours = sport 0xFF3FB950, film 0xFFE5A50A, news 0xFF58A6FF, kids 0xFFDB61A2, series 0xFFA371F7, documentary 0xFF39C5CF (Timeline.kt:186-190)
live_buffer = start playing at 1500 ms of picture, rebuffer to 4000 ms, min 8000 ms, max 300000 ms, 72 MB cap (Playback.kt:238)
network = connect 12 s, read 20 s, load retry up to 12 times, delay capped at 900 ms (Playback.kt:199-212)

### Player needs
| Need | Kotlin place |
| --- | --- |
| Play MPEG-TS live streams over plain HTTP (no CORS, redirects across http and https allowed), and HLS (.m3u8) as the second-attempt format | Playback.player (DefaultHttpDataSource, setAllowCrossProtocolRedirects); LiveSession.retry |
| Live streams must play at exactly 1x speed (no speed-up to catch up with live) | Playback.item: LiveConfiguration min/max speed 1 |
| TS tolerant of non-IDR keyframes and access-unit detection | Playback.player: TsExtractorFlags |
| Start after 1.5 s of buffered picture; after a stall wait for 4 s; buffer up to 5 minutes while paused so a short pause resumes from memory | Playback.player: DefaultLoadControl |
| Seek back in the live buffer (a few seconds to minutes) when the channel has no archive | LiveSession.skip: isCurrentMediaItemSeekable, seekTo |
| Open catch-up (timeshift) URL at a start minute and length, seek inside it by milliseconds, report its duration and position | LiveSession.openShift, skip, replay |
| Pause and resume; stop (close the connection) rather than pause when leaving | LiveSession.pause/resume/detach |
| Stop and re-prepare the same item and seek to where it was (watchdog, clip hold) | LiveSession.unstick, hold |
| Playback state events: buffering, ready, ended; error with codes for decoder failures (init, query, format exceeds, unsupported, decoding failed) | LiveSession.player listener; undecodable |
| Report which tracks the TV can decode, and detect an unsupported video track | LiveSession.onTracksChanged: isTypeSupported |
| List audio and text tracks with language, label, codec, channel count, forced and SDH flags; select one; disable the text type; remember by language | LiveSession.readTracks, applySaved |
| Preferred audio language: device language, Dutch; main role, never audio description; prefer the highest-bitrate variant of an adaptive stream at once | Playback.player: preferredAudioLanguages, ROLE_FLAG_MAIN, setForceHighestSupportedBitrate |
| Preferred subtitle language Dutch; no undetermined-language text track chosen by itself | Playback.player |
| Embedded subtitle cues as text with line position and italic/bold/underline, and as bitmaps | Subtitles.kt: onCues |
| Dolby AC-3, E-AC-3 and DTS sound (passthrough, or decode when the TV cannot) | Playback.player: renderers / FFmpeg extension |
| Video format at runtime: width, height, frame rate, mime or codec, bitrate; audio format; buffered duration; buffered position | LiveSession.readStats, unstick |
| Video track can be switched off and on while audio continues (a clip over the programme) and volume 0 or 1 | LiveSession.picture, mute |
| A second player for a clip at the same time as the programme (hardware decoder limit means software decode may be needed) | LiveActivity.ClipWindow; Playback.player(software) |
| Picture modes: fit, fill (stretch), zoom (crop), fixed 16:9 and 4:3 boxes | LiveActivity.Picture |
| Frame-rate matching of the display to the video (optional) | FrameRateMatch |
| Hardware decoder preferred; software decoder fallback allowed for audio only (video stays on the box's decoders) | Playback.player: buildVideoRenderers EXTENSION_RENDERER_MODE_OFF |
| Media-key and voice-assistant pause/play routed to the app's own handler | LiveActivity.onCreate: ForwardingPlayer |
| Audio focus: the programme keeps it while a clip plays over it | LiveActivity.ClipWindow |
| Keep the screen awake only while playing or loading | LiveActivity.keepOn |
| Set media title and subtitle for the TV's now-playing display | Playback.item: MediaMetadata |
