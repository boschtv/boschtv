## Login, profiles, settings, updates, start-up
### First start and login screen
| Feature | Where | Port |
| --- | --- | --- |
| With no saved login, the app opens on the login screen: logo and "boschtv" wordmark, the title "Log in with your IPTV subscription", three fields and a Log in button on the left, a QR code on the right | Login.kt: LoginScreen | same |
| Fields in order: Server (hint "Server, for example http://example.com"), Username, Password; the password shows as dots, also when it arrived from the phone | Login.kt: Field, secret | same |
| Focus starts on the Log in button 200 ms after the screen opens (not on a field), so a phone login or a quick OK works | Login.kt: LaunchedEffect first.requestFocus | same |
| Up/Down move between the fields and the button instead of moving the cursor inside the text; Next on the keyboard goes to the next field, Done on the last | Login.kt: Field onPreviewKeyEvent, ImeAction | same |
| Focused field gets a white 2 dp border, unfocused a dark-blue one; the empty field shows its hint in muted text | Login.kt: Field | same |
| Typing uses the TV's own on-screen keyboard (URI keyboard for server, password keyboard for password, no autocorrect); the web version needs its own on-screen keyboard or the TV's input | Login.kt: Field keyboardOptions | platform: TV text input / on-screen keyboard |
| The server may be typed without "http://": a missing scheme becomes "http://", a trailing "/" is dropped; username and password are trimmed | Xtream.kt: Source.of, normalizeHost | same |
| Log in with any field empty shows "Enter server, username and password." and does nothing else | Login.kt: login, R.string.fill_in | same |
| Pressing Log in while busy, or after the provider already accepted, is ignored | Login.kt: login | same |
| While checking, the button reads "Busy…" and the status line reads "Logging in…" | Login.kt: login, Pill | same |
| The login is checked first with the provider's account call (plain player_api.php with username and password); a failed check shows "That didn't work: <reason>" in soft blue under the button | Login.kt: login; Xtream.kt: account | player: plain-HTTP fetch to the provider (mixed content / CORS may block it in a browser; needs a platform proxy or the TV's relaxed network rules) |
| Reason texts: "Username or password is incorrect" (auth = 0), "Subscription has expired" (status expired/disabled/banned, or expiry date in the past), "No valid answer from the server" (no user info), "Server returned error <code>" (non-200), "unknown error", or the network error's own message | Xtream.kt: account, get; Login.kt | same |
| A provider answer cut short (empty body) counts as "no valid answer" | Xtream.kt: get EOFException | same |
| A good login (active account) goes straight to the language question; the catalog is not loaded yet | Login.kt: login, accepted | same |
| Account info read: expiry date (shown as a date in Settings), max connections (default 1), trial flag, allowed output formats, the provider server's time zone (used for catch-up addresses; Europe/Amsterdam when unknown) | Xtream.kt: Account | same |
| Requests carry the user agent "BoschTV/2.0 (Android TV)" | Xtream.kt: USER_AGENT | platform: a web app usually cannot set User-Agent |
| After the provider accepts, the screen is the language step (see next group); Continue starts the catalog build | Login.kt: LanguageStep, load | same |
| While the catalog builds on the login screen: the button stays "Busy…"; below it a message and percentage ("<message>  NN%"), a 6 dp rounded progress bar (min 2% filled) and the note "The first time takes a minute or two. After that, updates happen by themselves." | Login.kt: LoginScreen busy branch | same |
| If the catalog build fails the login screen returns with "That didn't work: <error>" and the typed values kept; the login is not saved | Login.kt: load | same |
| On success the login is saved and the app continues to the profile or home screen (refreshIfStale runs) | Login.kt: load | same |
| Back on the login screen at first start does nothing special (leaves the app); with "add" mode Back closes the screen without adding | Login.kt: BackHandler(add) | same |
| Add mode (from Settings): title "Add another IPTV subscription"; Log in only checks the login, saves it next to the others and the app switches to it; its catalog is built afterwards (full-screen "Building your catalog" bar) and no language question is asked | Login.kt: login add branch | same |
| Add mode failure: "That didn't work: <reason>" under the button | Login.kt: login | same |
| A subscription already on the TV (same server and username) is not duplicated: it keeps its place and takes the new password | Subscriptions.kt: with | same |
| A subscription whose catalog is being built (after adding, or when a catalog is missing) shows a full-screen "Building your catalog" with the same message, percentage, bar and first-time note, side margins 240 dp | Login.kt: CatalogProgress | same |

