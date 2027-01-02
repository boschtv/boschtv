package nl.boschtv.tv

import android.app.Application
import coil.ImageLoader
import coil.ImageLoaderFactory
import coil.disk.DiskCache
import coil.memory.MemoryCache
import kotlinx.coroutines.CoroutineExceptionHandler
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.delay
import kotlinx.coroutines.plus
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.sync.withLock
import nl.boschtv.tv.data.db.HouseholdDatabase
import nl.boschtv.tv.data.household.CatalogTitles
import nl.boschtv.tv.data.household.Did
import nl.boschtv.tv.data.household.Household
import nl.boschtv.tv.data.household.HouseholdApi
import nl.boschtv.tv.data.household.HouseholdOptions
import nl.boschtv.tv.data.household.RoomHouseholdStore
import nl.boschtv.tv.data.household.RoomTables
import nl.boschtv.tv.data.household.lineOver
import nl.boschtv.tv.data.Catalog
import nl.boschtv.tv.data.CatalogUpdate
import nl.boschtv.tv.data.Enricher
import nl.boschtv.tv.data.Epg
import nl.boschtv.tv.data.Library
import nl.boschtv.tv.data.Prefs
import nl.boschtv.tv.data.Recommender
import nl.boschtv.tv.data.SyncManager
import nl.boschtv.tv.data.SyncWorker
import nl.boschtv.tv.data.db.AppDatabase
import nl.boschtv.tv.data.db.UserDatabase
import nl.boschtv.tv.data.xtream.USER_AGENT
import nl.boschtv.tv.data.xtream.XtreamClient
import nl.boschtv.tv.system.WatchNext
import okhttp3.OkHttpClient
import java.util.concurrent.TimeUnit

/**
 * For work behind the screens (sport, the player, saving): a mistake there is written to the log and that one job
 * stops. Without this a single odd answer from a server would end the whole app.
 */
val keepRunning = CoroutineExceptionHandler { _, e -> android.util.Log.e("BoschTV", "background work", e) }

