package nl.boschtv.tv.data

import android.content.Context
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.intPreferencesKey
import androidx.datastore.preferences.core.longPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import nl.boschtv.tv.core.ContentPrefs
import nl.boschtv.tv.core.Country
import nl.boschtv.tv.core.Language
import nl.boschtv.tv.data.xtream.Account
import nl.boschtv.tv.data.xtream.Source
import nl.boschtv.tv.data.xtream.Subscription
import nl.boschtv.tv.data.xtream.Subscriptions

private val Context.store by preferencesDataStore(name = "boschtv")

data class AccountState(val expiresAt: Long?, val maxConnections: Int, val trial: Boolean, val problem: String?)

class Prefs(private val context: Context) {
    private object K {
        val HOST = stringPreferencesKey("host")
        val USER = stringPreferencesKey("user")
        val PASS = stringPreferencesKey("pass")
        val ENGLISH = booleanPreferencesKey("english")
        val BELGIAN = booleanPreferencesKey("belgian")
        val ENGLISH_LIVE = booleanPreferencesKey("english_live")
        val LAST_SYNC = longPreferencesKey("last_sync")
        val SYNCED_BY = longPreferencesKey("synced_by")
        val CATALOG_FORMAT = longPreferencesKey("catalog_format")
        val SYNC_UNFINISHED = booleanPreferencesKey("sync_unfinished")
        val TMDB_RULES_AT = longPreferencesKey("tmdb_rules_5_at")
        val LAST_TRENDS = longPreferencesKey("last_trends")
        // Renamed when the guide gained subtitles, categories and pictures: an updated app reads it again at once.
        // v3: matches stored under their clubs (SportTitles): read once more after the update.
        val LAST_GUIDE = longPreferencesKey("last_guide_v3")
        // v2: matches stored under their clubs (SportTitles): a new name reads the free guide again once after the update.
        // v3: ESPN 1 found under the guide's "ESPN": read again once.
        // Now per country ("NL1:1798650000000,BE2:0"): one that did not come in is not taken for done with the others.
        val FREE_GUIDES = stringPreferencesKey("free_guides")
        val LAST_CHANNEL = longPreferencesKey("last_channel")
        /** Matches with alerts on: "<ESPN id>@<until, ms>", one per line. */
        val MATCH_ALERTS = stringPreferencesKey("match_alerts")
        /** What each of those is called, for the list of what is on: "<key>\t<name>", one per line. */
        val ALERT_NAMES = stringPreferencesKey("alert_names")
        val ALERT_CHOICES = stringPreferencesKey("alert_choices")
        /** The notifications of the last days (alerts, reminders), newest first; see Notices. */
        val NOTICES = stringPreferencesKey("notices")
        val NOTICES_SEEN = longPreferencesKey("notices_seen")
        val LAST_GROUP = stringPreferencesKey("last_group")
        // "live_ext" held "m3u8" for everyone before TS became the first choice: read under a new name, so that old value goes.
        val LIVE_EXT = stringPreferencesKey("live_format")
        /** The channel last watched, by its name ([nl.boschtv.tv.data.db.ChannelEntity.family]): kept with another provider too. */
        val LAST_FAMILY = stringPreferencesKey("last_family")
        val DEVICES_ASKED = booleanPreferencesKey("devices_asked")
        /** The app was last left on the Live TV page: it opens there again. */
        val START_LIVE = booleanPreferencesKey("start_live")
        val EXPIRES = longPreferencesKey("expires")
        val MAX_CONN = longPreferencesKey("max_conn")
        val TRIAL = booleanPreferencesKey("trial")
        val PROBLEM = stringPreferencesKey("problem")
        val SYNC_REPORT = stringPreferencesKey("sync_report")
        /** The one language chosen before there was a list; kept as it was, see [ContentPrefs.legacyHome]. */
        val HOME_LANGUAGE = stringPreferencesKey("home_language")
        /** The languages of films and series in order: "DUTCH,FLEMISH,ENGLISH". */
        val LANGUAGES = stringPreferencesKey("languages")
        /** The countries of the TV channels in order: "NL,BE,UK:sport". */
        val TV_COUNTRIES = stringPreferencesKey("tv_countries")
        /** How many channels this provider has per country: "IR=243,NL=203". */
        val COUNTRY_COUNTS = stringPreferencesKey("country_counts")
        /** How many films and series this provider has per language: "PERSIAN=14200,ENGLISH=80". */
        val LANGUAGE_COUNTS = stringPreferencesKey("language_counts")
        val SERVER_ZONE = stringPreferencesKey("server_zone")
        val PREVIEWS = booleanPreferencesKey("previews")
        val PREVIEW_SOUND = booleanPreferencesKey("preview_sound")
        val UPDATE_SNOOZE = stringPreferencesKey("update_snooze")
        val SERVICE_LOGOS = stringPreferencesKey("service_logos")
        val PROFILE = longPreferencesKey("profile")
        val SPORT_FOLLOWS = stringPreferencesKey("sport_follows")
        /** The leagues switched on or off for the Stats page, per profile; see StatsLeagues. */
        val STATS_LEAGUES = stringPreferencesKey("stats_leagues")
        /** The alphabet each profile last typed with: "3:PERSIAN,1:LATIN". */
        val KEYBOARDS = stringPreferencesKey("keyboards")
        val HIDE_SCORES = booleanPreferencesKey("hide_scores")
        val SLEEP_CHECK = booleanPreferencesKey("sleep_check")
        val SUBS = stringPreferencesKey("subscriptions")
        val ACTIVE_SUB = longPreferencesKey("active_subscription")
        /** Everything learned about one provider: forgotten when another subscription takes over. */
        val LEARNED get() = listOf(EXPIRES, MAX_CONN, TRIAL, PROBLEM, SERVER_ZONE, LIVE_EXT, LAST_SYNC, SYNCED_BY, CATALOG_FORMAT, SYNC_UNFINISHED, LAST_TRENDS, LAST_GUIDE, FREE_GUIDES, SYNC_REPORT, COUNTRY_COUNTS, LANGUAGE_COUNTS, LAST_CHANNEL, LAST_GROUP)
    }