### Login from a phone (QR code and page served by the TV)
| Feature | Where | Port |
| --- | --- | --- |
| While the login screen is open the TV runs a tiny web server on port 8765 on the local network; it stops when the screen closes | SetupServer.kt: start, stop | android-only: web apps cannot listen on a port; closest equivalent is a short code or QR to a public static page that sends the login to the TV through a relay the owner does not have, so offer typing, a paste box and the TV's own phone-input features instead |
| The right side shows a 220 dp QR code (white rounded 16 dp box, 14 dp padding, dark-blue modules) for http://<TV's LAN IP>:8765, with "Easier: scan with your phone" and "Paste your provider's link there. Your phone must be on the same Wi-Fi network." plus the address | Login.kt: LoginScreen right column, qrBitmap | platform: needs a local address; QR drawing itself is same |
| The QR column is left out when the TV has no local IPv4 address | Login.kt: address != null | same |
| The phone page is a dark single-column page (max 480 px) titled "Set up BoschTV", with a link box ("Paste your IPTV link (Xtream or M3U)"), then "Or enter the details separately:" and Server (placeholder http://example.com), Username, Password fields, and a "Send to the TV" button | SetupServer.kt: page, IptvForm | android-only: no local server |
| After sending, the phone page shows "Sent. Look at your TV." and the TV fills the three fields and logs in at once | SetupServer.kt: IptvForm.submit; Login.kt | android-only |
| Sending an empty or unreadable form shows "Enter a link, or server, username and password." on the phone | SetupServer.kt: IptvForm.submit | android-only |
| Pasted links are understood in two ways: any http(s) link with username= and password= query values (Xtream get.php or M3U link; the address becomes scheme + host + port), or three labelled lines (server/host/url/portal, username/user/login/gebruikersnaam, password/pass/wachtwoord, with ":" or "=") | CredentialParser.kt: parse | same |
| The first link in the pasted text that has both username and password wins; other text around it is ignored | CredentialParser.kt: parse | same |
| The same one-page server also serves the OpenSubtitles sign-in form (title "OpenSubtitles account", username and password; the email address is refused with a hint to use the username) | SetupServer.kt: SubtitlesForm | android-only |
| The page language follows the TV's language; text is escaped | SetupServer.kt: page, esc | same |
| Only 16 KB of a form is read; a request times out after 8 s | SetupServer.kt: handle | android-only |

### Language question after first login
| Feature | Where | Port |
| --- | --- | --- |
| After the first accepted login a full screen asks "Your language"; it explains that subtitles and the provider's films, series and channels in this language come first and that the sound stays as made | Login.kt: LanguageStep | same |
| A second line in soft blue: "Watching English films with subtitles? Then choose the language of the subtitles." | Login.kt: LanguageStep | same |
| The two lists of Settings as small tiles in order: languages for films and series, countries for TV, each with Add and Reorder | Login.kt: LanguageStep; Choices.kt | same |
| The lists start from the TV's own language and country, and focus starts on Continue after 200 ms | Login.kt: startFromDeviceLanguage | platform: TV language (navigator.language / platform locale API) |
| A change is saved at once; Continue starts the catalog build; "You can change this later in Settings." | Login.kt: LanguageStep | same |
| This step is shown only on a first login (not when adding a subscription) | Login.kt: login | same |

### Profiles: picker ("Who's watching?")
| Feature | Where | Port |
| --- | --- | --- |
| The app does not ask who is watching at start: it opens for the profile that watched last (the profile made first if none was ever chosen or the chosen one is gone). The picker opens only from the avatar button at the right end of the top bar | MainActivity.kt: Root, ProfileButton; Profiles.kt (data): active | same |
| Top-bar avatar button is a 40 dp rounded (12 dp) avatar, with a focus ring, and the screen-reader label "<name>, Switch profile"; Right from the last top-bar item wraps to the first | MainActivity.kt: ProfileButton, TopBar | same |
| The picker covers the app full screen on the dark background: title "Who's watching?" (34 sp bold), 44 dp gap, a row of 112 dp avatar tiles (20 dp gaps), 44 dp gap, a "Manage profiles" pill, and the note "History, My List and recommendations are kept per profile." | Profiles.kt (ui): ProfilesScreen, TILE | same |
| Focus starts on the tile of the profile that is watching (or the one just made or edited), 80 ms after opening | Profiles.kt (ui): focusId, LaunchedEffect | same |
| Each tile is a rounded square (corner = 28% of size) avatar with the name below (one line, ellipsis); the name is muted and turns bright when focused; the focused tile grows to 1.1x | Profiles.kt (ui): ProfileTile | same |
| OK on a tile picks that profile, saves it as the one watching and closes the picker; the main screens restart on that profile's Home with its own rows (and its own kids rule) | Profiles.kt (ui): ProfilesScreen; MainActivity.kt: key(me.id, me.kids) | same |
| "Reorder" next to "Manage profiles", from two profiles on: OK picks a profile up, left and right move it, OK puts it down, Back puts it back where it was; Done or Back ends it. Picked up, a profile is 1.22x with a white arrow over each edge it can go to, the others are at 40%, and the line below says what to do. Saved when it is put down, and synced: every device of the household shows the same order. The phone has the same button; there a finger drags a profile | Profiles.kt (ui): Picker, ProfileTile; data/Profiles.kt: move; Reconciler.kt | same |
| Picking a different profile also republishes the Google TV "Continue watching" row for that profile | App.kt: AppContainer.init | android-only: Watch Next row; no web equivalent |
| An "Add profile" tile (dashed-style outlined tile with a plus) follows the profiles, until there are 8 | Profiles.kt (ui): AddTile; data/Profiles.kt: MAX = 8 | same |
| "Manage profiles" switches the picker into edit mode: title becomes "Manage profiles", each avatar gets a dark overlay with a pencil icon, OK opens the editor instead of picking; the pill becomes "Done" with a check icon | Profiles.kt (ui): managing | same |
| Back: closes the editor if open, else leaves manage mode, else closes the picker and returns to where you were | Profiles.kt (ui): BackHandler | same |
| There is always at least one profile: the first start creates a profile named "Me" with the first avatar and colour 0 | data/Profiles.kt: init | same |

### Profiles: editor
| Feature | Where | Port |
| --- | --- | --- |
| Editor layout: on the left a 200 dp avatar preview, the name under it and three full-width buttons (Save primary with check, Cancel, Delete profile); on the right a scrollable form titled "New profile" or "Edit profile" | Profiles.kt (ui): ProfileEditor | same |
| Focus starts on the Name field 80 ms after opening, also for a new profile | Profiles.kt (ui): nameField | same |
| Name field is 440 dp wide, max 20 characters, trimmed on save; the keyboard's check mark hides the keyboard and jumps focus to Save | Profiles.kt (ui): Field onDone; data/Profiles.kt: MAX_NAME | platform: TV text input |
| A new profile starts with the first avatar and the first colour that no other profile on this TV uses (random when all are taken) | Profiles.kt (ui): Avatars.fresh | same |
| Avatar picker has tabs (a scrolling row of 56x44 dp pills, 6 dp gaps): four illustrated sets (Bottts, Avataaars, Fun Emoji, Pixel Art, 16 each), six emoji sets (16 each) and a last "Aa" tab for the first letter of the name | Profiles.kt (ui): Avatars.groups, LazyRow | same |
| Each tab shows its 16 choices in two rows of 8 (48 dp tiles, 8 dp gaps); the chosen one has the blue accent background; the picker opens on the tab of the current avatar | Profiles.kt (ui): FlowRow maxItemsInEachRow = 8, groupOf | same |
| The "Aa" tab chooses the letter avatar at once and shows a 104 dp tile with the name's first letter in capitals ("A" when empty); the avatar then follows the name | Profiles.kt (ui): LETTER | same |
| Right from the "Aa" tab goes nowhere (the row does not wrap) | Profiles.kt (ui): focusProperties right = Cancel | same |
| Colour row: ten 40 dp round gradients (blue-violet, pink-orange, teal-sky, gold-orange, purple-pink, green-lime, red-plum, slate, midnight-cyan, black-gold); the chosen one has a white check | Profiles.kt (ui): Avatars.gradients | same |
| "Kids profile" switch (On/Off pill, 72 dp wide) with the hint "Home, Movies, Series and Search only show children's titles."; default off | Profiles.kt (ui): ProfileEditor kids; ProfileEntity.kids | same |
| Save with an empty name shows "Give the profile a name first." in soft blue and focuses the Name field; the note clears when typing | Profiles.kt (ui): name_needed | same |
| Save writes the profile, returns to the picker and focus lands on that profile's tile | Profiles.kt (ui): onDone(saved id) | same |
| Cancel discards the changes and returns to the picker | Profiles.kt (ui): Cancel | same |
| Delete profile is offered only for an existing profile when more than one exists; first press turns the button into "Sure? Press again" and shows "Its watch history, My List, thumbs and favourite channels go with it."; second press deletes | Profiles.kt (ui): confirmDelete, canDelete | same |
| Deleting removes that profile's progress, hidden titles, My List, ratings and favourite channels in one step; the last profile can never be deleted | data/Profiles.kt: delete | storage |
| A profile that is deleted while active hands the "watching" role to the first remaining profile | data/Profiles.kt: active | same |
| Illustrated avatars are SVG files shipped with the app (credit in Settings > App > Credits) | Profiles.kt (ui): Avatars.asset; strings avatar_credit | same |
| Emoji are limited to Unicode 11 or older so older TVs can draw them | Profiles.kt (ui): Avatars.groups | same |

### What is kept per profile
| Feature | Where | Port |
| --- | --- | --- |
| Per profile: watch progress and history (position, finished flag), titles hidden from Continue watching, My List, thumbs up/down, favourite live channels, Live TV watch history, reminders and saved programmes | UserDatabase.kt: tables progress, hidden, my_list, ratings, favorites, live_history, reminders, live_saved | storage |
| Per profile: name, avatar, colour, kids flag; the profile list is ordered by creation time | UserDatabase.kt: ProfileEntity | storage |
| Per TV (shared by all profiles): subscription, content language and its switches, previews, "Still watching?", start on Live, OpenSubtitles choices, per-channel picture size/version/audio/subtitle choice | Prefs.kt; UserDatabase.kt: channel_settings | storage |
| History is keyed by title key and season/episode, not by the provider's ids, so it still matches after changing provider; a stored film version is only used while the catalog still has it | UserDatabase.kt: ContentIds, ProgressEntity | same |
| A title hidden from Continue watching comes back when something of it is watched again or a new episode arrives after the hide time | UserDatabase.kt: HiddenEntity | same |
| Favourite channels are remembered by channel name (with the guide id as backup) so they survive another provider | UserDatabase.kt: FavoriteEntity | same |
| Clearing watch history (Settings > App) clears the active profile's history only | Settings.kt: clear_history; Library.clearHistory | same |
| On first run after upgrading from before 2.6, the old household history, My List, thumbs and favourites move into profile 1 once | LegacyImport.kt: run | android-only: one-time Android database migration; a web port starts empty |

### Settings: layout and navigation
| Feature | Where | Port |
| --- | --- | --- |
| Settings is a tab in the top bar (gear icon) with two columns: a 230 dp list of subjects on the left under the title "Settings", the open subject on the right; start margin EDGE, top 84 dp, 28 dp between columns | Settings.kt: SettingsScreen | same |
| Subjects in order, each with an icon: What you want to see, Playback, Your stats, Subscription, Devices (only when sync is in the build), App | Settings.kt: Section | same |
| Opens on What you want to see (and remembers the open subject across rotation/recreation) | Settings.kt: rememberSaveable | same |
| Moving focus down the list opens each subject at once (no OK needed); the open one has a lighter blue-dark row; the focused row turns white with dark text and grows to 1.02x; rows are 40 dp high | Settings.kt: Tile onFocus | same |
| Right from a subject goes to its first line, whatever stands beside the remote; coming back from the right, or down from the top bar, lands on the open subject | Settings.kt: first, focusProperties enter | same |
| The right column scrolls with the line in focus about a third from the top. Lines stand in groups with a small heading: a switch, something that happens at once, or one that opens the panel at the right (arrow at its end), each with what it does in small text below its name | Settings.kt: Group, Opens; ChoiceRow | same |
| What cannot be undone (log out, clear the watch history) opens a panel that says what goes and what stays, with Cancel first | Settings.kt: SurePanel | same |
| A closing panel gives the remote back to the line that opened it | Choices.kt: Panels | same |
| "Your stats": for the active profile since 1 January 2027, from every device of the household when it is linked: time, films, episodes and Live TV, when it was watched, genres, channels, the longest day and the titles watched most. Every figure and chart is a stop for the remote, so the page scrolls block by block down to the posters, which open their title page; with nothing watched yet it says so | StatsPage.kt; Stats.kt | same |
| A small blue dot sits on the settings gear while a newer version is waiting | MainActivity.kt: TopBar updateWaiting | same |

### Settings: Subscription
| Feature | Where | Port |
| --- | --- | --- |
| The subscription in use stands first with a check: its server (without http://), and under it the user, "valid until" (a date, with "(trial)" when it is one) and how many screens at once | Settings.kt: SubscriptionSection | same |
| When the provider reports a problem (expired, disabled, banned) its message ("Subscription has expired") shows in soft blue | Settings.kt: account.problem; Prefs.kt: saveAccount | same |
| Every other saved subscription is a line that opens a panel: switch to it, or forget it, each with what that does | Settings.kt: OtherSubscription | same |
| Switching restarts the whole app on that subscription's own catalog; history, My List and profiles go along | App.kt: switchTo, restart | android-only: restart; a web app reloads the page and opens the other catalog database |
| Forgetting removes the saved login and deletes that subscription's catalog; the one in use cannot be forgotten | App.kt: forget; Prefs.kt: removeSubscription | storage |
| "Add a subscription" (plus icon) opens the add-mode login screen over everything; Back closes it | Settings.kt; Login.kt | same |
| Switching clears everything learned about the old provider (expiry, connections, trial, problem, server zone, live format, last sync, guide times, last channel and group) | Prefs.kt: LEARNED, activate | same |

### Settings: Catalog
| Feature | Where | Port |
| --- | --- | --- |
| Part of Subscription, as the group "Library": "Update" with at its end when that last happened ("16:02", "Yesterday 16:02", "28 Dec 16:02"), the percentage while it runs, or that it never did; below it what is being done, why it failed, or that it goes by itself | Settings.kt: SubscriptionSection; moment | same |
| Pressing it forces a catalog update; its progress also shows as a small pill "Updating NN%" bottom right on every screen while it runs | Settings.kt; MainActivity.kt: SyncBadge | same |
| Background updates show nothing on screen (they also run while the TV is off) | MainActivity.kt: SyncBadge | same |
| "What was found" opens a panel with how well the last update understood the provider's catalog | Settings.kt: syncReport | same |
| Nothing about the Google TV home screen: that row is filled by itself | App.kt: watchNext | android-only: Google TV Watch Next row; no web TV equivalent |

### Settings: What you want to see (content languages)
| Feature | Where | Port |
| --- | --- | --- |
| Two short lists in the viewer's own order, "languages for films and series" and "countries for TV", as small tiles 34 dp high with their place and name, then Add | Choices.kt: OrderedChoices, OrderTile | same |
| OK on a tile opens a panel to take it away (the last one always stays); for a country also "All channels" or "Sport only", which then stands on its tile | Choices.kt: OnePanel, CountryChoices | same |
| Reorder works as on the Google TV home screen: OK picks a tile up (larger, with a ring and arrows to where it can go), left and right move it, OK puts it down, Back puts it back, and Done ends it. The rest of the page is dimmed and out of reach meanwhile | Choices.kt: Moving, aside | same |
| Add opens a panel with what is not chosen yet: first what the provider has, most of it on top with how much, then the others by name. The new one comes last | Choices.kt: AddPanel | same |
| The catalog is updated 4 seconds after the last change | App.kt: contentChanged | same |
| "Hide scores" is a switch below the two lists | Settings.kt: ContentSection | same |
| About fifty languages and a hundred countries (names in the app language); the countries this provider has channels of come first | Language.kt: choices; Country.kt; Texts.kt | same |
| Defaults: the TV's language and English, the TV's country and British sport; an install from before the lists keeps what it had | Taxonomy.kt: ContentPrefs.start, legacy; Prefs.kt | platform: TV locale |

### Settings: Playback
| Feature | Where | Port |
| --- | --- | --- |
| Switch "Ask 'Still watching?'" ("After three episodes in a row without touching the remote."), default on | Settings.kt: sleepCheck; Prefs.kt: SLEEP_CHECK | same |
| "Frame rate" opens a panel about matching the film's frame rate through the TV's own display settings | Settings.kt: frame_rate_note | player: frame-rate matching only if the TV browser allows it; reword per platform |
| "Previews" heading: switch "Play a preview when resting on a title", default on | Settings.kt: previews_on; Prefs.kt: PREVIEWS | player: a second video element at the same time |
| "Previews with sound" switch appears only while previews are on, default on | Settings.kt: previews_sound | player: second video with audio |
| The subtitles below are the last group of this subject | Settings.kt: PlaybackSection | same |

### Settings: Subtitles (OpenSubtitles)
| Feature | Where | Port |
| --- | --- | --- |
| If the build has no OpenSubtitles key this group only says "This build has no OpenSubtitles key, so subtitles are not downloaded." | Settings.kt: PlaybackSection, SubtitlesAccount | same |
| Switch "Download missing subtitles" ("From OpenSubtitles, only when a film or episode has none in your language."), default on | Settings.kt; OnlineSubtitles.kt: OFF | same |
| "OpenSubtitles account" is a line with the name that is signed in, and opens a panel with the hint: without an account the household gets 5 downloads a day; with a free account 20 | Settings.kt | same |
| When no downloads are left: "No downloads left until HH:mm." in soft blue | Settings.kt: os_none_left_until | same |
| Sign-in form: username field (hint "OpenSubtitles username (not your email)"), password field, "Sign in" pill (shows "Busy…", then status "Logging in…") | Settings.kt: signIn | same |
| An email address in the username is refused with a long hint to use the username; wrong login gives "Wrong username or password."; network trouble gives "Could not reach OpenSubtitles. Try again later." | Settings.kt: signIn; strings os_* | same |
| A QR code (150 dp) and "Or scan with your phone" lets the sign-in be typed on the phone (page "OpenSubtitles account") | Settings.kt; SetupServer.kt: SubtitlesForm | android-only: local server |
| Signed in: shows User, "Downloads today: N of M left" (… while loading) and a "Sign out" pill | Settings.kt | same |
| Manual subtitle timing offsets per film are kept | OnlineSubtitles.kt: OFFSET | storage |

### Settings: Data and logout
| Feature | Where | Port |
| --- | --- | --- |
| "Clear watch history" (subject App) asks first in a panel, with the name of the profile; then the active profile's history is gone | Settings.kt: AppSection, SurePanel | same |
| "Log out" (subject Subscription) asks first in a panel that says what stays | Settings.kt: SubscriptionSection, SurePanel | same |
| Logging out forgets this subscription, its catalog and what was learned about the provider; it keeps profiles, history, My List, thumbs, favourite channels, language and switches, previews, sleep check, and who is watching | App.kt: logout; Prefs.kt: logout | same |
| An install from before the language setting existed is written down as Dutch before logout so the next login does not switch language | Prefs.kt: logout | same |
| If another subscription is saved, logout hands over to it and the app restarts on it; otherwise the login screen appears (the typed language question comes again only if no language was ever saved) | App.kt: logout; Prefs.kt | same |
| After logout the Google TV Continue watching row is republished empty | App.kt: logout | android-only: Watch Next |

### Settings: App and updates
| Feature | Where | Port |
| --- | --- | --- |
| First the language of the app itself (a panel; "as the device" or one of its own), then the version with the check for updates, the watch history, and "Credits": a panel with the open-source line (GPL-3.0, GitHub link), the TMDB / JustWatch / intro-skip credit and the avatar credit | Settings.kt: AppSection | same |
| "Check for updates" line with the version at its end (only when the build has an update address) with a status: "Checking…", "You have the latest version", "Downloading… NN%", or the failure text "Checking failed" / "Download failed" | Settings.kt; Updater.kt | android-only: web TV apps update through the store; closest equivalent is a "new version available" note from the store or a version file check |
| When an update was found the line reads "Update to <version>"; pressing it downloads and installs | Settings.kt; Updater.kt: install | android-only |

### App updates (how the updater works)
| Feature | Where | Port |
| --- | --- | --- |
| The app reads a small JSON file (versionCode, versionName, apk address, notes, optional compilation profiles) next to the release and offers the update when its versionCode is higher | Updater.kt: check | android-only: store updates on LG/Samsung/VIDAA; at most a "newer version exists" notice from a version file |
| A check happens at app start (with the catalog refresh), at most once every 3 hours, and when forced from Settings; caches are bypassed; a failed quiet check shows nothing | Updater.kt: check, lastCheck | android-only |
| A background job checks every 4 hours when the network is up, also when the app is closed | UpdateWorker.kt | android-only: no work while closed |
| From Android 12, if this app installed the current version itself, a new version installs on its own, only while the app is off screen (30 s after it left the screen, or from the 4-hour job); it never restarts under you | Updater.kt: autoUpdate, canUpdateSilently; App.kt: lifecycle callbacks | android-only |
| A first copy installed from Downloader or a computer still asks for confirmation through Android's installer; the app shows that screen (not for background installs) | Updater.kt: InstallResult | android-only |
| A faster-starting compilation profile (.dm file) is downloaded with the APK when the release has one | Updater.kt: dm | android-only |
| Update window: when a newer version is offered within the first 45 s after the app opens, while still on Home with nothing opened, a centred 560 dp card appears over a dimmed screen: logo, "BoschTV <version> is here", the release notes (max 6 lines), "Your login, progress and list are kept.", and buttons "Update now" (focused, primary) and "Later" | MainActivity.kt: promptAllowed, UpdatePrompt | android-only (store handles it); a "what's new" card could be kept |
| "Later" hides the window for 24 hours for that version; the dot on the settings gear stays | Prefs.kt: snoozeUpdate; MainActivity.kt: later | same |
| Opening any page or another tab, or waiting past 45 s, stops the window from appearing later; only the gear dot shows | MainActivity.kt: promptAllowed | same |
| While downloading, the card shows "BoschTV <version> is downloading", a 6 dp progress bar and "Android will then ask whether to install it." | MainActivity.kt: UpdatePrompt | android-only |
| After the download the update stays offered until the new version runs; a failed download shows "Download failed" in Settings | Updater.kt: install | android-only |

### Google TV home screen (Watch Next) and launch links
| Feature | Where | Port |
| --- | --- | --- |
| Up to 15 titles from Continue watching are published to the Google TV "Continue watching" row: film or episode type, title, description, year, season/episode number and title, 16:9 picture (episode image, else backdrop, else poster), duration and playback position | WatchNext.kt: publish | android-only: Google TV Watch Next; closest web equivalent is none on LG/Samsung/VIDAA |
| A title that has progress shows as "continue" (with a progress bar), one without as "next"; entries no longer in Continue watching are removed; existing ones are updated in place | WatchNext.kt | android-only |
| Publishing runs when Settings > Catalog opens, after catalog refreshes, after logout and when another profile starts watching | Settings.kt; App.kt | android-only |
| Choosing a tile opens boschtv://play?key=<title> which resumes straight into the player (the title's page underneath, so Back lands on it) | WatchNext.kt; MainActivity.kt: deepLink | platform: deep links (webOS launch params, Tizen app control, VIDAA launch args) |
| boschtv://live opens Live TV; boschtv://search?q=<words> opens Search with the words filled in; a spoken search from the Assistant ("search for Dune on BoschTV") does the same | MainActivity.kt: link, deepLink | platform: voice search and launch parameters |

### Start-up and background work
| Feature | Where | Port |
| --- | --- | --- |
| Start-up order: texts are initialised in the TV's language, the app opens its settings store and reads which subscription is in use (this decides which catalog database opens), then the people database (profiles, history), then the HTTP client | App.kt: AppContainer, App.onCreate | same |
| The old pre-2.0 database is deleted in the background; the catalog sync job is scheduled; sport alerts, reminders and notifications start; the 4-hour update job is scheduled; screen-visibility tracking starts | App.kt: onCreate | platform: no background work while closed on web TVs |
| What the user sees first: a blank dark screen until the login state is read; no login = login screen; adding a subscription = add login screen; empty catalog while building = full-screen "Building your catalog"; profiles not loaded yet = blank dark screen; then Main | MainActivity.kt: Root | same |
| Main opens on the tab where the app was left: Home, or Live TV if the app was last left there (stored on every tab change) | MainActivity.kt: Main; Prefs.kt: START_LIVE | same |
| On open: the update check, service logos and (when the catalog is empty or asked for) the catalog download start at once; with a catalog, everything else waits 60 s after opening (someone is probably about to choose) | App.kt: refreshIfStale, START_GRACE_MS | same |
| Catalog update rule: not before 6 hours since the last full update, unless the catalog was made with an older reading of names or an update was cut off; at 3 days overdue it runs anyway; otherwise it waits until nothing plays and the app is past its first minute | Watching.kt: catalogUpdate (CATALOG_DUE_MS, CATALOG_OVERDUE_MS) | same |
| A catalog update that has started always finishes, even if something starts playing | App.kt: refreshIfStale | same |
| The free programme guide for the viewer's country refreshes every 6 hours (retry after 1 hour when offline) and after a catalog update, also while something plays | App.kt: refreshFreeGuide | same |
| The provider's full programme guide downloads at most every 12 hours, only while nothing plays, and stops if playback starts | App.kt: refreshGuide | same |
| Trending lists, TMDB lookups (first batch of 4000) and enrichment (200 titles) run after the app is idle; screens rebuild after the first TMDB batch | App.kt: refreshExtras | same |
| A background job every 8 hours (network needed) updates the catalog and the extras when nothing plays and the app did not just open; it retries later if the TV just woke up | Sync.kt: SyncWorker | android-only: no work while closed; do these on app start instead |
| Every sport alert also goes into the notifications list | App.kt: onCreate | same |
| Images are cached (memory 20% of RAM, disk 300 MB) with a 120 ms cross-fade; images time out after 20 s | App.kt: newImageLoader | platform: browser image cache |
| Network: connect timeout 10 s, read timeout 180 s (the full film list is tens of MB), retry on connection failure | App.kt: http | player/platform: fetch with long timeouts |

### Stored data
| Key or table | Type | Default | Scope |
| --- | --- | --- | --- |
| host, user, pass | text x3 | empty | device; the login in use |
| subscriptions | text, one line per subscription (id, host, user, password, URL-encoded) | empty (an old single login counts as id 0) | device |
| active_subscription | number | 0 | device |
| languages | text (language names, in order) | TV language and English at first login | device |
| tv_countries | text (country codes, in order, ":sport" behind one that is sport only) | TV country and UK sport at first login | device |
| country_counts | text (channels per country of the provider) | empty | device |
| home_language | text (language name); only read, as the first language of an install from before the lists | - | device |
| english, belgian, english_live | yes/no; only read, to make the lists of an old install | - | device |
| previews | yes/no | yes | device |
| preview_sound | yes/no | yes | device |
| sleep_check | yes/no | yes | device |
| profile | number (id of who is watching) | none (the profile made first) | device |
| start_live | yes/no | no | device |
| update_snooze | text "version\|until-ms" | none | device |
| expires, max_conn, trial, problem | number, number, yes/no, text | none, 1, no, none | device, cleared on provider change |
| server_zone | text | none (Europe/Amsterdam used) | device, cleared on provider change |
| live_format | text ts or m3u8 | ts | device, cleared on provider change |
| last_sync, synced_by, catalog_format, sync_unfinished, sync_report | numbers, text, yes/no | 0 / none | device, cleared on provider change |
| tmdb_rules_5_at, last_trends, last_guide_v3, last_free_guide_v3 | numbers (times) | 0 / set at first run | device (guide times cleared on provider change) |
| last_channel, last_group, last_family | number, text, text | none | device; last_family is kept across providers, last_channel and last_group are cleared |
| service_logos | text | none | device |
| match_alerts, alert_names, alert_choices, notices, notices_seen | text lines, text lines, text lines, text lines, number | empty | device |
| OpenSubtitles: off, account_user, account_pass, account_token, none_left_until, offset:<film> | yes/no, text, text, text, number, number | on, signed out, 0, 0 | device (separate small store) |
| Subtitle files and their .meta | files | none | device |
| Catalog database (one per subscription id) | database | built at first login | device, per subscription; deleted on logout or forget |
| profiles (id, name, avatar, colour index, createdAt, kids) | table | one profile "Me" | device, shared list |
| progress (profile, contentId, titleKey, season, number, label, image, streamId, container, positionMs, durationMs, finished, updatedAt) | table | empty | per profile |
| my_list (profile, titleKey, addedAt) | table | empty | per profile |
| hidden (profile, titleKey, at) | table | empty | per profile |
| ratings (profile, titleKey, liked, at) | table | empty | per profile |
| favorites (profile, channel name, epgId, addedAt) | table | empty | per profile |
| live_history (profile, family, channelName, title, start, watchedMs, updatedAt) | table | empty | per profile |
| reminders (profile, family, start, title, channelName) | table | empty | per profile |
| live_saved (profile, family, start, title, stop, channelName, subtitle, description, image, savedAt) | table | empty | per profile |
| channel_settings (family, aspect, version, audio, subtitles, updatedAt) | table | empty | device |
| Home row cache, guide files, images, update download | files | none | device cache, may be cleared |

### Look and feel constants
- login screen padding = 72 dp horizontal, 72 dp gap between form and QR (Login.kt:122): layout
- logo = 52 dp, wordmark "  boschtv" displayMedium (34 sp, weight 800) (Login.kt:125)
- field height = 54 dp, corner 14 dp, border 2 dp (white focused, Ink.Line otherwise), horizontal padding 18 dp (Login.kt:196-203)
- login button height = 40 dp, 8 dp top padding (Login.kt:132)
- form column spacing = 12 dp (Login.kt:123)
- QR column = 300 dp wide; QR image 220 dp, corner 16 dp, white background, 14 dp padding, no smoothing; modules colour 0xFF0A0D22 (Login.kt:143-216)
- progress bar = 6 dp high, rounded, track Ink.Line, fill Ink.Accent, min fill 2% (Login.kt:136, 226)
- catalog progress screen side padding = 240 dp, headlineLarge title (Login.kt:223)
- language step: side padding 72 dp, text max width 760 dp, pills max width 900 dp, 6 dp gaps, Continue 40 dp high (Login.kt:165-178)
- first focus delay = 200 ms login, 80 ms profiles/editor/update card (Login.kt:115; Profiles.kt; MainActivity.kt)
- setup server port = 8765, read timeout 8 s, max form 16 KB (SetupServer.kt:30, 49, 60)
- phone page = max width 480 px, background #0A0D22, text #F1F0FF, inputs #141A40 with #2A3468 border, button #3B6CFF, 28 px radius (SetupServer.kt:79-83)
- colours: Bg 0xFF0A0D22, Surface 0xFF141A40, SurfaceHi 0xFF1E275C, Line 0xFF2A3468, Accent 0xFF3B6CFF, AccentSoft 0xFFB9BEFF, Text 0xFFF1F0FF, Soft 0xFFC4C8E6, Muted 0xFF9098B8 (Theme.kt:17-27)
- type sizes = displayLarge 44/800, displayMedium 34/800, headlineLarge 28/700, headlineMedium 22/700, titleLarge 17/700, titleMedium 15/600, bodyLarge 15/400, bodyMedium 13/400, labelLarge 14/600, labelSmall 11/700 caps; font Geist (Theme.kt:32-45)
- profile tile = 112 dp, corner 28% of size, focus scale 1.1, 20 dp gaps, 44 dp above and below the row, name 14 dp under the tile (Profiles.kt:155, 175-190)
- profile maximum = 8, name maximum = 20 characters (data/Profiles.kt:62-63)
- edit overlay = 0x8C0A0D22 with a 36 dp pencil (Profiles.kt: ProfileTile)
- editor: side padding 72 dp, 56 dp between columns, preview 200 dp, form tiles 440 dp wide, name field 440 dp, tabs 56x44 dp, choice tiles 48 dp (corner 14 dp, scale 1.15), letter tile 104 dp, colour dots 40 dp (scale 1.15), checkmark 22 dp (Profiles.kt: ProfileEditor)
- avatar: emoji font size 54% of tile (letter 50%), illustrated art padded 10%, corner 28% (Profiles.kt: Avatar)
- avatar gradients = ten pairs listed in Profiles.kt:55-64 (e.g. 0xFF3B6CFF to 0xFF7C4DFF)
- top-bar avatar = 40 dp, corner 12 dp (MainActivity.kt: ProfileButton)
- settings: left list 230 dp wide, rows 38 dp high, 4 dp between rows, 14 dp text inset, 40 dp column gap, top padding 84 dp, right column top 56 dp and bottom 48 dp (Settings.kt:57-72)
- settings info label column = 150 dp; switch pill = 72 dp wide; switch gap = 16 dp (Settings.kt: Info, Toggle)
- settings QR = 150 dp, corner 12 dp, 10 dp padding; column 200 dp; gap 32 dp (Settings.kt: PlaybackSection, SubtitlesAccount)
- update dot = 9 dp accent circle, 4 dp from the gear's top-right (MainActivity.kt:387)
- update card = 560 dp wide, corner 24 dp, 32 dp padding, 12 dp spacing, scrim Ink.Bg at 80% (MainActivity.kt: UpdatePrompt)
- update window allowed = first 45 s; snooze = 24 h; update check spacing = 3 h; background update job = 4 h; auto-install only after the app was off screen for 30 s (MainActivity.kt:211; Prefs.kt:147; Updater.kt:55; UpdateWorker.kt; App.kt)
- catalog due = 6 h; overdue = 3 days; start grace = 60 s; catalog job = 8 h (Watching.kt:37, 52-53; Sync.kt:538)
- free guide = every 6 h (retry after 1 h); full guide = every 12 h (App.kt)
- sync badge: pill, 20 dp from the corner, 14x8 dp padding, Ink.Surface at 90% (MainActivity.kt: SyncBadge)
- layer fade in = 260 ms, out = 180 ms, tab fade = 180 ms (MainActivity.kt:136-138)
- HTTP: connect 10 s, read 180 s; images read 20 s, memory 20%, disk 300 MB, cross-fade 120 ms (App.kt)

### Ambiguities and things to check
- The comment on ProfilesScreen says it shows "when the app opens and more than one person uses it", but Root never does that: the code opens straight into the last profile. The port should follow the code.
- Language question after login: shown only on a first login and also appears when logging in again after logout if no language was saved; the code skips it in add mode.
- Provider requests are plain HTTP and need no CORS on Android; in a browser engine they may be blocked, which decides whether the login can work at all on each TV (needs a test on a real TV).
