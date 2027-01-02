/**
 * App.kt: one of everything ([AppContainer]) and what happens when the app starts ([App.onCreate]).
 *
 * What is different from Android, each time because a TV web app has no such thing:
 *  - The databases answer a moment later (IndexedDB), so the container is made with
 *    `await AppContainer.create()` before the first screen is drawn. Android blocks for that read.
 *  - No WatchNext (the Google TV home row). The phone-login server is the TV's own (platform.phoneSetup).
 *    The Updater reads another list and installs through the TV (system/Updater.ts), and only where the
 *    TV has a way (platform.selfUpdate: LG installs, Samsung only says a new version is out).
 *  - SyncWorker, the job that updates the catalog every eight hours, is a timer here ([scheduleSync]):
 *    it runs only while the app is open. A TV keeps an app in the background for days, so it still runs.
 *  - `restart()` saves what is not on disk yet and loads the page again.
 *  - Every alert also goes in the list of notifications (App.onCreate): that needs the texts of
 *    ui/Alerts, so it is wired in main.tsx. Nothing in this file may import from ui/: every screen
 *    imports this file.
 */
import { BuildConfig } from './BuildConfig'
import { MutableStateFlow } from './kit/flow'
import { Http } from './kit/http'
import { openIdb, type Idb } from './kit/idb'
import { orDefault, orNull, Scope } from './kit/scope'
import { Catalog, Enricher } from './data/Catalog'
import { AppDatabase } from './data/db/AppDatabase'
import { UserDatabase } from './data/db/UserDatabase'
import { Epg } from './data/Epg'
import { ExtraGuide, guideRelay } from './data/ExtraGuide'
import { HomeCache } from './data/HomeCache'
import { Household } from './data/household/Household'
import { HouseholdApi } from './data/household/HouseholdApi'
import { nameOf } from './data/household/deviceName'
import { Room } from './data/household/Room'
import { serverName } from '../../sync/format/crypto'
import { DevicesWindows } from './data/household/Windows'
import { IdbKeyValue, type KeyValue } from './data/KeyValue'
import { Library } from './data/Library'
import { LiveArt } from './data/LiveArt'
import { LiveChannels } from './data/LiveChannels'
import { LiveLibrary } from './data/LiveLibrary'
import { LiveSearch } from './data/LiveSearch'
import { Notices } from './data/Notices'
import { OnlineSubtitles, SUBTITLE_STORES } from './data/OnlineSubtitles'
import { Prefetch } from './data/Prefetch'
import { FileInfos } from './data/FileInfos'
import { Prefs, defaultStorage } from './data/Prefs'
import { Profiles } from './data/Profiles'
import { Recommender, type HomeRow } from './data/Recommender'
import { EpisodePhotos } from './data/EpisodePhotos'
import { EpisodeCalendar } from './data/EpisodeDates'
import { SeriesList } from './data/SeriesList'
import filmSeries from '../../app/src/main/assets/filmseries.txt?raw'
import { Reminders } from './data/Reminders'
import { SkipTimes } from './data/SkipTimes'
import { SleepTimer } from './data/SleepTimer'
import { Espn } from './data/sport/Espn'
import { F1Api } from './data/sport/F1Api'
import { LiveSport } from './data/sport/LiveSport'
import { MatchAlerts } from './data/sport/MatchAlerts'
import { Boxing } from './data/sport/Boxing'
import { Darts } from './data/sport/Darts'
import { Follows } from './data/sport/Follows'
import { StatsLeagues } from './data/sport/StatsLeagues'
import { Scores } from './data/sport/Scores'
import { CATALOG_FORMAT, SyncFailed, SyncManager } from './data/Sync'
import { Trends } from './data/Trends'
import { catalogUpdate, CatalogUpdate, Watching } from './data/Watching'
import { IOException, XtreamClient, type Source } from './data/xtream/Xtream'
import { LiveSession } from './player/LiveSession'
import { dayTime } from './player/TimelineClock'
import { platform } from './platform'
import type { Device, SelfUpdate } from './platform/Platform'
import { Updater } from './system/Updater'
import type { Lang } from './gen/strings'
import { t, Texts } from './ui/Texts'