/** Manual dependency container: one of everything, reachable through the Application. */
class AppContainer(private val app: Application) {
    val context: android.content.Context get() = app
    val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default + keepRunning)
    val prefs = Prefs(app)
    /** The catalog: replaceable. */
    // Which subscription is in use decides which catalog is opened: one small read before anything is shown.
    val subscription = kotlinx.coroutines.runBlocking { prefs.activeSubscription() }
    val db = AppDatabase.create(app, subscription)
    /** True while the login screen is up to add another subscription next to the one in use. */
    val adding = kotlinx.coroutines.flow.MutableStateFlow(false)
    /** What the people on this TV made themselves: kept through updates, logging out and another provider. */
    val user = UserDatabase.create(app)
    val http: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(180, TimeUnit.SECONDS)   // the full film list is tens of MB
        .retryOnConnectionFailure(true)
        .build()
    val client = XtreamClient(http)
    private val otherTitles = nl.boschtv.tv.data.OtherTitles(app.filesDir, subscription)
    val catalog = Catalog(db, client, prefs, nl.boschtv.tv.data.FileInfos(app, subscription), otherTitles)
    val profiles = nl.boschtv.tv.data.Profiles(user, prefs, scope)
    val library = Library(user, db.channels(), catalog, profiles)
    val trends = nl.boschtv.tv.data.Trends(db, http, prefs, BuildConfig.TMDB_TOKEN)
    val calendar = nl.boschtv.tv.data.EpisodeCalendar(library, catalog, trends, profiles, scope)
    val recommender = Recommender(catalog, library, trends, calendar, scope) {
        nl.boschtv.tv.data.SeriesList.parse(context.assets.open("filmseries.txt").bufferedReader().use { it.readText() })
    }
    val homeCache = nl.boschtv.tv.data.HomeCache(app)
    /** The home rows of every page seen this session: switching tab or streaming service shows them at once. */
    val homeRows = java.util.concurrent.ConcurrentHashMap<String, List<nl.boschtv.tv.data.HomeRow>>()
    val episodePhotos = nl.boschtv.tv.data.EpisodePhotos(scope, trends::completeEpisodes, catalog::saveEpisodes)
    init {
        catalog.realName = trends::realName
        catalog.otherNames = trends::namesAt
        catalog.onRenamed = { key ->
            scope.launch {
                // Its own poster and description first: what is shown again then is right at once.
                runCatching { trends.lookUpOne(key) }
                catalog.renamed.value++
                sync.version.value++
            }
        }
        catalog.completeEpisodes = { trends.completeEpisodes(episodePhotos.without(it)) }
        catalog.newEpisodes = { key, added -> scope.launch { runCatching { calendar.arrived(key, added) } } }
    }
    val epg = Epg(db, client, prefs, nl.boschtv.tv.data.ExtraGuide(http, java.io.File(app.cacheDir, "guide")))
    val live = nl.boschtv.tv.data.LiveChannels(app, db, user, prefs)
    val liveLibrary = nl.boschtv.tv.data.LiveLibrary(user, profiles)
    val liveArt = nl.boschtv.tv.data.LiveArt(catalog, trends)
    val liveSearch by lazy { nl.boschtv.tv.data.LiveSearch(db, live, sport) }
    val follows = nl.boschtv.tv.data.sport.Follows(prefs, profiles, scope)
    val statsLeagues = nl.boschtv.tv.data.sport.StatsLeagues(prefs, profiles, scope)
    val sport = nl.boschtv.tv.data.sport.LiveSport(nl.boschtv.tv.data.sport.Espn(http), nl.boschtv.tv.data.sport.F1Api(http), nl.boschtv.tv.data.sport.Darts(http), nl.boschtv.tv.data.sport.Boxing(http), db, live, prefs) { follows.mine.value }
    val alerts = nl.boschtv.tv.data.sport.MatchAlerts(sport, prefs, scope, follows.mine).apply {
        airingName = { family, start ->
            db.channels().airings(start, start + 1, 0L, 0L, 4000).firstOrNull { it.family == family && it.start == start }
                ?.let { "${it.title} · ${it.channelName} · ${nl.boschtv.tv.player.dayTime(start)}" }
        }
    }
    val notices = nl.boschtv.tv.data.Notices(prefs, scope)
    val reminders = nl.boschtv.tv.data.Reminders(liveLibrary, live, scope, notices)
    /** The live TV player, shared by the Live TV page and the full screen. */
    val liveSession by lazy { nl.boschtv.tv.player.LiveSession(this) }
    /** The other devices this one shares profiles and history with. */
    val household = Household(
        HouseholdApi(lineOver(http), BuildConfig.SYNC_URL, BuildConfig.SYNC_APP_KEY),
        if (BuildConfig.SYNC_URL.isEmpty()) null else RoomHouseholdStore(HouseholdDatabase.create(app)), scope,
        HouseholdOptions(
            tables = RoomTables(user, library::alone),
            titles = CatalogTitles(db),
            deviceName = { nl.boschtv.tv.data.household.deviceName(android.os.Build.MODEL.orEmpty(), "Google TV") },
            logins = { prefs.subscriptions.first().map { it.source } },
            isUntouched = { it.name == nl.boschtv.tv.ui.Texts.get(R.string.profile_default) && !it.kids },
            onChanged = library::changed,
            onSeries = library::watchedElsewhere,
            report = { android.util.Log.w("BoschTV", "sync", it) },
        ),
    )
    /** The subscription in use, and how many streams it allows. */
    @Volatile private var login = ""
    @Volatile private var streams = 1
    /** Where they find each other while something plays: a subscription often gives one stream at a time. */
    val room = nl.boschtv.tv.data.household.HouseholdRoom(
        household, scope + kotlinx.coroutines.Dispatchers.Main.immediate,
        nl.boschtv.tv.data.household.RoomOptions({ login }, { streams }, nl.boschtv.tv.data.household.socketsOver(http)),
    )
    /** What the app asks about them by itself. */
    val devicesWindows = nl.boschtv.tv.data.household.DevicesWindows(
        household, scope + kotlinx.coroutines.Dispatchers.Main.immediate, prefs::source, prefs::devicesAsked, prefs::saveDevicesAsked,
    )
    val sync = SyncManager(db, client, prefs, otherTitles) {
        catalog.invalidate(); live.invalidate()
        // Films other devices know of may be in this catalog under another number.
        household.catalogChanged()
    }
    val enricher = Enricher(db, catalog)
    val prefetch = nl.boschtv.tv.data.Prefetch(scope, db, catalog, trends)
    val watchNext = WatchNext(app, catalog, library)
    val updater = nl.boschtv.tv.system.Updater(app, http)
    val skips = nl.boschtv.tv.data.SkipTimes(http, BuildConfig.TMDB_TOKEN)
    val onlineSubs = nl.boschtv.tv.data.OnlineSubtitles(
        http, java.io.File(app.filesDir, "subtitles"), app.getSharedPreferences("online_subtitles", android.content.Context.MODE_PRIVATE),
        BuildConfig.OPENSUBTITLES_KEY, "BoschTV v${BuildConfig.VERSION_NAME}",
    )
    val sleep = nl.boschtv.tv.data.SleepTimer()

    init {
        // Another profile starts watching: its own rows everywhere, and its own row on the Google TV home screen.
        scope.launch {
            profiles.active.filterNotNull().map { it.id }.distinctUntilChanged().drop(1).collect {
                library.changed()
                household.look()
                runCatching { watchNext.publish() }
            }
        }
        library.did = household::changed
        profiles.did = { household.changed(Did.OTHER) }
        scope.launch { prefs.source.collect { login = nl.boschtv.tv.data.household.serverName(it.host) + " " + it.username.trim() } }
        scope.launch { prefs.account.collect { streams = it.maxConnections } }
        // What was watched is passed on once the player is left, not only at the next quarter of an hour.
        scope.launch { nl.boschtv.tv.data.Watching.left.collect { household.rested() } }
    }

    /**
     * Logging out ends the subscription on this TV, nothing else. The provider's catalog goes (another
     * provider numbers its films, episodes and channels differently); profiles, history, My List, thumbs
     * and favourite channels stay and line up again with the next catalog.
     */
    suspend fun logout() {
        val next = prefs.logout()
        kotlinx.coroutines.withContext(Dispatchers.IO) { runCatching { db.clearAllTables() } }
        catalog.files.clear(); otherTitles.clear()
        homeRows.clear(); homeCache.forget(subscription)
        catalog.invalidate(); live.invalidate()
        sync.version.value++
        runCatching { watchNext.publish() }
        // Another saved subscription takes over, with its own catalog.
        if (next != null) restart()
    }

    /** Forgets a saved subscription that is not in use, and the catalog that was built for it. */
    suspend fun forget(id: Int) {
        if (id == subscription) return
        prefs.removeSubscription(id)
        homeCache.forget(id)
        kotlinx.coroutines.withContext(Dispatchers.IO) { runCatching { app.deleteDatabase(AppDatabase.nameFor(id)); nl.boschtv.tv.data.OtherTitles(app.filesDir, id).clear(); app.deleteSharedPreferences(nl.boschtv.tv.data.FileInfos.nameFor(id)) } }
    }

    /** Goes on with subscription [id]: the app starts again on that subscription's catalog. */
    suspend fun switchTo(id: Int) {
        if (id == subscription) return
        prefs.activate(id)
        restart()
    }

    /** Checks a new login and, when it works, switches to it. Throws with a readable message when it does not. */
    suspend fun addSubscription(src: nl.boschtv.tv.data.xtream.Source) {
        val account = kotlinx.coroutines.withContext(Dispatchers.IO) { client.account(src) }
        if (!account.active) throw java.io.IOException(account.message)
        val id = prefs.addSubscription(src)
        adding.value = false
        if (id != subscription) switchTo(id)
    }

    /** The app's own texts in [language] (null: the TV's). It starts again, as rows made before carry the old texts. */
    suspend fun setLanguage(language: String?) {
        if (language == nl.boschtv.tv.ui.AppLanguage.chosen) return
        nl.boschtv.tv.ui.AppLanguage.choose(app, language)
        homeCache.clear()
        restart()
    }

    private fun restart() {
        val pm = app.packageManager
        val launch = pm.getLeanbackLaunchIntentForPackage(app.packageName) ?: pm.getLaunchIntentForPackage(app.packageName) ?: return
        app.startActivity(android.content.Intent.makeRestartActivityTask(launch.component))
        Runtime.getRuntime().exit(0)
    }

    /**
     * The free guide for your country ([nl.boschtv.tv.data.ExtraGuide]): every few hours and after a catalog
     * update ([force]), also while something plays. It is one small file and it is what gives the Live TV
     * page its pictures, its film and series rows and four days ahead, so it never waits for the provider's.
     * Each country counts by itself: the app may be closed halfway, and then the rest is still due.
     */
    suspend fun refreshFreeGuide(force: Boolean = false) = freeGuide.withLock {   // one at a time: the next finds what this one has done
        val read = prefs.freeGuides()
        val hour = 3600_000L
        val stored = runCatching {
            epg.fillExtra(
                prefs.content(), interruptible = false,
                due = { force || System.currentTimeMillis() - (read[it] ?: 0L) >= 6 * hour },
                // Closed before it is in: due again ten minutes later. Not at once, should reading it be what closed the app.
                onStart = { prefs.markFreeGuide(it, System.currentTimeMillis() - 6 * hour + 10 * 60_000L) },
                // Not reached (no network): try again in an hour rather than in six.
                onDone = { code, whole -> prefs.markFreeGuide(code, System.currentTimeMillis() - if (whole) 0 else 5 * hour) },
            )
        }.getOrDefault(0)
        if (stored > 0) { live.invalidate(); sync.version.value++ }   // new pictures and kinds: the Live TV page rebuilds
    }

    private val freeGuide = kotlinx.coroutines.sync.Mutex()

    /** The provider's whole programme guide, twice a day at most: it is one large download. Stops when something starts playing. */
    suspend fun refreshGuide() {
        if (System.currentTimeMillis() - prefs.lastGuide() < 12 * 3600_000L) return
        nl.boschtv.tv.data.Watching.awaitIdle()
        prefs.markGuide(System.currentTimeMillis() - 11 * 3600_000L)   // the app closed before it is in: due again in an hour
        try {
            epg.fillAll(interruptible = true)
            prefs.markGuide()
        } catch (e: nl.boschtv.tv.data.Watching.Started) {
            prefs.unmarkGuide()   // cut off, not failed: due again
            throw e
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (e: Exception) {
            prefs.markGuide()   // a provider without a guide file is not asked again and again
            throw e
        }
    }

    /**
     * Refresh on launch when the catalog is older than a few hours; never blocks the UI. Only what has to
     * happen before anything can be shown (no catalog yet, or asked for in Settings) starts straight away.
     * Everything else waits a minute after the app opens and until nothing plays. A catalog update that
     * has started is finished, in the background at low priority: since only what changed is written it is
     * mostly a download, and starting it over would only cost more. Descriptions, pictures and details do
     * not wait for it. The background job ([SyncWorker]) follows the same rule.
     */
    private var contentJob: kotlinx.coroutines.Job? = null

    /** Other languages or countries were chosen: one catalog update once the viewer is done choosing, not one per press. */
    fun contentChanged() {
        // Closed before the update has begun: the next start does it.
        scope.launch { prefs.markSyncStarted() }
        contentJob?.cancel()
        contentJob = scope.launch {
            delay(4000)
            val src = prefs.source()
            if (!src.isConfigured) return@launch
            // On its own from here: one more change must not cut the update short.
            scope.launch {
                if (sync.sync(src, shown = true, queue = true).isSuccess) runCatching { library.refreshNextUp() }
                refreshExtras(true)
            }
        }
    }

    fun refreshIfStale(force: Boolean = false) = scope.launch {
        launch { runCatching { updater.check() } }   // independent of the catalog: never waits behind it
        launch { runCatching { trends.loadLogos() } }
        val src = prefs.source()
        if (!src.isConfigured) return@launch
        if (force || catalog.isEmpty()) {
            // Asked for in Settings: its progress shows on every screen. A first catalog has its own screen.
            if (sync.sync(src, shown = force).isSuccess) runCatching { library.refreshNextUp() }
        } else {
            delay(nl.boschtv.tv.data.Watching.START_GRACE_MS)   // the app just opened: most likely something is about to be chosen
            // The free guide is one small file and may come in while something plays: it should not wait behind
            // a catalog update that waits for the TV to be idle (someone watching all evening would never get it).
            launch { refreshFreeGuide() }
            // Decided after the wait: an update that ran meanwhile (another start, the background job) counts.
            var plan = catalogUpdate()
            if (plan == CatalogUpdate.LATER) { nl.boschtv.tv.data.Watching.awaitIdle(); plan = catalogUpdate() }
            if (plan != CatalogUpdate.NOT_DUE) {
                if (sync.sync(src).isSuccess) runCatching { library.refreshNextUp() }
            }
        }
        refreshExtras(force)
    }

    /** Trending lists, the guide, details and TMDB lookups: each waits while something plays. */
    private fun refreshExtras(force: Boolean) = scope.launch {
        launch { refreshFreeGuide(force) }
        nl.boschtv.tv.data.Watching.awaitIdle()
        // New trending lists: tell the screens to rebuild their rows.
        if (runCatching { trends.refresh(force) }.getOrDefault(false)) sync.version.value++
        launch { runCatching { refreshGuide() } }   // a large download: nothing else waits for it
        launch { runCatching { enricher.run(maxItems = 200) } }
        launch { runCatching { calendar.refresh() } }
        // TMDB lookups: the first batch holds what the home rows show, so the screens rebuild after it.
        launch {
            var batches = 0
            val done = runCatching { trends.lookUp(4000) { if (++batches == 1) sync.version.value++ } }.getOrDefault(0)
            if (done > 0 && batches > 1) sync.version.value++
        }
        runCatching { watchNext.publish() }
    }

    /**
     * Whether the catalog should be updated now ([nl.boschtv.tv.data.catalogUpdate]). Ignoring that the app
     * just opened: the caller waited for that already, or ([SyncWorker]) asks with [startGrace].
     */
    suspend fun catalogUpdate(startGrace: Boolean = false): CatalogUpdate = nl.boschtv.tv.data.catalogUpdate(
        ageMs = System.currentTimeMillis() - prefs.lastSync(),
        reformat = prefs.catalogFormat() != nl.boschtv.tv.data.CATALOG_FORMAT,
        unfinished = prefs.syncUnfinished(),
        watching = nl.boschtv.tv.data.Watching.active,
        justOpened = startGrace && nl.boschtv.tv.data.Watching.justOpened(),
    )

}

