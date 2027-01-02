package nl.boschtv.tv.data

import nl.boschtv.tv.R
import nl.boschtv.tv.ui.Texts
import android.content.Context
import androidx.room.withTransaction
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.asCoroutineDispatcher
import kotlinx.coroutines.withContext
import nl.boschtv.tv.App
import nl.boschtv.tv.core.Categories
import nl.boschtv.tv.core.ContentPrefs
import nl.boschtv.tv.core.Tags
import nl.boschtv.tv.core.ProviderProfile
import nl.boschtv.tv.core.CategoryInfo
import nl.boschtv.tv.core.Flags
import nl.boschtv.tv.core.Genre
import nl.boschtv.tv.core.JsonObj
import nl.boschtv.tv.core.ChannelGroup
import nl.boschtv.tv.core.ChannelKind
import nl.boschtv.tv.core.ChannelKinds
import nl.boschtv.tv.core.Country
import nl.boschtv.tv.core.Language
import nl.boschtv.tv.core.Mark
import nl.boschtv.tv.core.Titles
import nl.boschtv.tv.data.db.AppDatabase
import nl.boschtv.tv.data.db.ChannelEntity
import nl.boschtv.tv.data.db.ChannelGroupEntity
import nl.boschtv.tv.data.db.KIND_MOVIE
import nl.boschtv.tv.data.db.KIND_SERIES
import nl.boschtv.tv.data.db.TitleCore
import nl.boschtv.tv.data.db.TitleEntity
import nl.boschtv.tv.data.xtream.AuthException
import nl.boschtv.tv.data.xtream.Source
import nl.boschtv.tv.data.xtream.XtreamClient
import java.util.concurrent.TimeUnit

/** What is for children: films of these kinds are dubbed in countries that keep the sound of every other film. */
internal val FOR_CHILDREN = Genre.KIDS.bit or Genre.FAMILY.bit or Genre.ANIMATION.bit

/**
 * How the catalog update reads the provider's lists: names, labels, languages, genres, versions. Raise it
 * when a change makes the same list come out differently, so every TV redoes its catalog right after
 * updating the app instead of at its next regular update (within a few hours). CatalogFormatTest fails
 * when the reading changes and this number did not.
 */
const val CATALOG_FORMAT = 10L

/**
 * Catalogs stored before this one can still have the description and picture of the film that was listed under
 * another one's number ("Avengers: Doomsday" with those of "Avengers: Endgame Encore").
 */
private const val PARTED_CLEANLY = 9L

/** How many spare copies of a title are kept. */
internal const val MAX_COPIES = 4

sealed interface SyncState {
    data object Idle : SyncState
    /** [shown]: asked for by the viewer (Settings), so its progress shows on every screen; a background update shows nowhere but Settings. */
    data class Running(val progress: Float, val message: String, val shown: Boolean = false) : SyncState
    data class Failed(val message: String) : SyncState
}

/** A film/series while it is being merged across provider categories. */
private class Candidate(
    override var key: String, val kind: Int, var sourceId: Long, override var name: String, override var year: Int?,
    var poster: String?, var container: String?, var addedTs: Long, var rating: Double, var lang: Int,
    var genres: Long, var services: Long, var flags: Int, var topRank: Int,
    var dubbed: Boolean, var quality: String?, var plot: String?, var backdrop: String?,
    /** Its category or its own name says which language it is for (a "MULTI" listing says nothing). */
    var labelled: Boolean = true,
    /** The language exactly: Flemish and Dutch both count as [lang] 0, but are not the same listing. */
    var exact: Language = Language.DUTCH,
    /** The provider's own subtitles or sound on this copy, in [exact]. */
    var mark: Mark? = null,
    /** The provider says it carries several languages ("MULTI Landman", or a group of that name). */
    var multi: Boolean = false,
) : Listed {
    /** Another film was listed under this one's number and has been taken out. */
    var parted = false
    /** The title's other listings, with what they are; turned into its versions once every listing has been seen. */
    val copies = ArrayList<Listing>()
    // Lowest wins, in this order: the viewer's languages as they put them; a listing made for that language
    // before one that names none ("MULTI" carries every dub at once, is several times heavier and its
    // subtitles are a guess), whatever its quality; then undubbed before dubbed; then plain before 4K/HEVC.
    val score get() = listingScore(lang, labelled, dubbed, quality)

    fun copied() = Candidate(
        key, kind, sourceId, name, year, poster, container, addedTs, rating, lang, genres, services, flags, topRank,
        dubbed, quality, plot, backdrop, labelled, exact, mark, multi,
    ).also { it.copies += copies }
}

/**
 * Films that are listed twice because the provider's subtitled and dubbed copies disagree by one year ("V for
 * Vendetta" 2005 and 2006). [marks]: per key ("m:n:v for vendetta:2005") what its copies are. Only two of
 * one name, a year apart, the one all subtitled and the other all dubbed: that is one film in two ways, while
 * two subtitled ones may well be a film and its remake. Gives the earlier key and the later one.
 */
internal fun yearApart(marks: Map<String, Set<Mark?>>): List<Pair<String, String>> {
    val byName = HashMap<String, MutableList<String>>()
    for (key in marks.keys) if (key.startsWith("m:n:")) byName.getOrPut(key.substringBeforeLast(':')) { ArrayList(2) } += key
    fun year(key: String) = key.substringAfterLast(':').toIntOrNull() ?: 0
    return byName.mapNotNull { (_, keys) ->
        val (a, b) = keys.takeIf { it.size == 2 }?.sortedBy(::year) ?: return@mapNotNull null
        (a to b).takeIf { year(a) > 0 && year(b) == year(a) + 1 && setOf(marks[a], marks[b]) == setOf(setOf(Mark.SUB), setOf(Mark.DUB)) }
    }
}