/** What a test (or main.tsx) hands in instead of the real thing. Everything left out is made here. */
export interface ContainerOptions {
  prefs?: Prefs
  db?: AppDatabase
  user?: UserDatabase
  http?: Http
  /** Small things the app keeps for itself: the home rows of the last visit, the free guide's downloads. */
  store?: KeyValue
  /** Where downloaded subtitle files are kept. */
  subtitleFiles?: Idb
  /** What this TV is and can show. */
  device?: Device
  /** Starts the app again on the page it opens with. */
  reload?: () => void
  /** How this TV takes a new version (the platform's by default; null: the app does not look). */
  selfUpdate?: SelfUpdate | null
  /** The sync server (the build's own by default). */
  householdApi?: HouseholdApi
}

const HOUR = 3600_000

/** Manual dependency container: one of everything, reachable through [App]. */
export class AppContainer {
  readonly scope = new Scope()

  /** True while the login screen is up to add another subscription next to the one in use. */
  readonly adding = new MutableStateFlow(false)

  readonly client: XtreamClient
  readonly catalog: Catalog
  readonly profiles: Profiles
  readonly library: Library
  readonly trends: Trends
  readonly episodePhotos: EpisodePhotos
  readonly calendar: EpisodeCalendar
  readonly recommender: Recommender
  readonly homeCache: HomeCache
  /** The home rows of every page seen this session: switching tab or streaming service shows them at once. */
  readonly homeRows = new Map<string, HomeRow[]>()
  readonly epg: Epg
  readonly live: LiveChannels
  readonly liveLibrary: LiveLibrary
  readonly liveArt: LiveArt
  readonly follows: Follows
  readonly statsLeagues: StatsLeagues
  readonly sport: LiveSport
  readonly alerts: MatchAlerts
  readonly notices: Notices
  readonly reminders: Reminders
  readonly sync: SyncManager
  readonly enricher: Enricher
  readonly prefetch: Prefetch
  // WatchNext (the Continue watching row on the Google TV home screen): Android only.
  readonly updater: Updater
  readonly skips: SkipTimes
  readonly onlineSubs: OnlineSubtitles
  readonly sleep = new SleepTimer()
  /** The other devices this one shares profiles and history with. Set by [create]. */
  household!: Household
  /** Which of them plays something now. Set by [create]. */
  room!: Room
  /** What the app asks about them by itself. */
  devicesWindows!: DevicesWindows

  private search: LiveSearch | null = null

  private constructor(
    readonly prefs: Prefs,
    /** Which subscription is in use decides which catalog is opened. */
    readonly subscription: number,
    /** The catalog: replaceable. */
    readonly db: AppDatabase,
    /** What the people on this TV made themselves: kept through updates, logging out and another provider. */
    readonly user: UserDatabase,
    readonly http: Http,
    readonly device: Device,
    store: KeyValue,
    subtitleFiles: Idb,
    private readonly reload: () => void,
    selfUpdate: SelfUpdate | null,
  ) {
    this.updater = new Updater(http, selfUpdate, BuildConfig.UPDATE_LIST, BuildConfig.VERSION_NAME)
    this.client = new XtreamClient(http)
    this.catalog = new Catalog(db, this.client, prefs, new FileInfos(defaultStorage(), subscription))
    this.profiles = new Profiles(user, prefs, this.scope)
    this.library = new Library(user, db.channels(), this.catalog, this.profiles)
    this.trends = new Trends(db, http, prefs, BuildConfig.TMDB_TOKEN)
    this.calendar = new EpisodeCalendar(this.library, this.catalog, this.trends, this.profiles, this.scope)
    this.recommender = new Recommender(this.catalog, this.library, this.trends, this.calendar, this.scope, () => SeriesList.parse(filmSeries))
    this.homeCache = new HomeCache(store)
    this.episodePhotos = new EpisodePhotos((eps) => this.trends.completeEpisodes(eps), (eps) => this.catalog.saveEpisodes(eps))
    this.catalog.realName = (t, episodes) => this.trends.realName(t, episodes)
    this.catalog.otherNames = (keys) => this.trends.namesAt(keys)
    this.catalog.onRenamed = (key) => {
      // Its own poster and description first: what is shown again then is right at once.
      void orNull(() => this.trends.lookUpOne(key)).then(() => {
        this.catalog.renamed.value++
        this.sync.version.value++
      })
    }
    this.catalog.completeEpisodes = (episodes) => this.trends.completeEpisodes(this.episodePhotos.without(episodes))
    this.catalog.newEpisodes = (key, added) => void orNull(() => this.calendar.arrived(key, added))
    this.epg = new Epg(db, this.client, prefs, new ExtraGuide(http, store, guideRelay(http, BuildConfig.SYNC_URL, BuildConfig.SYNC_APP_KEY)))
    // A TV app is drawn at 1080p also on a 4K panel, so the page cannot see what the panel can show: the TV says.
    this.live = new LiveChannels(db, user, prefs, () => (device.uhd ? 3840 : 1920))
    this.liveLibrary = new LiveLibrary(user, this.profiles)
    this.liveArt = new LiveArt(this.catalog, this.trends)
    this.follows = new Follows(prefs, this.profiles)
    this.statsLeagues = new StatsLeagues(prefs, this.profiles)
    this.sport = new LiveSport(new Espn(http), new F1Api(http), new Darts(http), new Boxing(http), db, this.live, prefs, () => this.follows.mine.value)
    this.alerts = new MatchAlerts(this.sport, prefs, this.scope, this.follows.mine)
    this.alerts.airingName = async (family, start) => {
      const airings = await db.channels().airings(start, start + 1, 0, 0, 4000)
      const it = airings.find((a) => a.family === family && a.start === start)
      return it ? `${it.title} · ${it.channelName} · ${dayTime(start)}` : null
    }
    this.notices = new Notices(prefs, this.scope)
    this.reminders = new Reminders(this.liveLibrary, this.live, this.scope, this.notices)
    this.sync = new SyncManager(db, this.client, prefs, () => {
      this.catalog.invalidate()
      this.live.invalidate()
      // Films other devices know of may be in this catalog under another number.
      this.household.catalogChanged()
    })
    this.enricher = new Enricher(db, this.catalog)
    this.prefetch = new Prefetch(this.scope, db, this.catalog, this.trends)
    this.skips = new SkipTimes(http, BuildConfig.TMDB_TOKEN)
    this.onlineSubs = new OnlineSubtitles(http, subtitleFiles, store, BuildConfig.OPENSUBTITLES_KEY, `BoschTV v${BuildConfig.VERSION_NAME}`)

    // Another profile starts watching: its own rows everywhere.
    let watching: number | null = this.profiles.active.value ? this.profiles.active.value.id : null
    this.profiles.active.subscribe((p) => {
      if (!p || p.id === watching) return
      const first = watching === null
      watching = p.id
      if (!first) this.library.changed()
    })
  }