    /** The profile that is watching; null before one was ever chosen. */
    val profile: Flow<Long?> = context.store.data.map { it[K.PROFILE] }.distinctUntilChanged()
    suspend fun saveProfile(id: Long) = context.store.edit { it[K.PROFILE] = id }

    val source: Flow<Source> = context.store.data
        .map { Source(it[K.HOST].orEmpty(), it[K.USER].orEmpty(), it[K.PASS].orEmpty()) }
        .distinctUntilChanged()

    /**
     * Every subscription saved on this TV; [source] is the one in use. An install from before there could
     * be more than one has just its login, which counts as subscription 0.
     */
    val subscriptions: Flow<List<Subscription>> = context.store.data.map { saved(it) }.distinctUntilChanged()
    val activeSubscription: Flow<Int> = context.store.data.map { (it[K.ACTIVE_SUB] ?: 0L).toInt() }.distinctUntilChanged()
    suspend fun activeSubscription(): Int = activeSubscription.first()

    private fun saved(p: androidx.datastore.preferences.core.Preferences): List<Subscription> {
        val list = Subscriptions.decode(p[K.SUBS])
        val current = Source(p[K.HOST].orEmpty(), p[K.USER].orEmpty(), p[K.PASS].orEmpty())
        return if (list.isEmpty() && current.isConfigured) listOf(Subscription((p[K.ACTIVE_SUB] ?: 0L).toInt(), current)) else list
    }

    /** Saves another subscription next to the ones there are (or a new password for one of them). Returns its id. */
    suspend fun addSubscription(s: Source): Int {
        var id = 0
        context.store.edit { val (list, newId) = Subscriptions.with(saved(it), s); it[K.SUBS] = Subscriptions.encode(list); id = newId }
        return id
    }

    /**
     * Makes subscription [id] the one in use. Its catalog is a database of its own, which the app opens
     * when it starts: the caller restarts the app afterwards.
     */
    suspend fun activate(id: Int) = context.store.edit {
        val list = saved(it)
        val sub = list.firstOrNull { s -> s.id == id } ?: return@edit
        it[K.SUBS] = Subscriptions.encode(list)
        it[K.HOST] = sub.source.host; it[K.USER] = sub.source.username; it[K.PASS] = sub.source.password
        it[K.ACTIVE_SUB] = id.toLong()
        K.LEARNED.forEach { key -> it.remove(key) }
    }