/** Which of a title's listings is shown and played; lowest wins. [lang]: the step in the viewer's languages. */
internal fun listingScore(lang: Int, labelled: Boolean, dubbed: Boolean, quality: String?): Int =
    lang * 100 + (if (labelled) 0 else 50) + (if (dubbed) 10 else 0) + (if (quality != null) 4 else 0)

/**
 * One listing of a title: [language] exactly, [quality] null for plain, [mark] the provider's own subtitles
 * or sound in that language, [dubbed] a copy that calls itself dubbed in Dutch, [lang] the step in the
 * viewer's languages, [container] a film's file type, [multi] a copy the provider marks "MULTI".
 */
internal data class Listing(
    val id: Long, val language: Language, val labelled: Boolean, val quality: String?,
    val mark: Mark? = null, val lang: Int = 0, val dubbed: Boolean = false, val container: String? = null, val multi: Boolean = false,
) {
    /** What it is watched in, for the version list: "en", "dub:fa" (Persian sound), "sub:fa" (Persian subtitles in the picture). */
    val token: String get() = when (mark) { Mark.DUB -> "dub:${language.token}"; Mark.SUB -> "sub:${language.token}"; null -> language.token }
    fun alike(o: Listing) = language == o.language && mark == o.mark
}

/** The line that says what the main listing itself is, when its place in the viewer's order does not: "fa", "sub:fa", "multi". */
private fun mainLine(main: Listing): List<String> = when {
    main.mark != null || (main.lang > 0 && main.language != Language.ENGLISH) -> main.token
    main.multi -> "multi"
    else -> null
}?.let { listOf("${main.id};;$MAIN;$it") } ?: emptyList()

/**
 * The alts lines of a series: a listing in exactly the same language that is sharper ("4K", "Dolby Vision")
 * is offered as a choice, labelled with its quality; every other listing is a [COPY] the player may fall
 * back on when an episode arrives too slowly, and that can be picked in the player's version list. A copy
 * says what it is next to the one that plays ([copyDesc]): "en 4K", "multi", or nothing (the same, elsewhere).
 */
internal fun seriesAlts(main: Listing, others: List<Listing>, max: Int): List<String> {
    val sharper = SHARPER
    val choices = if (!main.labelled) emptyList() else others
        .filter { it.labelled && it.alike(main) && it.quality in sharper && it.quality != main.quality }
        .sortedBy { if (it.quality == "Dolby Vision") 0 else 1 }
        .distinctBy { it.quality }
        .filter { it.id != main.id }
    val rest = others.filter { it !in choices && it.id != main.id }.distinctBy { it.id }
    return mainLine(main) + choices.map { "${it.id};;${it.quality}" } + rest.take((max - choices.size).coerceAtLeast(0)).map { "${it.id};;$COPY;${copyDesc(it, main)}" }
}

/**
 * A film's alts lines: the first copy in each other language the viewer follows ("en"), dubbed or with the
 * provider's subtitles ("dub:fa", "sub:fa"), or in another quality ("4K") is a version to choose; every
 * other file stays available in the player's version list as a [COPY] that says what it is, at most [max].
 *
 * A sharper version gets ";same" when it comes from a listing made for exactly the language of the one that
 * plays: the same subtitles, so it may play first. A "MULTI" listing or another language never does.
 *
 * Between languages that keep a film's own sound ([Language.keepsSound]) the other one is no choice but a [COPY]: a
 * button "English audio" next to a Dutch copy that is in English as well says nothing. Not for [children]'s films,
 * which are dubbed there too, often without saying so.
 */
internal fun filmAlts(main: Listing, others: List<Listing>, max: Int, children: Boolean = false): List<String> {
    val lines = LinkedHashMap<String, String>()
    var copies = 0
    for (c in others.filter { it.id != main.id }.distinctBy { it.id }) {
        val label = when {
            c.lang > main.lang || (c.mark != null && c.mark != main.mark) -> c.token
            // Beside a copy with the provider's own sound or subtitles: the film as it was made.
            c.mark == null && main.mark != null -> "original"
            c.dubbed -> "dub"
            else -> null
        }
        // Several languages in one file, as the provider says itself: named like that.
        val multi = label == null && c.multi
        val file = "${c.id};${c.container.orEmpty()}"
        // A film in another language is a choice in its plain form; its other qualities are copies of it.
        val choice = if (label == null) c.quality?.takeIf { !multi || it in SHARPER } else label.takeIf { it == "dub" || (c.quality == null && !c.dubbed) }
        if (choice != null && choice !in lines) {
            val same = choice in SHARPER && main.labelled && c.labelled && c.alike(main)
            val sameSound = !children && choice == c.language.token && main.labelled && main.mark == null && !main.dubbed && main.language.keepsSound && c.language.keepsSound
            lines[choice] = if (sameSound) "$file;$COPY;$choice" else "$file;$choice" + if (same) ";$SAME" else if (multi) ";multi" else ""
        } else if (copies < max) {
            copies++
            lines["$COPY:${c.id}"] = "$file;$COPY;" + listOfNotNull(if (multi) "multi" else label, c.quality.takeIf { label != "dub" }).joinToString(" ")
        }
    }
    return mainLine(main) + lines.values
}

/** The qualities sharper than a plain listing, best first. */
internal val SHARPER = listOf("Dolby Vision", "4K")