  /** Opens what is kept on the TV and makes one of everything. */
  static async create(opts: ContainerOptions = {}): Promise<AppContainer> {
    const prefs = opts.prefs ?? new Prefs()
    // Which subscription is in use decides which catalog is opened: one small read before anything is shown.
    const subscription = await prefs.activeSubscriptionNow()
    const [db, user, store, subtitleFiles] = await Promise.all([
      opts.db ?? AppDatabase.create(subscription),
      opts.user ?? UserDatabase.create(),
      opts.store ?? IdbKeyValue.open(),
      opts.subtitleFiles ?? openIdb({ name: 'boschtv-subtitles', version: 1, stores: SUBTITLE_STORES }),
    ])
    // The full film list is tens of MB: three minutes without news from the server before giving up.
    const http = opts.http ?? new Http({ timeoutMs: 180_000, retryOnConnectionFailure: true })
    const device = opts.device ?? { model: '', os: '', uhd: false, hdr: false }
    const reload = opts.reload ?? (() => window.location.reload())
    const selfUpdate = opts.selfUpdate !== undefined ? opts.selfUpdate : (platform.selfUpdate ?? null)
    const c = new AppContainer(prefs, subscription, db, user, http, device, store, subtitleFiles, reload, selfUpdate)
    c.household = await Household.open(
      opts.householdApi ?? new HouseholdApi(http.withTimeout(20_000), BuildConfig.SYNC_URL, BuildConfig.SYNC_APP_KEY),
      c.scope,
      {
        user,
        titles: { get: (key) => db.titleTable.get(key), all: () => db.titleTable.values() },
        deviceName: () => nameOf(BuildConfig.PLATFORM, device),
        logins: () => prefs.subscriptions.value.map((s) => s.source),
        isUntouched: (p) => p.name === t('profile_default') && !p.kids,
        onChanged: () => c.library.changed(),
        onSeries: (series) => c.library.watchedElsewhere(series),
      },
    )
    c.room = new Room(c.household, {
      login: () => {
        const s = prefs.source.value
        return serverName(s.host) + ' ' + s.username.trim()
      },
      streams: () => prefs.account.value.maxConnections,
    })
    c.devicesWindows = new DevicesWindows(c.household, c.scope, () => prefs.source.value, () => prefs.devicesAsked(), () => prefs.saveDevicesAsked())
    return c
  }