    /** Forgets a subscription that is not the one in use. */
    suspend fun removeSubscription(id: Int) = context.store.edit {
        if ((it[K.ACTIVE_SUB] ?: 0L).toInt() == id) return@edit
        it[K.SUBS] = Subscriptions.encode(saved(it).filter { s -> s.id != id })
    }

    val content: Flow<ContentPrefs> = context.store.data
        .map(::contentOf).distinctUntilChanged()

    private fun contentOf(p: androidx.datastore.preferences.core.Preferences): ContentPrefs {
        val old = ContentPrefs.legacy(Language.named(p[K.HOME_LANGUAGE]), p[K.BELGIAN] ?: true, p[K.ENGLISH] ?: true, p[K.ENGLISH_LIVE] ?: false)
        return old.with(p[K.LANGUAGES], p[K.TV_COUNTRIES])
    }

    /** How many channels the provider has per country, most first; empty before the first catalog update. */
    val countryCounts: Flow<Map<Country, Int>> = context.store.data.map { counts(it[K.COUNTRY_COUNTS], Country::stored) }.distinctUntilChanged()
    suspend fun saveCountryCounts(counts: Map<Country, Int>) = context.store.edit { it[K.COUNTRY_COUNTS] = counted(counts) { c -> c.code } }

    /** How many films and series the provider has per language, most first; empty before the first catalog update. */
    val languageCounts: Flow<Map<Language, Int>> = context.store.data.map { counts(it[K.LANGUAGE_COUNTS], Language::named) }.distinctUntilChanged()
    suspend fun saveLanguageCounts(counts: Map<Language, Int>) = context.store.edit { it[K.LANGUAGE_COUNTS] = counted(counts) { l -> l.name } }

    /** "IR=243,NL=203", as [counted] writes it. */
    private fun <T> counts(text: String?, of: (String) -> T?): Map<T, Int> = text.orEmpty().split(',').mapNotNull { part ->
        val (code, n) = part.split('=').takeIf { it.size == 2 } ?: return@mapNotNull null
        (of(code) ?: return@mapNotNull null) to (n.toIntOrNull() ?: return@mapNotNull null)
    }.toMap()
    private fun <T> counted(counts: Map<T, Int>, code: (T) -> String): String =
        counts.entries.sortedByDescending { it.value }.joinToString(",") { (it, n) -> "${code(it)}=$n" }

    val lastSync: Flow<Long> = context.store.data.map { it[K.LAST_SYNC] ?: 0L }.distinctUntilChanged()

    val account: Flow<AccountState> = context.store.data.map {
        AccountState(it[K.EXPIRES], (it[K.MAX_CONN] ?: 1L).toInt(), it[K.TRIAL] ?: false, it[K.PROBLEM])
    }.distinctUntilChanged()

    /** One-line summary of how well the last sync understood the provider's catalog. */
    val syncReport: Flow<String?> = context.store.data.map { it[K.SYNC_REPORT] }.distinctUntilChanged()
    suspend fun saveSyncReport(text: String) = context.store.edit { it[K.SYNC_REPORT] = text }

    suspend fun serviceLogos(): String? = context.store.data.first()[K.SERVICE_LOGOS]
    suspend fun saveServiceLogos(text: String) = context.store.edit { it[K.SERVICE_LOGOS] = text }

    /** The version whose update window was put off with "Later", while that lasts (24 hours). */
    val snoozedUpdate: Flow<String?> = context.store.data.map { p ->
        p[K.UPDATE_SNOOZE]?.split('|')?.takeIf { it.size == 2 && (it[1].toLongOrNull() ?: 0L) > System.currentTimeMillis() }?.get(0)
    }.distinctUntilChanged()
    suspend fun snoozeUpdate(version: String) = context.store.edit { it[K.UPDATE_SNOOZE] = "$version|${System.currentTimeMillis() + 24 * 3600_000L}" }

    /** Hover previews on the home screens: whether they play, and whether with sound. Both on by default. */
    val previews: Flow<Pair<Boolean, Boolean>> = context.store.data
        .map { (it[K.PREVIEWS] ?: true) to (it[K.PREVIEW_SOUND] ?: true) }.distinctUntilChanged()
    suspend fun setPreviews(on: Boolean, sound: Boolean) = context.store.edit { it[K.PREVIEWS] = on; it[K.PREVIEW_SOUND] = sound }