/** What a copy is next to the listing that plays: its language when another ("en", "dub:fa", "multi"), its quality. */
internal fun copyDesc(l: Listing, main: Listing): String = listOfNotNull(
    when {
        l.multi -> "multi"
        // The provider does not say what it is, and nor do we.
        !l.labelled -> if (main.labelled) "other" else null
        l.alike(main) && main.labelled -> null
        else -> l.token
    },
    l.quality,
).joinToString(" ")

/** How much of a list of unknown length is in after [n] titles, as far as progress goes: never quite all of it. */
internal fun listPart(n: Int): Float = n / (n + 20_000f)

/** What a country chosen for its sport only keeps. */
private val SPORT_KINDS = setOf(ChannelKind.SPORT, ChannelKind.EVENTS)

private fun Candidate.listing() = Listing(sourceId, exact, labelled, quality, mark, lang, dubbed && mark == null, container.takeIf { kind == KIND_MOVIE }, multi)

class SyncManager(
    private val db: AppDatabase,
    private val client: XtreamClient,
    private val prefs: Prefs,
    private val others: OtherTitles,
    private val onChanged: () -> Unit = {},
) {
    val state = MutableStateFlow<SyncState>(SyncState.Idle)
    /** Bumped whenever the catalog changed, so screens know to reload. */
    val version = MutableStateFlow(0)
    private val mutex = Mutex()


    /**
     * The catalog update parses lists of tens of megabytes. On its own low-priority thread it only
     * uses processor time the screen does not need, so the app never stutters or freezes while it runs.
     * Low priority is several times slower on a TV, so not while the viewer waits for it ([pace]).
     */
    private val background = java.util.concurrent.Executors.newSingleThreadExecutor { r ->
        Thread({ android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_BACKGROUND); r.run() }, "catalog-sync")
    }.asCoroutineDispatcher()

    /**
     * Full refresh. The old catalog stays usable until the new one is completely in; only titles that
     * changed are written. Once started it is finished, also when something starts playing: it runs at
     * low priority and is mostly a download, so starting it over later would only cost more. [shown]:
     * the viewer asked for it, so its progress shows on every screen.
     */
    suspend fun sync(src: Source, shown: Boolean = false, queue: Boolean = false): Result<Unit> = withContext(background) {
        // [queue]: the running update reads the choices as they were, so new ones need their own after it.
        if (mutex.isLocked && !queue) return@withContext Result.success(Unit)
        mutex.withLock {
            this@SyncManager.shown = shown
            val result = runCatching { run(src) }
            result.onSuccess { changed ->
                state.value = SyncState.Idle
                // Nothing new: the screens keep what they show, nothing rebuilds.
                if (changed) { onChanged(); version.value++ }
            }
            result.onFailure { e ->
                if (e is AuthException) prefs.setProblem(e.message)
                state.value = SyncState.Failed(e.message ?: Texts.get(R.string.sync_failed))
            }
            result.map { }
        }
    }

    /**
     * A provider sometimes answers with a stripped list (no posters, no TMDB ids), seen when the line was
     * busy elsewhere. Storing that would blank the artwork and duplicate titles, so the update is dropped
     * and the catalog we have stays. Judged by the titles that are stored already, not a fixed limit: a
     * provider that always lacks many posters keeps working; only posters that suddenly go missing are
     * refused. Titles that are new say nothing: a language just chosen may come with few posters.
     */
    private suspend fun complete(items: Collection<Candidate>, kind: Int, stored: Set<String>) {
        val known = items.filter { it.key in stored }
        if (known.size < 500) return   // the first update, or too few to tell
        val lacked = db.catalog().withoutPoster(kind).toHashSet()
        val before = known.count { it.key in lacked } * 100 / known.size
        val now = known.count { it.poster.isNullOrBlank() } * 100 / known.size
        if (now > before + 25) throw IllegalStateException(Texts.get(R.string.incomplete_list))
    }

    /**
     * The provider gave no titles of this [kind] at all, or no categories to put them in. Providers do that when a
     * line is busy, so what is stored counts as [seen] and stays; the rest of the update goes on.
     */
    private fun keepStored(kind: Int, stored: Set<String>, seen: MutableSet<String>): Collection<Candidate> {
        val prefix = if (kind == KIND_MOVIE) "m:" else "s:"
        stored.filterTo(seen) { it.startsWith(prefix) }
        return emptyList()
    }

    @Volatile private var shown = false
    private fun step(p: Float, msg: String) { pace(); state.value = SyncState.Running(p, msg, shown) }

    /** The viewer is waiting for this update: they asked for it, or there is no catalog yet. */
    private var urgent = false
    private var priority = android.os.Process.THREAD_PRIORITY_BACKGROUND

    /** Full speed for an update somebody waits for, but never at the cost of what plays. On the update's own thread. */
    private fun pace() {
        val want = if (urgent && !Watching.active) android.os.Process.THREAD_PRIORITY_DEFAULT else android.os.Process.THREAD_PRIORITY_BACKGROUND
        if (want == priority) return
        priority = want
        android.os.Process.setThreadPriority(want)
    }

    private var toldAt = 0L

    /** How far a step is that runs [from] one point [to] another, a few times a second. */
    private fun within(from: Float, to: Float, part: Float, msg: String) {
        val now = android.os.SystemClock.elapsedRealtime()
        if (now - toldAt < 300) return
        toldAt = now
        step(from + (to - from) * part, msg)
    }

    /** "Fetching movies… 24,000": how many a list has is only known at its end, so it slows down towards the next step. */
    private fun fetched(from: Float, to: Float, msg: Int): (Int) -> Unit {
        val nf = java.text.NumberFormat.getIntegerInstance()
        return { n -> if (n % 100 == 0) within(from, to, listPart(n), "${Texts.get(msg)} ${nf.format(n)}") }
    }

    /** @return whether anything in the catalog changed. */
    private suspend fun run(src: Source): Boolean {
        urgent = shown || db.catalog().titleCount() == 0
        step(0.02f, Texts.get(R.string.step_connect))
        val account = client.account(src)
        prefs.saveAccount(account)
        if (!account.active) throw AuthException(account.message)
        val content = prefs.content()
        val gen = System.currentTimeMillis()
        prefs.markSyncStarted()
        // What is stored now, by fingerprint: unchanged titles are not written again.
        val stored = db.catalog().hashes().associate { it.key to it.coreHash }
        val seen = HashSet<String>(stored.size + 1024)
        val cleanParted = prefs.catalogFormat() < PARTED_CLEANLY
        // Titles stored under their TMDB number, by kind, name and year: a list that leaves the number out
        // (providers do, now and then) keeps them under the same key instead of making them new titles.
        val known = HashMap<String, String>()
        db.catalog().withTmdbKey().forEach { t ->
            val id = "${t.key[0]}|${t.search}|${t.year ?: 0}"
            known[id] = if (id in known) "" else t.key   // two titles alike: not guessed
        }
        var changed = 0

        step(0.06f, Texts.get(R.string.step_categories))
        val vodCats = client.categories(src, "get_vod_categories")
        val seriesCats = client.categories(src, "get_series_categories")
        val liveCats = client.categories(src, "get_live_categories")
        // How does this provider write its catalog? Decided once, before anything is classified.
        val profile = ProviderProfile.of((vodCats + seriesCats).map { it.name }, liveCats.map { it.name })
        val liveInfo = liveCats.associate { it.id to Categories.live(it.name) }
        val vodInfo = vodCats.associate { it.id to Categories.classify(it.name, content, profile) }
        val seriesInfo = seriesCats.associate { it.id to Categories.classify(it.name, content, profile) }

        // What there is to choose from in Settings, the provider's own languages first.
        val languages = HashMap<Language, Int>()
        step(0.12f, Texts.get(R.string.step_movies))
        val movies = collect(src, "get_vod_streams", KIND_MOVIE, vodInfo, content, profile, known, languages, fetched(0.12f, 0.5f, R.string.step_movies)) { complete(it, KIND_MOVIE, stored.keys) } ?: keepStored(KIND_MOVIE, stored.keys, seen)
        step(0.5f, Texts.get(R.string.step_save_movies))
        changed += store(movies, gen, stored, seen, cleanParted) { within(0.5f, 0.55f, it, Texts.get(R.string.step_save_movies)) }
        changed += storeOthers(KIND_MOVIE, gen, stored, seen)

        step(0.55f, Texts.get(R.string.step_series))
        val series = collect(src, "get_series", KIND_SERIES, seriesInfo, content, profile, known, languages, fetched(0.55f, 0.82f, R.string.step_series)) { complete(it, KIND_SERIES, stored.keys) } ?: keepStored(KIND_SERIES, stored.keys, seen)
        if (languages.isNotEmpty()) prefs.saveLanguageCounts(languages)
        step(0.82f, Texts.get(R.string.step_save_series))
        changed += store(series, gen, stored, seen, cleanParted) { within(0.82f, 0.86f, it, Texts.get(R.string.step_save_series)) }
        changed += storeOthers(KIND_SERIES, gen, stored, seen)

        step(0.86f, Texts.get(R.string.step_channels))
        val live = syncChannels(src, liveCats.map { it.id }, liveInfo, gen, content, profile, fetched(0.86f, 0.97f, R.string.step_channels))

        step(0.97f, Texts.get(R.string.step_finish))
        // Gone from the provider: no longer shown. Only now, with both lists completely in.
        val gone = stored.keys.filter { it !in seen }
        if (gone.isNotEmpty()) carryOver(gone, seen.filter { it !in stored })
        db.withTransaction {
            gone.chunked(500).forEach { db.catalog().deleteTitles(it); db.catalog().deleteEpisodesOf(it) }
            db.catalog().refreshGenres()
            db.channels().gatherProgrammes(if (live.changed) gen else null)
            if (live.changed) db.channels().pruneChannels(gen)
            db.channels().pruneProgrammes(System.currentTimeMillis() - 6 * 3600_000L, System.currentTimeMillis() - 8 * 86_400_000L)
        }
        prefs.markSynced()
        prefs.saveSyncReport(report(profile, vodInfo.values + seriesInfo.values, live, liveInfo.size, movies + series))
        return changed > 0 || gone.isNotEmpty() || live.changed
    }

    /** "1,204 of 1,402 categories used · 92% with a genre · …" for Settings. */
    private fun report(profile: ProviderProfile, vod: Collection<CategoryInfo>, live: LiveResult, groups: Int, titles: Collection<Candidate>): String {
        val used = vod.count { it.lang != null } + live.groups
        val withGenre = if (titles.isEmpty()) 0 else titles.count { it.genres != 0L } * 100 / titles.size
        val services = vod.count { it.lang != null && it.services != 0L }
        val nf = java.text.NumberFormat.getIntegerInstance()
        return buildList {
            add(Texts.get(R.string.report_categories, nf.format(used), nf.format(vod.size + groups)))
            add(Texts.get(if (profile.labelsLanguages) R.string.report_langs else R.string.report_no_langs))
            add(Texts.get(R.string.report_titles, nf.format(titles.size), withGenre))
            add(Texts.get(R.string.report_channels, nf.format(live.channels)))
            if (services == 0) add(Texts.get(R.string.report_no_services))
        }.joinToString(" · ")
    }

    /**
     * The provider's titles of one kind that the viewer wants to see; null when it gave none at all. [languages]
     * counts all of them by language, also those the viewer does not follow: these go in [others] by themselves, once
     * [check] has found nothing wrong with the list.
     */
    private suspend fun collect(
        src: Source, action: String, kind: Int, cats: Map<String, CategoryInfo>, content: ContentPrefs, profile: ProviderProfile, known: Map<String, String>,
        languages: MutableMap<Language, Int>, onItem: (Int) -> Unit, check: suspend (Collection<Candidate>) -> Unit,
    ): Collection<Candidate>? {
        val rest = others.Writer(kind)
        try {
            val found = read(src, action, kind, cats, content, profile, known, languages, onItem, rest)
            if (found != null) { check(found); rest.commit() }
            return found
        } finally {
            rest.drop()
        }
    }

    private fun read(
        src: Source, action: String, kind: Int, cats: Map<String, CategoryInfo>, content: ContentPrefs, profile: ProviderProfile, known: Map<String, String>,
        languages: MutableMap<Language, Int>, onItem: (Int) -> Unit, rest: OtherTitles.Writer,
    ): Collection<Candidate>? {
        val out = LinkedHashMap<String, Candidate>(8192)
        // The films with more than one name under their number, each name by itself: they may be two films.
        val names = HashMap<String, MutableList<Candidate>>()
        val topCounters = HashMap<String, Int>()
        val prefix = if (kind == KIND_MOVIE) "m" else "s"
        // "NL┃ 4K SERIES": what the category says about quality counts when the name itself says nothing.
        val catQuality = HashMap<String, String?>()
        var read = 0
        val given = client.forEach(src, action) { o ->
            onItem(++read)
            val catId = o.str("category_id") ?: return@forEach
            val cat = cats[catId] ?: return@forEach
            val raw = o.str("name") ?: return@forEach
            val tag = Tags.of(raw)
            // "Hercai ˢᵘᵇ" among the Turkish series: watched in Persian. Only where the group carries no label itself.
            val mark = if (cat.open && profile.base != null) Mark.of(raw) else null
            if (o.bool("is_adult")) return@forEach
            (if (mark != null) profile.base else Tags.language(tag) ?: cat.spoken)?.takeIf { it.selectable }?.let { languages[it] = (languages[it] ?: 0) + 1 }
            val use = when {
                mark != null && cat.mark == null -> Categories.use(Tags.language(tag) ?: cat.language, mark, content, profile)
                cat.lang == null -> null
                // The category says nothing about language: the title's own label decides ("NL: Dune", "DE Dune").
                !cat.labelled && Tags.language(tag) != null -> Categories.use(Tags.language(tag), null, content, profile)
                else -> Categories.Use(cat.lang, cat.language, cat.mark)
            }
            val id = (if (kind == KIND_MOVIE) o.long("stream_id") else o.long("series_id")) ?: return@forEach
            val clean = Titles.clean(raw, cat.ranked)
            val released = (o.str("releaseDate") ?: o.str("release_date") ?: o.str("year"))?.take(4)?.toIntOrNull()
            val year = clean.year ?: released
            // A long-running series is listed per season ("Goede Tijden, Slechte Tijden (2026)"): the year it
            // started is the earlier one, and that is what decides whether it counts as new.
            val shownYear = if (kind == KIND_SERIES && year != null && released != null && released in 1900..year) released else year
            val tmdb = Titles.tmdbId(o.str("tmdb")) ?: Titles.tmdbId(o.str("tmdb_id"))
            fun quality() = clean.quality ?: catQuality.getOrPut(catId) { Titles.clean(cat.label).quality }
            if (use == null) {
                if (!cat.adult) rest.add(OtherListing(kind, id, clean.name, shownYear, Tags.language(tag) ?: cat.language ?: cat.spoken, tmdb,
                    o.str("container_extension"), quality(), o.str("stream_icon") ?: o.str("cover")))
                return@forEach
            }
            // "MULTI Landman" names no language of its own, even inside a Dutch category.
            val labelled = use.language != null && tag != Tags.MULTI
            val multi = tag == Tags.MULTI || (tag == null && cat.multi)
            val seriesDub = kind == KIND_SERIES && clean.dubbed
            val name = if (seriesDub) "${clean.name} (NL gesproken)" else clean.name
            val key = (if (tmdb == null) known["$prefix|${Titles.fold(name)}|${shownYear ?: 0}"]?.takeIf { it.isNotEmpty() } else null) ?: buildString {
                append(prefix).append(':')
                if (tmdb != null) append('t').append(tmdb) else append("n:").append(Titles.fold(clean.name)).append(':').append(year ?: 0)
                if (seriesDub) append(":nl")
            }
            var topRank = 0
            if (cat.flags and Flags.TOP != 0) {
                val n = (topCounters[catId] ?: 0) + 1
                topCounters[catId] = n
                topRank = n + 1000 * use.lang
            }
            val cand = Candidate(
                key = key, kind = kind, sourceId = id,
                name = name,
                year = shownYear,
                poster = o.str("stream_icon") ?: o.str("cover"),
                container = o.str("container_extension"),
                addedTs = o.long("added") ?: o.long("last_modified") ?: 0L,
                rating = (o.double("rating") ?: 0.0).takeIf { it in 0.1..9.4 } ?: 0.0,   // 9.5+ on this kind of line is a placeholder, not a score
                lang = use.lang,
                genres = cat.genres or Genre.mask(o.str("genre")),
                services = cat.services, flags = cat.flags and Flags.TOP.inv(), topRank = topRank,
                dubbed = (clean.dubbed && kind == KIND_MOVIE) || use.mark == Mark.DUB,
                quality = quality(),
                plot = o.str("plot")?.take(700), backdrop = o.firstString("backdrop_path"),
                labelled = labelled, mark = use.mark, multi = multi,
                exact = use.language?.takeIf { !content.own(it) } ?: content.home,
            )
            val existing = out[key]
            if (existing == null) { out[key] = cand; return@forEach }
            if (key.startsWith("m:t")) {
                val parts = names[key] ?: if (existing.name == cand.name) null else arrayListOf(existing.copied()).also { names[key] = it }
                if (parts != null) parts.find { it.name == cand.name }?.let { merge(it, cand) } ?: parts.add(cand)
            }
            merge(existing, cand)
        }
        if (kind == KIND_MOVIE) partFilms(out, names)
        if (kind == KIND_MOVIE && profile.base != null) {
            for ((first, second) in yearApart(out.mapValues { (_, c) -> c.copies.mapTo(hashSetOf(c.mark)) { it.mark } })) merge(out.getValue(first), out.remove(second)!!)
        }
        return out.values.takeIf { given > 0 && cats.isNotEmpty() }
    }

    /** Takes the films listed under another film's number out of it ([WrongNumbers]), to a key by their own name. */
    private fun partFilms(out: MutableMap<String, Candidate>, names: Map<String, List<Candidate>>) {
        val wrong = WrongNumbers<Candidate>()
        fun each(block: (Candidate, List<Candidate>) -> Unit) = out.forEach { (key, c) ->
            if (key.startsWith("m:t")) names[key]?.let { parts -> parts.forEach { p -> block(p, parts.filter { it !== p }) } } ?: block(c, emptyList())
        }
        each(wrong::suspect)
        if (!wrong.any) return
        each { c, _ -> wrong.see(c) }
        for ((key, strays) in wrong.found().groupBy { it.key }) {
            val rest = names[key].orEmpty().filter { it !in strays }
            if (rest.isEmpty()) out.remove(key) else out[key] = rest.reduce(::join).also { it.parted = true }
            for (s in strays) {
                // "Avengers Endgame Encore 2026" is the same film as "Avengers: Endgame Encore (2026)".
                if (s.year == null) endYear.find(s.name)?.let { m -> s.name = m.groupValues[1]; s.year = m.groupValues[2].toInt() }
                s.key = "m:n:${Titles.fold(s.name)}:${s.year ?: 0}"
                out[s.key] = out[s.key]?.let { join(it, s) } ?: s
            }
        }
    }

    private val endYear = Regex("^(.+?)\\s+((?:19|20)\\d{2})$")

    /** [merge] for two that may both have copies already. */
    private fun join(a: Candidate, b: Candidate): Candidate {
        merge(a, b)
        a.copies += b.copies.take((3 * MAX_COPIES - a.copies.size).coerceAtLeast(0))
        return a
    }


    /** Same title seen again (other category, other language, other quality): keep the best, merge signals. */
    private fun merge(a: Candidate, b: Candidate) {
        // Every other listing stays: a film's as versions to choose, a series' as files to fall back on when an
        // episode of the preferred one arrives too slowly. Which is which is settled in [store].
        fun alt(c: Candidate) { if (a.copies.size < 3 * MAX_COPIES) a.copies += c.listing() }   // a snapshot: [a] itself is overwritten below
        if (b.score < a.score) {
            alt(a)
            a.sourceId = b.sourceId; a.container = b.container; a.name = b.name
            a.lang = b.lang; a.dubbed = b.dubbed; a.quality = b.quality; a.labelled = b.labelled; a.exact = b.exact; a.mark = b.mark; a.multi = b.multi
            a.poster = b.poster ?: a.poster
        } else {
            alt(b)
            if (a.poster == null) a.poster = b.poster
        }
        a.genres = a.genres or b.genres
        a.services = a.services or b.services
        a.flags = a.flags or b.flags
        a.addedTs = maxOf(a.addedTs, b.addedTs)
        a.rating = maxOf(a.rating, b.rating)
        if (b.topRank != 0 && (a.topRank == 0 || b.topRank < a.topRank)) a.topRank = b.topRank
        if (a.plot == null) a.plot = b.plot
        if (a.backdrop == null) a.backdrop = b.backdrop
    }

    /**
     * Writes the titles that are new or changed since [stored] and adds every key to [seen].
     * [cleanParted]: films another one was taken out of are written again without what was gathered for them.
     * [onPart]: how much of it is done, 0 to 1. @return how many were written.
     */
    private suspend fun store(items: Collection<Candidate>, gen: Long, stored: Map<String, Long>, seen: MutableSet<String>, cleanParted: Boolean, onPart: (Float) -> Unit): Int {
        val parted = items.filter { it.parted }.mapTo(HashSet()) { it.key }
        val real = if (items.any { it.kind != KIND_MOVIE }) realNames(db.trends().startingWith("real:")) else emptyMap()
        var written = 0
        var done = 0
        items.asSequence().map { c ->
            done++
            TitleCore(
                key = c.key, kind = c.kind, sourceId = c.sourceId, name = c.name, search = Titles.fold(c.name),
                year = c.year, poster = c.poster, container = c.container, addedTs = c.addedTs, rating = c.rating,
                lang = c.lang, pGenres = c.genres, services = c.services,
                flags = c.flags or (if (c.topRank > 0) Flags.TOP else 0), topRank = c.topRank,
                alts = (if (c.kind == KIND_MOVIE) filmAlts(c.listing(), c.copies, MAX_COPIES, c.genres and FOR_CHILDREN != 0L)
                    else seriesAlts(c.listing(), c.copies, MAX_COPIES))
                    .takeIf { it.isNotEmpty() }?.joinToString("\n"),
                pPlot = c.plot, pBackdrop = c.backdrop, gen = gen,
            ).let { it.copy(coreHash = it.fingerprint()) }.let { core ->
                // Listed under another series' name, and its episodes told which one it is. The fingerprint stays the provider's own.
                val name = real[core.key]?.takeIf { it.sourceId == core.sourceId }?.real ?: return@let core
                core.copy(name = name.name, search = Titles.fold(name.name), year = name.year, pPlot = null, pGenres = core.pGenres and FOR_CHILDREN)
            }
        }.filter { core -> seen += core.key; stored[core.key] != core.coreHash || (cleanParted && core.key in parted) }.chunked(400).forEach { chunk ->
            written += chunk.size
            db.withTransaction {
                // A title that now points at another entry of the provider (another language version, a
                // re-upload): its stored episode list belongs to the old entry and must not be used again.
                // A first catalog has nothing older to compare with.
                val moved = if (stored.isEmpty()) emptyList() else db.catalog().movedTitles(chunk.map { it.key }, chunk.map { "${it.key}|${it.sourceId}" })
                // One that goes by the name of another title now: nothing gathered under the old name is about it.
                val had = if (stored.isEmpty()) emptyMap() else db.catalog().namesOf(chunk.map { it.key }).associate { it.key to it.name }
                val other = chunk.filter { c -> had[c.key]?.let { (cleanParted && c.key in parted) || !Titles.sameTitle(c.name, listOf(it)) } == true }.mapTo(HashSet()) { it.key }
                db.catalog().upsertTitles(if (stored.isEmpty()) chunk else keepProviderArt(chunk, other))
                if (moved.isNotEmpty()) { db.catalog().deleteEpisodesOf(moved); db.catalog().expireDetail(moved) }
                if (other.isNotEmpty()) db.catalog().forgetDetail(other.toList())
                // It went by the other film's name until now, and TMDB's answer was refused for that.
                (other + moved).filter { it in parted }.takeIf { it.isNotEmpty() }?.let { db.catalog().askTmdbAgain(it) }
            }
            onPart(done.toFloat() / items.size)
        }
        return written
    }

    /**
     * The titles once found in a language the viewer does not follow ([OTHER_LANGUAGE]): as the provider has them
     * now. What it no longer has goes, like any other title. Not those that came in with the rest: they are [seen].
     */
    private suspend fun storeOthers(kind: Int, gen: Long, stored: Map<String, Long>, seen: MutableSet<String>): Int {
        val prefix = if (kind == KIND_MOVIE) "m:" else "s:"
        val had = db.catalog().withOtherLanguage().filter { it.key.startsWith(prefix) && it.key !in seen }
        val now = others.of(kind, had.mapTo(HashSet()) { it.key }, had.mapTo(HashSet()) { "${it.search}|${it.year ?: 0}" }).map { it.core(gen) }
        seen += now.map { it.key }
        val changed = now.filter { stored[it.key] != it.coreHash }
        if (changed.isEmpty()) return 0
        val moved = db.catalog().movedTitles(changed.map { it.key }, changed.map { "${it.key}|${it.sourceId}" })
        db.catalog().upsertTitles(keepProviderArt(changed, emptySet()))
        if (moved.isNotEmpty()) { db.catalog().deleteEpisodesOf(moved); db.catalog().expireDetail(moved) }
        return changed.size
    }

    /**
     * A list that leaves out a title's poster, picture or description does not blank what an earlier list
     * gave. Its fingerprint stays the provider's own, so an unchanged title is still not written again.
     * Not for [other]: what those had is another title's.
     */
    private suspend fun keepProviderArt(chunk: List<TitleCore>, other: Set<String>): List<TitleCore> {
        val lacking = chunk.filter { it.key !in other }.filter { it.poster.isNullOrBlank() || it.pBackdrop == null || it.pPlot == null }.map { it.key }
        if (lacking.isEmpty()) return chunk
        val had = db.catalog().providerArt(lacking).associateBy { it.key }
        return chunk.map { c ->
            val h = had[c.key] ?: return@map c
            c.copy(poster = c.poster?.takeIf { it.isNotBlank() } ?: h.poster, pBackdrop = c.pBackdrop ?: h.pBackdrop, pPlot = c.pPlot ?: h.pPlot)
        }
    }

    /**
     * Titles about to be removed that came back under another key (same kind, name and year): typically a
     * new film the provider first listed without its TMDB number. Their pictures and descriptions move to the
     * new entry, so it does not show as a blank tile until TMDB is asked again.
     */
    private suspend fun carryOver(gone: List<String>, added: List<String>) {
        if (added.isEmpty()) return
        fun id(t: TitleEntity) = "${t.kind}|${t.search}|${t.year ?: 0}"
        val fresh = HashMap<String, String>()
        added.chunked(500).forEach { part -> db.catalog().titles(part).forEach { fresh[id(it)] = it.key } }
        val old = ArrayList<Pair<String, TitleEntity>>()
        gone.chunked(500).forEach { part -> db.catalog().titles(part).forEach { t -> fresh[id(t)]?.let { old += it to t } } }
        if (old.isEmpty()) return
        db.withTransaction {
            old.forEach { (key, t) ->
                db.catalog().carryOver(key, t.poster, t.pBackdrop, t.pPlot, t.tPoster?.takeIf { it.isNotEmpty() }, t.tBackdrop, t.tGenres,
                    t.dPlot, t.dBackdrop, t.lPlot, t.lPlotLocale)
            }
        }
    }

    /** What the channel update came to: the channels kept, from how many of the provider's groups, and whether anything changed. */
    private class LiveResult(val channels: Int, val groups: Int, val changed: Boolean)

    private suspend fun syncChannels(src: Source, order: List<String>, cats: Map<String, ChannelGroup>, gen: Long, content: ContentPrefs, profile: ProviderProfile, onItem: (Int) -> Unit): LiveResult {
        // By country, as the viewer ordered them, and by the provider's group.
        val byGroup = HashMap<Pair<Country, String>, MutableList<JsonObj>>()
        val counts = HashMap<Country, Int>()
        var read = 0
        val given = client.forEach(src, "get_live_streams") { o ->
            onItem(++read)
            val catId = o.str("category_id") ?: return@forEach
            val group = cats[catId] ?: return@forEach
            val raw = o.str("name").orEmpty()
            if (group.adult || group.radio || Titles.isDivider(raw)) return@forEach
            val country = Categories.countryOf(group, raw, content, profile)
            counts[country] = (counts[country] ?: 0) + 1
            val wanted = content.tv(country) ?: return@forEach
            if (wanted.sportOnly && ChannelKinds.of(nl.boschtv.tv.core.Cameras.channelName(raw), listOf(group.label), emptyList()) !in SPORT_KINDS) return@forEach
            byGroup.getOrPut(country to catId) { ArrayList() } += o
        }
        // No channels at all, or no groups: as with the titles (keepStored), the stored ones stay.
        if (given == 0 || cats.isEmpty()) db.channels().all().size.let { if (it > 0) return LiveResult(it, db.channels().groups().size, false) }
        // What there is to choose from in Settings, the provider's own countries first.
        if (given > 0) prefs.saveCountryCounts(counts)
        val channels = ArrayList<ChannelEntity>()
        val groups = LinkedHashMap<String, ChannelGroupEntity>()
        var sort = 0
        for ((country) in content.tv) for (gid in order) {
            val list = byGroup[country to gid] ?: continue
            groups.getOrPut(gid) { ChannelGroupEntity(gid, cats.getValue(gid).label, groups.size) }
            list.forEachIndexed { i, o ->
                val id = o.long("stream_id") ?: return@forEachIndexed
                val name = nl.boschtv.tv.core.Cameras.channelName(o.str("name").orEmpty())
                channels += ChannelEntity(
                    id = id, name = name, search = Titles.fold(name), logo = o.str("stream_icon"), groupId = gid,
                    epgId = o.str("epg_channel_id"), num = i + 1, sort = sort++, archive = o.bool("tv_archive"), gen = gen,
                    family = nl.boschtv.tv.core.ChannelCopies.family(content.prefix(country), name),
                    archiveDays = if (o.bool("tv_archive")) (o.long("tv_archive_duration")?.toInt() ?: 0).coerceIn(0, 30) else 0,
                )
            }
        }
        // "ESPN" and "ESPN 1" with one guide: one channel.
        val one = nl.boschtv.tv.core.ChannelCopies.numberOne(channels.map { it.family to it.epgId })
        if (one.isNotEmpty()) channels.replaceAll { it.copy(family = one[it.family] ?: it.family) }
        // The same channels in the same groups and order as stored: nothing is written.
        val same = db.channels().groups() == groups.values.toList() &&
            db.channels().all().map { it.copy(gen = 0) } == channels.map { it.copy(gen = 0) }
        if (same) return LiveResult(channels.size, groups.size, false)
        db.withTransaction {
            db.channels().clearGroups()
            db.channels().insertGroups(groups.values.toList())
            channels.chunked(500).forEach { db.channels().insertChannels(it) }
        }
        return LiveResult(channels.size, groups.size, true)
    }
}