  get liveSearch(): LiveSearch {
    if (!this.search) this.search = new LiveSearch(this.db, this.live, this.sport)
    return this.search
  }

  private session: LiveSession | null = null
  get liveSession(): LiveSession {
    if (!this.session) this.session = new LiveSession(this)
    return this.session
  }

  /**
   * Logging out ends the subscription on this TV, nothing else. The provider's catalog goes (another
   * provider numbers its films, episodes and channels differently); profiles, history, My List, thumbs
   * and favourite channels stay and line up again with the next catalog.
   */
  async logout(): Promise<void> {
    const next = await this.prefs.logout()
    await orNull(() => this.db.clearAllTables())
    this.catalog.files.clear()
    this.homeRows.clear()
    await this.homeCache.forget(this.subscription)
    this.catalog.invalidate()
    this.live.invalidate()
    this.sync.version.value++
    // Another saved subscription takes over, with its own catalog.
    if (next !== null) await this.restart()
  }

  /** Forgets a saved subscription that is not in use, and the catalog that was built for it. */
  async forget(id: number): Promise<void> {
    if (id === this.subscription) return
    await this.prefs.removeSubscription(id)
    await this.homeCache.forget(id)
    await orNull(() => AppDatabase.deleteDatabase(id))
    new FileInfos(defaultStorage(), id).clear()
  }

  /** Goes on with subscription [id]: the app starts again on that subscription's catalog. */
  async switchTo(id: number): Promise<void> {
    if (id === this.subscription) return
    await this.prefs.activate(id)
    await this.restart()
  }

  /** Checks a new login and, when it works, switches to it. Throws with a readable message when it does not. */
  async addSubscription(src: Source): Promise<void> {
    const account = await this.client.account(src)
    if (!account.active) throw new IOException(account.message)
    const id = await this.prefs.addSubscription(src)
    this.adding.value = false
    if (id !== this.subscription) await this.switchTo(id)
  }

  /** The app's own texts in [lang] (null: the device's language). It starts again, as rows made before carry the old texts. */
  async setLanguage(lang: Lang | null): Promise<void> {
    if (lang === Texts.chosen) return
    Texts.choose(lang)
    for (const it of this.prefs.subscriptions.value) await orNull(() => this.homeCache.forget(it.id))
    await this.restart()
  }

  private async restart(): Promise<void> {
    // What changed last is saved a moment later by itself; a reload would cut that off.
    await orNull(() => Promise.all([this.db.flush(), this.user.flush()]))
    this.reload()
  }

  /**
   * The free guide for your country ([ExtraGuide]): every few hours and after a catalog update ([force]),
   * also while something plays. It is one small file and it is what gives the Live TV page its pictures,
   * its film and series rows and four days ahead, so it never waits for the provider's.
   * Each country counts by itself: the app may be closed halfway, and then the rest is still due.
   */
  refreshFreeGuide(force: boolean = false): Promise<void> {
    // One at a time: the next finds what this one has done.
    const run = this.freeGuide.then(() => orNull(() => this.readFreeGuide(force)))
    this.freeGuide = run.then(() => undefined)
    return this.freeGuide
  }

  private freeGuide: Promise<void> = Promise.resolve()
  /** The country whose guide is coming in now. */
  private guideComing: string | null = null
  /** How long a guide that could not be had waits for its next try. */
  guideRetryMs = HOUR

  /** The viewer leaves the app: a guide that is still coming in is due as soon as they are back, as leaving is no crash. */
  leaveFreeGuide(): void {
    if (this.guideComing !== null) void this.prefs.markFreeGuide(this.guideComing, 0)
  }

  private async readFreeGuide(force: boolean): Promise<void> {
    const read = await this.prefs.freeGuides()
    const content = await this.prefs.contentNow()
    const lost = read.size > 0 ? await this.epg.withoutExtra(content) : new Set<string>()
    const stored = await this.epg.fillExtra(
      content, false,
      (code) => force || ExtraGuide.due(read.get(code) ?? 0, lost.has(code)),
      // Closed before it is in: due again ten minutes later. Not at once, should reading it be what closed the app.
      (code) => {
        this.guideComing = code
        return this.prefs.markFreeGuide(code, Date.now() - 6 * HOUR + 10 * 60_000)
      },
      // Not reached (no network): try again in an hour rather than in six. Read only counts once it is saved: a
      // phone closes the app within seconds, and the guide would be gone while its mark says it is there.
      async (code, whole) => {
        const kept = whole && (await this.db.saveGuide())
        this.guideComing = null
        await this.prefs.markFreeGuide(code, kept ? Date.now() : Date.now() - 6 * HOUR + this.guideRetryMs)
      },
    )
    if (stored === 0) return
    // New pictures and kinds: the Live TV page rebuilds.
    this.live.invalidate()
    this.sync.version.value++
  }