    /** The alphabet each profile last had on the search keyboard, by the profile's id. */
    val keyboards: Flow<Map<Long, String>> = context.store.data.map { keyboards(it[K.KEYBOARDS]) }.distinctUntilChanged()
    suspend fun setKeyboard(profile: Long, name: String) = context.store.edit { p ->
        p[K.KEYBOARDS] = (keyboards(p[K.KEYBOARDS]) + (profile to name)).entries.joinToString(",") { "${it.key}:${it.value}" }
    }
    private fun keyboards(stored: String?): Map<Long, String> = stored.orEmpty().split(',')
        .mapNotNull { e -> e.substringBefore(':').toLongOrNull()?.let { it to e.substringAfter(':') } }.toMap()

    /** No spoilers: scores stay hidden until asked for ([nl.boschtv.tv.data.sport.Scores]). Off by default. */
    val hideScores: Flow<Boolean> = context.store.data.map { it[K.HIDE_SCORES] ?: false }.distinctUntilChanged()
    suspend fun setHideScores(on: Boolean) = context.store.edit { it[K.HIDE_SCORES] = on }

    /** "Are you still watching?" after a few episodes in a row without touching the remote. On by default. */
    val sleepCheck: Flow<Boolean> = context.store.data.map { it[K.SLEEP_CHECK] ?: true }.distinctUntilChanged()
    suspend fun setSleepCheck(on: Boolean) = context.store.edit { it[K.SLEEP_CHECK] = on }

    /** The provider server's time zone for catch-up addresses; null when the provider does not say. */
    suspend fun serverZone(): String? = context.store.data.first()[K.SERVER_ZONE]

    suspend fun source(): Source = source.first()
    suspend fun content(): ContentPrefs = content.first()
    suspend fun lastSync(): Long = lastSync.first()
    /**
     * How the stored catalog was read ([CATALOG_FORMAT]). Catalogs from before the number existed count
     * as format 1 when 2.8.0 (versionCode 28) or later made them: that is how 2.8.0 reads names.
     */
    suspend fun catalogFormat(): Long {
        val p = context.store.data.first()
        return p[K.CATALOG_FORMAT] ?: if ((p[K.SYNCED_BY] ?: 0L) >= 28L) 1L else 0L
    }
    /** A catalog update started and did not get to the end (cut off, app closed): it is done again. */
    suspend fun syncUnfinished(): Boolean = context.store.data.first()[K.SYNC_UNFINISHED] ?: false
    suspend fun markSyncStarted() = context.store.edit { it[K.SYNC_UNFINISHED] = true }
    /**
     * Since when TMDB answers are stored the current way (backdrops without text): a title looked up before
     * that is asked again when it is shown (now: TMDB's title must match the provider's name). Set the first time this version runs.
     */
    suspend fun tmdbRulesAt(): Long {
        context.store.data.first()[K.TMDB_RULES_AT]?.let { return it }
        val now = System.currentTimeMillis()
        context.store.edit { if (it[K.TMDB_RULES_AT] == null) it[K.TMDB_RULES_AT] = now }
        return context.store.data.first()[K.TMDB_RULES_AT] ?: now
    }

    /** First login on this TV, before its language is asked: the TV's own language is the one chosen to start with. */
    suspend fun startFromDeviceLanguage() = context.store.edit {
        startNew(it)
    }

    private fun startNew(p: androidx.datastore.preferences.core.MutablePreferences) {
        if (p[K.HOME_LANGUAGE] != null || p[K.LANGUAGES] != null || !p[K.HOST].isNullOrEmpty()) return
        write(p, ContentPrefs.start(Language.ofDevice(), Country.ofDevice()))
        p[K.HOME_LANGUAGE] = Language.ofDevice().name
    }

    private fun write(p: androidx.datastore.preferences.core.MutablePreferences, c: ContentPrefs) {
        p[K.LANGUAGES] = c.storedLanguages; p[K.TV_COUNTRIES] = c.storedTv
    }