/**
 * Keeps the catalog fresh in the background, also when the app is closed. Same rule as on app start
 * ([catalogUpdate]): it does not start while something plays or in the first minute after the app opens
 * (it tries again a quarter of an hour later), and a catalog that is days old is updated anyway.
 */
class SyncWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val c = (applicationContext as App).container
        val src = c.prefs.source()
        if (!src.isConfigured) return Result.success()
        // The TV just woke up and the app opened, or something plays: not now. A job postponed during
        // standby runs the moment the TV is switched on, which is exactly when the app is opened.
        val plan = c.catalogUpdate(startGrace = true)
        if (plan == CatalogUpdate.LATER) return Result.retry()
        val busy = Watching.active || Watching.justOpened()
        var ok = true
        if (plan != CatalogUpdate.NOT_DUE) {
            // Once started it is finished, also when something starts playing meanwhile: see refreshIfStale.
            ok = c.sync.sync(src).isSuccess
            if (ok) runCatching { c.library.refreshNextUp() }
        }
        // The rest downloads too: only while nothing plays and the app did not just open; otherwise the
        // next run or app start does it.
        if (ok && !busy && !Watching.active) {
            runCatching { c.trends.refresh() }
            runCatching { c.refreshGuide() }
            runCatching { c.refreshFreeGuide() }
            runCatching { c.enricher.run(maxItems = 150) }
            runCatching { c.trends.lookUp(3000) }
            runCatching { c.watchNext.publish() }
        }
        return if (ok || c.sync.state.value.let { it is SyncState.Failed && runAttemptCount > 2 }) Result.success() else Result.retry()
    }

    companion object {
        fun schedule(context: Context) {
            val request = PeriodicWorkRequestBuilder<SyncWorker>(8, TimeUnit.HOURS)
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                // Postponed while something plays: try again a quarter of an hour later, not hours.
                .setBackoffCriteria(androidx.work.BackoffPolicy.LINEAR, 15, TimeUnit.MINUTES)
                .build()
            WorkManager.getInstance(context)
                // UPDATE: an existing schedule keeps its timing and takes on the settings above.
                .enqueueUniquePeriodicWork("catalog-sync", ExistingPeriodicWorkPolicy.UPDATE, request)
        }
    }
}