  /** The provider's whole programme guide, twice a day at most: it is one large download. Stops when something starts playing. */
  async refreshGuide(): Promise<void> {
    if (Date.now() - (await this.prefs.lastGuide()) < 12 * HOUR) return
    await Watching.awaitIdle()
    await this.prefs.markGuide(Date.now() - 11 * HOUR) // the app closed before it is in: due again in an hour
    try {
      await this.epg.fillAll(true)
      if (await this.db.saveGuide()) await this.prefs.markGuide()
    } catch (e) {
      if (e instanceof Watching.Started) await this.prefs.unmarkGuide() // cut off, not failed: due again
      else await this.prefs.markGuide() // a provider without a guide file is not asked again and again
      throw e
    }
  }

  /**
   * Refresh on launch when the catalog is older than a few hours; never blocks the UI. Only what has to
   * happen before anything can be shown (no catalog yet, or asked for in Settings) starts straight away.
   * Everything else waits a minute after the app opens and until nothing plays. A catalog update that
   * has started is finished, in the background: since only what changed is written it is mostly a
   * download, and starting it over would only cost more. Descriptions, pictures and details do not wait
   * for it. The timer ([scheduleSync]) follows the same rule.
   */
  refreshIfStale(force: boolean = false): Scope {
    return this.scope.launch(async (s) => {
      // (Android checks for a new version of the app here.)
      s.launch(async () => {
        await orNull(() => this.trends.loadLogos())
      })
      const src = await this.prefs.sourceNow()
      if (!src.isConfigured) return
      if (force || (await this.catalog.isEmpty())) {
        // Asked for in Settings: its progress shows on every screen. A first catalog has its own screen.
        if ((await this.sync.sync(src, force)).isSuccess) await orNull(() => this.library.refreshNextUp())
      } else {
        await s.delay(Watching.START_GRACE_MS) // the app just opened: most likely something is about to be chosen
        // The free guide is one small file and may come in while something plays: it should not wait behind
        // a catalog update that waits for the TV to be idle (someone watching all evening would never get it).
        s.launch(() => this.refreshFreeGuide())
        // Decided after the wait: an update that ran meanwhile (another start, the timer) counts.
        let plan = await this.catalogUpdate()
        if (plan === CatalogUpdate.LATER) {
          await Watching.awaitIdle()
          plan = await this.catalogUpdate()
        }
        if (plan !== CatalogUpdate.NOT_DUE) {
          if ((await this.sync.sync(src)).isSuccess) await orNull(() => this.library.refreshNextUp())
        }
      }
      this.refreshExtras(force)
    })
  }

  private contentJob: Scope | null = null

  /** Other languages or countries were chosen: one catalog update once the viewer is done choosing, not one per press. */
  contentChanged(): void {
    // Closed before the update has begun: the next start does it.
    this.scope.launch(async () => void (await this.prefs.markSyncStarted()))
    this.contentJob?.cancel()
    this.contentJob = this.scope.launch(async (s) => {
      await s.delay(4000)
      const src = await this.prefs.sourceNow()
      if (!src.isConfigured) return
      // On its own from here: one more change must not cut the update short.
      this.scope.launch(async () => {
        if ((await this.sync.sync(src, true, true)).isSuccess) await orNull(() => this.library.refreshNextUp())
        this.refreshExtras(true)
      })
    })
  }

  /** Trending lists, the guide, details and TMDB lookups: each waits while something plays. */
  private refreshExtras(force: boolean): Scope {
    return this.scope.launch(async (s) => {
      s.launch(() => this.refreshFreeGuide(force))
      await Watching.awaitIdle()
      // New trending lists: tell the screens to rebuild their rows.
      if (await orDefault(false, () => this.trends.refresh(force))) this.sync.version.value++
      s.launch(async () => {
        await orNull(() => this.refreshGuide()) // a large download: nothing else waits for it
      })
      s.launch(async () => {
        await orNull(() => this.enricher.run(200))
      })
      s.launch(async () => {
        await orNull(() => this.calendar.refresh())
      })
      // TMDB lookups: the first batch holds what the home rows show, so the screens rebuild after it.
      s.launch(async () => {
        let batches = 0
        const done = await orDefault(0, () =>
          this.trends.lookUp(4000, async () => {
            if (++batches === 1) this.sync.version.value++
          }),
        )
        if (done > 0 && batches > 1) this.sync.version.value++
      })
    })
  }