    suspend fun saveSource(s: Source) = context.store.edit {
        // First login on this TV: start from the TV's own language (changeable in Settings).
        // Installs from before this setting existed have no value and stay Dutch.
        startNew(it)
        // The first login, or logging in again after logging out: it takes the catalog that is open now.
        val id = (it[K.ACTIVE_SUB] ?: 0L).toInt()
        it[K.SUBS] = Subscriptions.encode(saved(it).filter { sub -> sub.id != id } + Subscription(id, s))
        it[K.HOST] = s.host; it[K.USER] = s.username; it[K.PASS] = s.password
    }

    suspend fun saveAccount(a: Account) = context.store.edit {
        if (a.expiresAt != null) it[K.EXPIRES] = a.expiresAt else it.remove(K.EXPIRES)
        it[K.MAX_CONN] = a.maxConnections.toLong()
        it[K.TRIAL] = a.trial
        // The provider's own stream (MPEG-TS) when the account allows it: it is the channel as broadcast, with
        // nothing in between. HLS cuts it into pieces first, which adds delay and, on many servers, hiccups.
        it[K.LIVE_EXT] = if ("ts" in a.formats || a.formats.isEmpty()) "ts" else "m3u8"
        if (a.active) it.remove(K.PROBLEM) else it[K.PROBLEM] = a.message
        if (a.timezone != null) it[K.SERVER_ZONE] = a.timezone else it.remove(K.SERVER_ZONE)
    }

    suspend fun setProblem(message: String?) = context.store.edit {
        if (message == null) it.remove(K.PROBLEM) else it[K.PROBLEM] = message
    }

    suspend fun saveContent(c: ContentPrefs) = context.store.edit { write(it, c) }

    suspend fun lastTrends(): Long = context.store.data.first()[K.LAST_TRENDS] ?: 0L
    suspend fun markTrends() = context.store.edit { it[K.LAST_TRENDS] = System.currentTimeMillis() }

    /** The clubs and drivers followed, of every profile ([nl.boschtv.tv.data.sport.Follows]). */
    suspend fun sportFollows(): String = context.store.data.first()[K.SPORT_FOLLOWS].orEmpty()
    suspend fun saveSportFollows(v: String) = context.store.edit { it[K.SPORT_FOLLOWS] = v }
    suspend fun statsLeagues(): String = context.store.data.first()[K.STATS_LEAGUES].orEmpty()
    suspend fun saveStatsLeagues(v: String) = context.store.edit { it[K.STATS_LEAGUES] = v }

    suspend fun matchAlerts(): String = context.store.data.first()[K.MATCH_ALERTS].orEmpty()
    suspend fun saveMatchAlerts(v: String) = context.store.edit { it[K.MATCH_ALERTS] = v }
    suspend fun alertNames(): String = context.store.data.first()[K.ALERT_NAMES].orEmpty()
    suspend fun saveAlertNames(v: String) = context.store.edit { it[K.ALERT_NAMES] = v }
    /** What you want to be told for each alert and how ([nl.boschtv.tv.data.sport.AlertChoice]), one a line. */
    suspend fun alertChoices(): String = context.store.data.first()[K.ALERT_CHOICES].orEmpty()
    suspend fun saveAlertChoices(v: String) = context.store.edit { it[K.ALERT_CHOICES] = v }
    suspend fun notices(): String = context.store.data.first()[K.NOTICES].orEmpty()
    suspend fun noticesSeen(): Long = context.store.data.first()[K.NOTICES_SEEN] ?: 0L
    suspend fun saveNotices(v: String, seen: Long) = context.store.edit { it[K.NOTICES] = v; it[K.NOTICES_SEEN] = seen }
    suspend fun lastGuide(): Long = context.store.data.first()[K.LAST_GUIDE] ?: 0L
    suspend fun markGuide(at: Long = System.currentTimeMillis()) = context.store.edit { it[K.LAST_GUIDE] = at }
    /** The guide download was cut off because something started playing: it is due again. */
    suspend fun unmarkGuide() = context.store.edit { it.remove(K.LAST_GUIDE) }
    /** When each country's free guide was last read, by its code. */
    suspend fun freeGuides(): Map<String, Long> = readMarks(context.store.data.first()[K.FREE_GUIDES].orEmpty())
    suspend fun markFreeGuide(code: String, at: Long = System.currentTimeMillis()) = context.store.edit { p ->
        p[K.FREE_GUIDES] = (readMarks(p[K.FREE_GUIDES].orEmpty()) + (code to at)).entries.joinToString(",") { "${it.key}:${it.value}" }
    }
    private fun readMarks(stored: String): Map<String, Long> = stored.split(',').mapNotNull { part ->
        val at = part.substringAfter(':', "").toLongOrNull() ?: return@mapNotNull null
        part.substringBefore(':') to at
    }.toMap()