class App : Application(), ImageLoaderFactory {
    lateinit var container: AppContainer
        private set

    override fun attachBaseContext(base: android.content.Context) = super.attachBaseContext(nl.boschtv.tv.ui.AppLanguage.wrap(base))

    override fun onCreate() {
        super.onCreate()
        nl.boschtv.tv.ui.Texts.init(resources)
        nl.boschtv.tv.data.Clock.running = android.os.SystemClock::elapsedRealtime
        container = AppContainer(this)
        // The database of versions before 2.0: gone on nearly every TV, so not something to wait for at start.
        container.scope.launch(Dispatchers.IO) { runCatching { deleteDatabase("boschtv.db") } }
        SyncWorker.schedule(this)
        container.scope.launch { container.prefs.hideScores.collect { nl.boschtv.tv.data.sport.Scores.hide.value = it } }
        container.follows.start()
        container.statsLeagues.start()
        container.alerts.start()
        container.reminders.start()
        container.notices.start()
        // Every alert also goes in the list of notifications.
        container.scope.launch {
            container.alerts.alerts.collect { a ->
                val (title, line) = nl.boschtv.tv.ui.alertText(a)
                val m = nl.boschtv.tv.data.sport.MatchAlerts.momentOf(a.change)
                container.notices.add(title, line, a.channel?.family?.takeIf { a.sure }, a.event.id.takeIf { m != null && a.sure }, m?.takeIf { a.sure }?.let(nl.boschtv.tv.data.sport.MatchAlerts::momentKey))
            }
        }
        // An update that never finished can keep the app "installing" on the TV's home screen. A new version starts
        // here right after it went in, so one stuck beside it is gone at once too.
        container.scope.launch { container.updater.closeLeftovers() }
        nl.boschtv.tv.system.UpdateWorker.schedule(this)
        // Whether the app is on screen; when it leaves, a new version may go in (see Updater.autoUpdate).
        registerActivityLifecycleCallbacks(object : ActivityLifecycleCallbacks {
            override fun onActivityStarted(a: android.app.Activity) { if (shown++ == 0) { container.household.look(); container.calendar.look() } }
            override fun onActivityStopped(a: android.app.Activity) {
                shown = (shown - 1).coerceAtLeast(0)
                if (shown == 0) container.household.rested()
                if (shown == 0) container.scope.launch {
                    delay(30_000)   // not for a moment between two screens, or a quick look at the home screen
                    runCatching { container.updater.autoUpdate { onScreen } }
                }
            }
            override fun onActivityCreated(a: android.app.Activity, b: android.os.Bundle?) = Unit
            override fun onActivityResumed(a: android.app.Activity) = Unit
            override fun onActivityPaused(a: android.app.Activity) = Unit
            override fun onActivitySaveInstanceState(a: android.app.Activity, b: android.os.Bundle) = Unit
            override fun onActivityDestroyed(a: android.app.Activity) = Unit
        })
    }

    @Volatile private var shown = 0
    /** One of the app's screens is showing (a player too), or something plays. */
    val onScreen: Boolean get() = shown > 0 || nl.boschtv.tv.data.Watching.active

    override fun newImageLoader(): ImageLoader = ImageLoader.Builder(this)
        .okHttpClient {
            container.http.newBuilder().readTimeout(20, TimeUnit.SECONDS)
                // Its own queue, and a wider one than the usual five at a time per server: nearly every picture
                // comes from one server, and a tile on screen waited behind the ones fetched ahead.
                .dispatcher(okhttp3.Dispatcher().apply { maxRequests = 32; maxRequestsPerHost = 12 })
                .addInterceptor { chain -> chain.proceed(chain.request().newBuilder().header("User-Agent", USER_AGENT).build()) }
                .build()
        }
        .components { add(coil.decode.SvgDecoder.Factory()) }   // for your own SVG service logos
        .memoryCache { MemoryCache.Builder(this).maxSizePercent(0.2).build() }
        .diskCache { DiskCache.Builder().directory(cacheDir.resolve("images")).maxSizeBytes(300L * 1024 * 1024).build() }
        .crossfade(120)
        .respectCacheHeaders(false)
        .build()
}
