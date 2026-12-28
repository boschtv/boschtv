# Roadmap

Where BoschTV is heading. Concrete bugs and small improvements live in
[GitHub Issues](https://github.com/boschtv/boschtv/issues); this page is about direction.
Suggestions are welcome as an issue.

## Now

- **More providers.** Check the catalogs of more IPTV providers with `tools/provider-report.sh` and add
  their naming to the rules and tests.
- **More translations.** English, Dutch, German, French, Spanish and Turkish are in; others are welcome.

## Next

- **A kids profile with a PIN.** A profile that only shows children's titles, and a code on the others.
- **Rows on the Google TV home screen.** "New for you" next to "Continue watching".
- **Previews while skipping.** The picture follows when holding left or right in a film.

## Later: other platforms

BoschTV is built for Android TV first. The plan for phones, computers and other TVs is one shared core
with a thin app per platform, so every platform reads catalogs the same way and gets the same fixes.

**1. Shared core (Kotlin Multiplatform).** The parts that do not draw anything move to a `shared`
module that compiles for Android, iOS, macOS, Windows and Linux:

- catalog reading: languages, genres, services and cinema/top lists (`core/` is already plain Kotlin),
- the Xtream client and the merging of titles,
- the recommendations and home rows,
- progress, My List and taste,
- the TMDB lists.

Android-only libraries in these parts get multiplatform equivalents: Room (KMP), DataStore (KMP),
Ktor or OkHttp, and the existing tests run on every target. The Android TV app keeps working exactly as
it does now; that is the condition for merging this step.

**2. Screens per platform family.** Compose Multiplatform shares most of the screens. Each platform gets
its own layout and navigation:

| Platform | Screens | Playback | Distribution |
| --- | --- | --- | --- |
| Android TV / Google TV | today's app | Media3 | GitHub releases, Downloader |
| Android phone and tablet | touch layout | Media3 | GitHub releases |
| macOS, Windows, Linux | mouse and keyboard layout | libmpv or VLC | GitHub releases |
| iPhone, iPad, Apple TV | touch / remote layout | VLCKit (Apple's player cannot play most IPTV formats) | needs an Apple developer account |

Playback stays native per platform behind one small player interface, because no single player
handles IPTV streams well everywhere.

**Where it stands.** The iPhone app exists as a build of the smart TV app (`smarttv/src/phone`) in a Capacitor shell
with VLCKit: see [its README](smarttv/platforms/phone/README.md). It is not in a store; it is installed with Xcode.

**3. Order.** Android phone first, since it is the cheapest (same language, same player). Then desktop,
which is easy to test and needs no store. Apple's platforms come last: they need a paid developer
account and their own review.

**4. Sync between devices (optional).** The same profiles, watch history and My List on every TV, recognised
by the provider login instead of an account. Asked once at login, encrypted on the TV, with a server anyone
can host. The plan is in [docs/plans/sync.md](docs/plans/sync.md).

Help with any of these steps is welcome: open an issue first, so the work can be split up.

## Out of scope

- **Content.** BoschTV will never include, link to or recommend a provider.
- **Web version.** Browsers cannot play most IPTV streams.