    suspend fun markSynced() = context.store.edit {
        it[K.LAST_SYNC] = System.currentTimeMillis()
        it[K.SYNCED_BY] = nl.boschtv.tv.BuildConfig.VERSION_CODE.toLong()
        it[K.CATALOG_FORMAT] = CATALOG_FORMAT
        it[K.SYNC_UNFINISHED] = false
    }

    suspend fun liveExt(): String = context.store.data.first()[K.LIVE_EXT] ?: "ts"
    suspend fun lastChannel(): Pair<Long?, String?> = context.store.data.first().let { it[K.LAST_CHANNEL] to it[K.LAST_GROUP] }
    suspend fun saveLastChannel(id: Long, group: String) = context.store.edit { it[K.LAST_CHANNEL] = id; it[K.LAST_GROUP] = group }
    suspend fun lastFamily(): String? = context.store.data.first()[K.LAST_FAMILY]
    suspend fun saveLastFamily(family: String, group: String) = context.store.edit { it[K.LAST_FAMILY] = family; it[K.LAST_GROUP] = group }

    /** Whether to share profiles with other devices was asked, or turned on: it is not asked by itself again. */
    suspend fun devicesAsked(): Boolean = context.store.data.first()[K.DEVICES_ASKED] ?: false
    suspend fun saveDevicesAsked() { context.store.edit { it[K.DEVICES_ASKED] = true } }
    /** Whether the app opens on the Live TV page: where it was when it was last left. */
    suspend fun startOnLive(): Boolean = context.store.data.first()[K.START_LIVE] ?: false
    suspend fun saveStartOnLive(live: Boolean) = context.store.edit { it[K.START_LIVE] = live }

    /**
     * Forgets the IPTV subscription and everything that was learned about that provider. What belongs to
     * the people on this TV stays: language and preview choices, and who is watching. Returns the id of the
     * subscription that takes over when another one is saved, null when this was the only one.
     */
    suspend fun logout(): Int? {
        var next: Int? = null
        context.store.edit {
            // An install from before the language setting existed is Dutch without saying so. Write that down,
            // or the next login would take it for a new install and switch to the TV's own language.
            if (it[K.HOME_LANGUAGE] == null && !it[K.HOST].isNullOrEmpty()) it[K.HOME_LANGUAGE] = Language.DUTCH.name
            val id = (it[K.ACTIVE_SUB] ?: 0L).toInt()
            val rest = saved(it).filter { s -> s.id != id }
            it[K.SUBS] = Subscriptions.encode(rest)
            (listOf(K.HOST, K.USER, K.PASS) + K.LEARNED).forEach { key -> it.remove(key) }
            // Another subscription is saved: that one takes over (the caller restarts the app onto its catalog).
            rest.firstOrNull()?.let { sub ->
                it[K.HOST] = sub.source.host; it[K.USER] = sub.source.username; it[K.PASS] = sub.source.password
                it[K.ACTIVE_SUB] = sub.id.toLong()
                next = sub.id
            }
        }
        return next
    }
}

/** The tiles of plain poster rows: posters, posters with the selected one wide, or all wide. */
enum class Tiles { POSTERS, WIDE_SELECTED, ALL_WIDE }

/**
 * How the rows look. Fixed: the app decides its own look, and these defaults are it (the glow and the
 * other tile layouts were try-outs; what a TV saved for them back then is ignored). [glow]: light around the selected tile. [tiles]: see [Tiles].
 * [wideSize]: 0 small, 1 medium, 2 large, for rows of all-wide tiles.
 */
data class Look(val glow: Boolean = false, val tiles: Tiles = Tiles.WIDE_SELECTED, val wideSize: Int = 1) {
    val wideFocus get() = tiles == Tiles.WIDE_SELECTED
    val allWide get() = tiles == Tiles.ALL_WIDE
}