  /**
   * Whether the catalog should be updated now ([catalogUpdate] in data/Watching). Ignoring that the app
   * just opened: the caller waited for that already, or ([syncWork]) asks with [startGrace].
   */
  async catalogUpdate(startGrace: boolean = false): Promise<CatalogUpdate> {
    return catalogUpdate(
      Date.now() - (await this.prefs.lastSyncNow()),
      (await this.prefs.catalogFormat()) !== CATALOG_FORMAT,
      await this.prefs.syncUnfinished(),
      Watching.active,
      startGrace && Watching.justOpened(),
    )
  }

  /**
   * SyncWorker.doWork(): one run of the eight-hourly job. True: done until the next run. False: not now
   * (something plays, the app just came to the screen, or the update failed), try again a little later.
   */
  async syncWork(attempt: number = 0): Promise<boolean> {
    const src = await this.prefs.sourceNow()
    if (!src.isConfigured) return true
    // The TV just woke up and the app came to the screen, or something plays: not now. A timer that ran out
    // during standby fires the moment the TV is switched on, which is exactly when the app is opened.
    const plan = await this.catalogUpdate(true)
    if (plan === CatalogUpdate.LATER) return false
    const busy = Watching.active || Watching.justOpened()
    let ok = true
    if (plan !== CatalogUpdate.NOT_DUE) {
      // Once started it is finished, also when something starts playing meanwhile: see refreshIfStale.
      ok = (await this.sync.sync(src)).isSuccess
      if (ok) await orNull(() => this.library.refreshNextUp())
    }
    // The rest downloads too: only while nothing plays and the app did not just open; otherwise the
    // next run or app start does it.
    if (ok && !busy && !Watching.active) {
      await orNull(() => this.trends.refresh())
      await orNull(() => this.refreshGuide())
      await orNull(() => this.refreshFreeGuide())
      await orNull(() => this.enricher.run(150))
      await orNull(() => this.trends.lookUp(3000))
    }
    return ok || (this.sync.state.value instanceof SyncFailed && attempt > 2)
  }

  /**
   * SyncWorker.schedule(): every eight hours, and when a run says "not now" again a quarter of an hour
   * later, then half an hour, and so on (WorkManager's linear back-off).
   */
  scheduleSync(): Scope {
    return this.scope.launch(async (s) => {
      for (;;) {
        await s.delay(8 * HOUR)
        let attempt = 0
        while (!(await orDefault(true, () => this.syncWork(attempt)))) {
          attempt++
          await s.delay(attempt * 15 * 60_000)
        }
      }
    })
  }
}

/** Android's Application object: where the one container lives. */
export const App = {
  container: undefined as unknown as AppContainer,

  /**
   * Application.onCreate(): makes the container and starts what runs for as long as the app does.
   * (Texts.init() and the list of notifications are in main.tsx: see the note at the top of this file.)
   */
  async onCreate(opts: ContainerOptions = {}): Promise<AppContainer> {
    const c = await AppContainer.create(opts)
    App.container = c
    c.scheduleSync()
    // What was watched is passed on once the player is left, not only at the next quarter of an hour.
    c.scope.invokeOnCancel(Watching.open.subscribe((n) => { if (n === 0) c.household.rested() }))
    let watching = c.profiles.active.value?.id
    c.scope.invokeOnCancel(c.profiles.active.subscribe((p) => {
      if (!p || p.id === watching) return
      watching = p.id
      c.household.look()
    }))
    c.household.look()
    c.calendar.look()
    Scores.hide.value = c.prefs.hideScores.value
    c.scope.invokeOnCancel(c.prefs.hideScores.subscribe((it) => { Scores.hide.value = it }))
    c.follows.start()
    c.statsLeagues.start()
    c.alerts.start()
    c.reminders.start()
    c.notices.start()
    // Independent of the catalog: never waits behind it. Again every few hours while the app stays open.
    c.scope.launch(async (s) => {
      // Samsung downloads the new version at once: not while the app is still opening.
      if (c.updater.byItself) await s.delay(60_000)
      for (;;) {
        await orNull(() => c.updater.check())
        await s.delay(6 * HOUR)
      }
    })
    return c
  },
}
