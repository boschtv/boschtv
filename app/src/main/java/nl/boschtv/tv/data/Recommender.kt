package nl.boschtv.tv.data

import nl.boschtv.tv.ui.title
import nl.boschtv.tv.R
import nl.boschtv.tv.ui.Texts
import androidx.compose.runtime.Immutable
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import nl.boschtv.tv.core.Flags
import nl.boschtv.tv.core.Genre
import nl.boschtv.tv.core.Mix
import nl.boschtv.tv.core.Service
import nl.boschtv.tv.data.db.KIND_MOVIE
import nl.boschtv.tv.data.db.KIND_SERIES
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.MonthDay
import kotlin.math.exp

enum class RowStyle { POSTER, WIDE, SERVICES, TOP }

/** How the id of a film series row starts ("col-1241"). */
const val FILM_SERIES = "col-"

/** The row with a tile for every film series, and how many tiles it has at most. */
const val SERIES_ROW = "filmseries"
private const val SERIES_TILES = 60
private const val CALENDAR_TILES = 20

/** The row with the next episode of each of your series; its last tile opens the whole calendar. */
const val CALENDAR_ROW = "calendar"

/** About this many tiles of a row are on screen before you scroll it. */
const val ROW_IN_VIEW = 7

/** After the first few, a page that is still being made gets its rows this many at a time. */
private const val EARLY_ROWS = 4

/**
 * A film in Action, Adventure and Sci-Fi wins all three rows on the same score, so it led three rows in a
 * row. It stays in every row it belongs to, but a title already in view in an earlier row moves back past
 * the first [ROW_IN_VIEW] tiles of the later ones. Continue watching, My List, the Top 10s and film series
 * keep their own order: there the place means something.
 */
fun spreadOut(rows: List<HomeRow>, inView: Int = ROW_IN_VIEW): List<HomeRow> {
    val shown = HashSet<String>()
    return rows.map { r ->
        val fixed = r.style != RowStyle.POSTER || r.id == "mylist" || r.id == SERIES_ROW || r.id.startsWith(FILM_SERIES)
        val out = if (fixed) r else {
            val (seen, fresh) = r.cards.partition { it.key in shown }
            if (seen.isEmpty()) r else r.copy(cards = fresh.take(inView) + seen + fresh.drop(inView))
        }
        out.cards.take(inView).forEach { shown += it.key }
        out
    }
}

@Immutable
data class HomeRow(
    val id: String,
    val title: String,
    val cards: List<Card>,
    val style: RowStyle = RowStyle.POSTER,
    val services: List<Service> = emptyList(),
    /** Opens the full grid for this row ("See all"). */
    val more: TitleQuery? = null,
    /** A few words on the tile at the end ("3 this week"). */
    val note: String? = null,
    /** The tile the row starts at, with the ones before it to its left: where you are in a film series. */
    val start: Int = 0,
)

/** The rows without the titles just taken out of "Continue watching"; the very same list when none of them is in it. */
fun withoutTaken(rows: List<HomeRow>, taken: Set<String>): List<HomeRow> {
    if (rows.none { r -> r.id == "continue" && r.cards.any { it.key in taken } }) return rows
    return rows.map { r -> if (r.id == "continue") r.copy(cards = r.cards.filter { it.key !in taken }) else r }
        .filter { it.id != "continue" || it.cards.isNotEmpty() }
}

private data class Season(val id: String, @androidx.annotation.StringRes val title: Int, val from: MonthDay, val to: MonthDay, val query: TitleQuery, val kidsOnly: Boolean = false,
    /** The latest releases first: the provider's date says when it was added, which for a Christmas film of 1994 may be last week. */ val recent: Boolean = false)

/**
 * Decides what the home screen shows and in which order. Signals: what was watched, liked and saved;
 * the time of year; day and hour; what is new, in cinemas and in the provider's top list.
 */
class Recommender(private val catalog: Catalog, private val library: Library, private val trends: Trends, private val calendar: EpisodeCalendar, private val scope: kotlinx.coroutines.CoroutineScope,
                  /** The film series the app knows by itself, best known first. */ private val knownSeries: () -> List<KnownSeries>) {

    /** Everything a title is scored against: the profile's taste, what its favourites point to, and the moment. */
    private class Ctx(val taste: Taste, val near: Map<String, Float>, val part: Int, val now: LocalDateTime)

    /**
     * What the titles this profile liked point to ([neighbours]), from TMDB's lists as far as they are stored;
     * the lists still missing are fetched afterwards, for the next time the rows are built.
     */
    private suspend fun near(taste: Taste): Map<String, Float> {
        val lists = ArrayList<Pair<Float, List<String>>>()
        val missing = ArrayList<String>()
        for (s in taste.seeds.take(14)) {
            val keys = trends.knownRecommendations(s.card.key)
            if (keys.isEmpty()) missing += s.card.key else lists += s.weight to keys.take(40)
        }
        for ((key, w) in taste.dropped.sortedBy { it.second }.take(10)) lists += w * 0.7f to trends.knownRecommendations(key).take(25)
        if (missing.isNotEmpty()) scope.launch {
            for (key in missing.take(6)) { Watching.awaitIdle(); runCatching { trends.recommendations(key) } }
        }
        return neighbours(lists)
    }


    /** What people watch now, for the search page before anything was asked: this week's list, or what the provider calls popular. */
    suspend fun popular(services: Long, kids: Boolean, limit: Int = 20): List<Card> {
        val keys = trends.keys("trend").take(400)
        val cards = catalog.listed(keys)
        val hot = keys.mapNotNull { cards[it] }.filter { (services == 0L || it.services and services != 0L) && (it.genres and Genre.KIDS.bit != 0L) == kids }
        if (hot.size >= 5) return hot.take(limit)
        return catalog.cards(TitleQuery(services = services, genresAll = if (kids) Genre.KIDS.bit else 0L, sort = Sort.TOP, dutchFirst = false, limit = limit))
    }

    /** A picture for each of these genres and mixes, from what is popular and else from the best of that genre. */
    suspend fun genreArt(bits: List<Long>, services: Long, kids: Boolean): Map<Long, String> {
        val art = genreArt(bits, popular(services, kids, limit = 400))
        val used = art.values.toHashSet()
        return art + bits.filter { it !in art }.mapNotNull { b ->
            val best = catalog.find(Wanted(genres = b, services = services, kids = kids, sort = Sort.RATING), 40)
            best.firstOrNull { !it.backdrop.isNullOrBlank() && used.add(it.backdrop) }?.let { b to it.backdrop!! }
        }
    }

    /**
     * The film series this profile is in the middle of: a film of it was watched in the last month and another
     * part is still to see. Without that month one film seen long ago kept its row for ever. One row per series, all its films this line has in order of release, most recently watched
     * series first. A film TMDB was not asked about yet is asked afterwards, for the next time the rows are built.
     */
    private suspend fun filmSeries(taste: Taste): List<HomeRow> {
        val films = taste.lately.filter { it.startsWith("m:t") }.take(60)
        val known = trends.knownCollections(films)
        val missing = films.filter { it !in known }
        if (missing.isNotEmpty()) scope.launch {
            for (key in missing.take(8)) { Watching.awaitIdle(); runCatching { trends.collection(key) } }
        }
        val series = films.mapNotNull { known[it] }.filter { it.name.isNotBlank() }.map { whole(it) }.distinctBy { it.id }
        val cards = catalog.listed(series.flatMap { it.keys }.distinct())
        return series.mapNotNull { s ->
            val parts = s.keys.mapNotNull { cards[it] }.filter { it.key !in taste.disliked }
            if (parts.size >= 2 && parts.any { it.key !in taste.watched }) HomeRow(FILM_SERIES + s.id, s.name, parts) else null
        }.take(3).map { r -> r.copy(start = SeriesList.at(r.cards.map { it.key }, r.cards.flatMap { library.progressOf(it.key) })) }
    }

    /** This week's trending titles and their position, refreshed whenever the home rows are built. */
    @Volatile private var hot: Map<String, Int> = emptyMap()


    private val seasons = listOf(
        Season("sint", R.string.row_sinterklaas, MonthDay.of(11, 8), MonthDay.of(12, 5), TitleQuery(flags = Flags.SINTERKLAAS), kidsOnly = true),
        Season("kerst", R.string.row_christmas, MonthDay.of(11, 15), MonthDay.of(12, 31), TitleQuery(flags = Flags.CHRISTMAS, sort = Sort.YEAR), recent = true),
        Season("oudnieuw", R.string.row_new_year_eve, MonthDay.of(12, 27), MonthDay.of(12, 31), TitleQuery(genresAll = Genre.COMEDY.bit, sort = Sort.RATING, minRating = 6.5)),
        Season("nieuwjaar", R.string.row_new_year, MonthDay.of(1, 1), MonthDay.of(1, 7), TitleQuery(genresAny = Genre.COMEDY.bit or Genre.FAMILY.bit, sort = Sort.RATING, minRating = 7.0)),
        Season("valentijn", R.string.row_valentine, MonthDay.of(2, 7), MonthDay.of(2, 15), TitleQuery(genresAll = Genre.ROMANCE.bit, sort = Sort.RATING, minRating = 6.0)),
        Season("mei", R.string.row_remembrance, MonthDay.of(4, 27), MonthDay.of(5, 5), TitleQuery(genresAny = Genre.WAR.bit or Genre.HISTORY.bit, sort = Sort.RATING, minRating = 6.5)),
        Season("zomer", R.string.row_summer, MonthDay.of(7, 1), MonthDay.of(8, 31), TitleQuery(kind = KIND_MOVIE, genresAny = Genre.ADVENTURE.bit or Genre.COMEDY.bit, sort = Sort.RATING, minRating = 6.8)),
        Season("halloween", R.string.row_halloween, MonthDay.of(10, 15), MonthDay.of(11, 1), TitleQuery(genresAll = Genre.HORROR.bit, sort = Sort.RATING, minRating = 5.5)),
    )

    private val genrePrior = mapOf(
        Genre.ACTION to .55f, Genre.COMEDY to .55f, Genre.THRILLER to .5f, Genre.DRAMA to .45f, Genre.CRIME to .45f,
        Genre.FAMILY to .4f, Genre.SCIFI to .4f, Genre.DOCUMENTARY to .35f, Genre.ADVENTURE to .35f, Genre.ROMANCE to .3f,
        Genre.FANTASY to .3f, Genre.KIDS to .3f, Genre.HORROR to .25f, Genre.REALITY to .25f, Genre.ANIMATION to .2f,
        Genre.MYSTERY to .2f, Genre.HISTORY to .15f, Genre.WAR to .15f, Genre.MUSIC to .1f, Genre.ANIME to .1f,
        Genre.WESTERN to .05f, Genre.SPORT to .05f,
    )

    /**
     * @param kind null = films and series mixed. @param service 0 = everything, else that streaming service only.
     * @param early gets the rows from the top as they become ready, for a page with nothing on it yet: with a large
     * catalogue all of them take a TV seconds. Each time the same rows as before with more below them.
     */
    suspend fun home(kind: Int?, service: Long, kids: Boolean = false, now: LocalDateTime = LocalDateTime.now(), early: (suspend (List<HomeRow>) -> Unit)? = null): List<HomeRow> =
        withContext(Dispatchers.Default) {
            val taste = library.taste()
            val x = Ctx(taste, near(taste), daypart(now), now)
            // Kids mode: everything is restricted to titles from children's categories; elsewhere those are left out.
            val must = if (kids) Genre.KIDS.bit else 0L
            val base = TitleQuery(kind = kind, services = service, genresAll = must)
            val hub = service != 0L || kids
            val svcName = Service.of(service).firstOrNull()?.label
            val rows = ArrayList<HomeRow>()
            var given = 0
            // The first row at once, what fills the screen under it, then a few at a time: every time costs a redraw.
            suspend fun show() {
                if (early == null || rows.size - given < (if (given < 3) 1 else EARLY_ROWS)) return
                given = rows.size
                early(spreadOut(rows.distinctBy { it.id }))
            }
            // Category rows (new, in cinemas, popular, genres) show everything they hold, also what you
            // already saw; only the recommendation rows ("For you", "Because you watched", "More like
            // this") leave that out.
            suspend fun add(id: String, title: String, q: TitleQuery, style: RowStyle = RowStyle.POSTER, min: Int = 5, personal: Boolean = false, recent: Boolean = false) {
                // Personal rows take a wider pool and order it by what this household tends to watch.
                var pool = catalog.cards(if (personal) q.copy(limit = q.limit * 3) else q)
                // The newest releases, and the best of all years: the classics belong there too.
                if (recent) pool = (pool + catalog.cards(q.copy(sort = Sort.RATING, dutchFirst = false))).distinctBy { it.key }
                val cards = (if (recent) pool.sortedByDescending { score(it, x) + released(it, now) * 1.4f } else if (personal) rank(pool, x) else pool)
                    .filter { it.key !in taste.disliked }.take(q.limit)
                if (cards.size >= min) rows += HomeRow(id, title, cards, style, more = q.copy(limit = 60))
                show()
            }

            // Inside a streaming service: only what you were watching from that service.
            if (!kids) {
                val cont = library.continueWatching().filter { (kind == null || it.kind == kind) && (service == 0L || it.services and service != 0L) }
                if (cont.isNotEmpty()) rows += HomeRow("continue", Texts.get(R.string.row_continue), cont, RowStyle.WIDE)
                if (!hub && kind != KIND_MOVIE) episodes()?.let { rows += it }
            }

            show()
            // ---- what is hot right now (TMDB), matched against what this line actually has
            val trending = trends.keys("trend")
            hot = trending.withIndex().associate { (i, k) -> k to i }
            suspend fun ranked(keys: List<String>, limit: Int, only: Int? = kind, filter: (Card) -> Boolean = { true }): List<Card> {
                val cards = catalog.listed(keys.take(400))
                return keys.asSequence().mapNotNull { cards[it] }
                    .filter { (only == null || it.kind == only) && it.key !in taste.disliked && filter(it) }
                    .filter { if (kids) it.genres and Genre.KIDS.bit != 0L else it.genres and Genre.KIDS.bit == 0L }
                    .take(limit).toList()
            }
            val inTop10 = HashSet<String>()
            if (trending.isNotEmpty()) {
                // Films and series each get their own top 10 (one list on the Films / Series tabs).
                for ((k, word) in listOf(KIND_MOVIE to "films", KIND_SERIES to "series")) {
                    if (kind != null && kind != k) continue
                    val top = ranked(trending, 10, only = k) { service == 0L || it.services and service != 0L }
                    top.mapTo(inTop10) { it.key }
                    if (top.size >= 5) rows += HomeRow("top10-$word", if (svcName != null) Texts.get(if (k == KIND_MOVIE) R.string.row_top_movies_on else R.string.row_top_series_on, top.size, svcName) else Texts.get(if (k == KIND_MOVIE) R.string.row_top_movies else R.string.row_top_series, top.size), top, RowStyle.TOP)
                }
            }

            show()
            recommended(x, base)?.let { rows += it }
            show()

            // "Because you watched …": the title liked most lately always, two more that change from day to
            // day among the other favourites, so these rows are not the same three for weeks.
            // On the kids page only from children's titles, and only to children's titles.
            val favourites = taste.seeds.filter { !kids || it.card.genres and Genre.KIDS.bit != 0L }.take(6)
            val chosen = if (favourites.size <= 3) favourites
                else listOf(favourites[0]) + (1..2).map { favourites[1 + (now.dayOfYear + it) % (favourites.size - 1)] }
            val because = chosen.mapIndexedNotNull { i, seed ->
                val cards = similar(seed.card, kind, service).filter { it.key !in taste.watched && it.key !in taste.disliked && (!kids || it.genres and Genre.KIDS.bit != 0L) }
                if (cards.size < 6) null
                else HomeRow("because$i", Texts.get(if (seed.liked) R.string.row_because_liked else R.string.row_because, seed.card.title), cards.take(30))
            }
            // The first one right under the recommendations; the others further down, between the general rows.
            because.firstOrNull()?.let { rows += it }
            show()

            // The film series, all in one row. Not inside a streaming service or the kids tab: a series is rarely
            // whole there. One you are in the middle of also has a row with its films, further down.
            if (!hub && kind != KIND_SERIES) seriesTiles(x)?.let { rows += it }

            if (!hub) {
                val mine = library.myList().filter { kind == null || it.kind == kind }
                if (mine.isNotEmpty()) rows += HomeRow("mylist", Texts.get(R.string.row_my_list), mine)
            }

            // Inside a service page: what is new and popular on that service in the Netherlands, per TMDB.
            if (service != 0L) Service.of(service).firstOrNull()?.let { s ->
                val list = ranked(trends.keys("svc:${s.name}"), 40)
                if (list.size >= 6) rows += HomeRow("svcpop", Texts.get(R.string.row_new_popular_on, s.label), list)
            }

            val newLabel = if (svcName != null) Texts.get(R.string.row_new_on, svcName) else Texts.get(R.string.row_new_added)
            // Films: "new" is simply when it was added, so an older film that just arrived still counts.
            // Series: the provider's date also moves with every extra episode, so there a recent release
            // year is required; otherwise long-running shows would look new forever.
            val recent = now.year - 1
            if (kind != KIND_SERIES) add("new-movies", if (kind == null) (if (svcName != null) Texts.get(R.string.row_new_movies_on, svcName) else Texts.get(R.string.row_new_movies)) else newLabel, base.copy(kind = KIND_MOVIE, limit = 40))
            if (kind != KIND_MOVIE) add("new-series", Texts.get(R.string.row_new_series), base.copy(kind = KIND_SERIES, minYear = recent, limit = 40))

            for (s in seasons) if (inSeason(now.toLocalDate(), s) && (kids || !s.kidsOnly)) {
                add(s.id, Texts.get(s.title), s.query.copy(kind = kind ?: s.query.kind, services = service, genresAll = s.query.genresAll or must, limit = 40), personal = true, recent = s.recent)
            }

            if (!hub && kind == null) {
                val services = catalog.services()
                if (services.size >= 2) rows += HomeRow("services", Texts.get(R.string.row_services), emptyList(), RowStyle.SERVICES, services)
            }

            // A general row: not repeated inside a streaming service's own page or the kids tab.
            if (kind != KIND_SERIES && !hub) add("cinema", Texts.get(R.string.row_cinema), base.copy(kind = KIND_MOVIE, flags = Flags.CINEMA, minYear = now.year - 1, sort = Sort.YEAR, limit = 40), min = 4)
            // What people watch this week (TMDB), after what the top 10 rows already show. Without TMDB, the
            // provider's own "Top" / "Trending" categories. Not numbered: neither is a ranking to count down.
            val popularTitle = if (svcName != null) Texts.get(R.string.row_popular_on, svcName) else Texts.get(R.string.row_popular)
            val popular = ranked(trending, 30) { it.key !in inTop10 && (service == 0L || it.services and service != 0L) }
            if (popular.size >= 6) rows += HomeRow("top", popularTitle, popular)
            else add("top", popularTitle, base.copy(sort = Sort.TOP, dutchFirst = false, limit = 30), min = 6)
            add("year", Texts.get(R.string.row_best_of, now.year), base.copy(year = now.year, sort = Sort.RATING, minRating = 6.5, limit = 40))

            if (!hub && kind != KIND_SERIES) rows += filmSeries(taste)
            rows += because.drop(1)

            if (!hub) {
                val services = catalog.services().sortedByDescending { taste.service[it.ordinal] * 2f - it.ordinal * 0.05f }.take(5)
                for (s in services) {
                    val list = ranked(trends.keys("svc:${s.name}"), 30)
                    if (list.size >= 8) rows += HomeRow("svc-${s.name}", Texts.get(R.string.row_new_popular_on, s.label), list)
                    else add("svc-${s.name}", Texts.get(R.string.row_new_on, s.label), base.copy(services = s.bit, minYear = now.year - 1, limit = 30), min = 6, personal = true)
                }
            }

            // Genre rows: taste first, nudged by the hour and day of the week.
            val weekendDay = now.dayOfWeek in setOf(DayOfWeek.SATURDAY, DayOfWeek.SUNDAY) && now.hour in 7..17
            val late = now.hour >= 21 || now.hour < 3
            fun appeal(g: Genre): Float {
                // What this profile watches at this time of the week when that is known; general habits otherwise.
                var s = (genrePrior[g] ?: 0f) + taste.genreScore(g.bit, x.part) * 1.2f
                if (taste.parts[x.part] != null) return s
                if (late && g in setOf(Genre.THRILLER, Genre.HORROR, Genre.CRIME)) s += .2f
                if (weekendDay && g in setOf(Genre.FAMILY, Genre.KIDS, Genre.ANIMATION)) s += .3f
                return s
            }
            val ranked = Genre.entries.filter { it != Genre.SPORT && it != Genre.KIDS }.sortedByDescending(::appeal)
            // Mixes (romantic comedies, crime thrillers): the few that fit this household best, one
            // after every few genre rows, so they read as part of the genres rather than a block apart.
            val mixes = Mix.entries.sortedByDescending { (appeal(it.a) + appeal(it.b)) / 2f }.take(4)
            var nextMix = 0
            for ((i, g) in ranked.withIndex()) {
                add("genre-${g.name}", g.title(), base.copy(genresAll = must or g.bit, limit = 40), personal = true)
                if (i % 3 == 1 && nextMix < mixes.size) {
                    val m = mixes[nextMix++]
                    add("mix-${m.name}", m.title(), base.copy(genresAll = must or m.bits, limit = 40), personal = true)
                }
            }
            // Seen to the end a good while ago and liked: the films and series people come back to.
            if (!kids && taste.again.isNotEmpty()) {
                val found = catalog.byKeys(taste.again)
                val cards = taste.again.mapNotNull { found[it] }.filter { (kind == null || it.kind == kind) && (service == 0L || it.services and service != 0L) }.take(30)
                if (cards.size >= 4) rows += HomeRow("again", Texts.get(R.string.row_watch_again), cards)
            }
            add("acclaimed", Texts.get(R.string.row_acclaimed), base.copy(sort = Sort.RATING, minRating = 7.8, limit = 40))
            if (!kids) add("genre-SPORT", Genre.SPORT.title(), base.copy(genresAll = Genre.SPORT.bit, limit = 30))
            spreadOut(rows.distinctBy { it.id })
        }

    /**
     * One score for every personal row. What says something about this profile: its genres (leaning to what
     * it watches at this time of the week), what its favourites point to, its streaming services, films or
     * series, and the years it watches. What says something about the title: how good it is, how new, and
     * whether people are watching it right now. A small daily shuffle keeps equal titles from standing in
     * the same order for ever.
     */
    private fun score(c: Card, x: Ctx): Float {
        val t = x.taste
        val jitter = ((c.key.hashCode() * 31 + x.now.dayOfYear) and 0xFF) / 255f * 0.2f
        val kind = if (c.kind == KIND_MOVIE) t.kind else -t.kind
        return t.genreScore(c.genres, x.part) * 1.3f + (x.near[c.key] ?: 0f) * 1.8f +
            t.serviceScore(c.services) * 0.35f + kind * 0.3f + t.eraScore(c.year) * 0.25f +
            quality(c.rating) * 0.8f + fresh(c, x.now) * 0.6f +
            // Trending this week, more the higher it stands.
            (hot[c.key]?.let { 0.8f - it / 250f } ?: 0f) +
            // In the provider's current top list or in cinemas now: popular at this moment, not all-time.
            (if (c.flags and Flags.TOP != 0) 0.4f else 0f) + (if (c.flags and Flags.CINEMA != 0) 0.25f else 0f) +
            (if (c.lang == 0) 0.3f else 0f) + jitter
    }

    /**
     * How new a title is, 1 for just added down to 0. A series only counts as new when it started
     * recently: the provider's date moves with every extra episode, so a daily soap would look new forever.
     */
    private fun fresh(c: Card, now: LocalDateTime): Float {
        if (c.kind == KIND_SERIES && (c.year == null || c.year < now.year - 1)) return 0f
        val ageDays = ((System.currentTimeMillis() / 1000 - c.addedTs) / 86_400.0).coerceAtLeast(0.0)
        return exp(-ageDays / 120.0).toFloat()
    }

    /** How recently a title came out, whenever the provider added it: 1 for this year, about a third after four years. */
    private fun released(c: Card, now: LocalDateTime): Float =
        c.year?.let { exp(-(now.year - it).coerceAtLeast(0) / 4.0).toFloat() } ?: 0f

    /** Orders a pool by taste, rating and freshness, with a small daily shuffle so rows do not go stale. */
    private fun rank(cards: List<Card>, x: Ctx): List<Card> =
        cards.sortedByDescending { score(it, x) }

    private fun inSeason(d: LocalDate, s: Season): Boolean {
        val md = MonthDay.from(d)
        return !md.isBefore(s.from) && !md.isAfter(s.to)
    }

    /**
     * "Recommended for you". Candidates come from three sides: what the titles this profile liked point to
     * (TMDB's "people who liked this also liked", the strongest sign there is without other viewers of our
     * own), the best and newest of its favourite genres, and what is popular right now. All are scored the
     * same way ([score]), what was already started or thumbed down is left out, and the result is spread
     * out ([spread]) so the row shows the breadth of someone's taste instead of one genre eight times.
     */
    private suspend fun recommended(x: Ctx, base: TitleQuery): HomeRow? {
        val taste = x.taste
        if (!taste.hasHistory) return null
        fun fits(c: Card) = (base.kind == null || c.kind == base.kind) && (base.services == 0L || c.services and base.services != 0L) &&
            c.genres and base.genresAll == base.genresAll
        val pool = LinkedHashMap<String, Card>()
        val named = x.near.entries.filter { it.value > 0f }.sortedByDescending { it.value }.take(240).map { it.key }
        catalog.listed(named).values.filter(::fits).forEach { pool[it.key] = it }
        val top = Genre.entries.filter { it != Genre.KIDS && taste.genre[it.ordinal] > 0.1f }.sortedByDescending { taste.genre[it.ordinal] }.take(4)
        for (g in top) {
            catalog.cards(base.copy(genresAll = base.genresAll or g.bit, limit = 70)).forEach { pool[it.key] = it }
            catalog.cards(base.copy(genresAll = base.genresAll or g.bit, sort = Sort.RATING, minRating = 6.5, limit = 70)).forEach { pool[it.key] = it }
        }
        catalog.listed(hot.entries.sortedBy { it.value }.take(120).map { it.key }).values.filter(::fits).forEach { pool[it.key] = it }
        catalog.cards(base.copy(limit = 80)).forEach { pool[it.key] = it }
        // Kids' titles only on the kids page: one cartoon watched with a child should not fill the row.
        val kidsPage = base.genresAll and Genre.KIDS.bit != 0L
        val scored = pool.values
            .filter { it.key !in taste.watched && it.key !in taste.disliked && (kidsPage || it.genres and Genre.KIDS.bit == 0L || taste.genre[Genre.KIDS.ordinal] > 0.3f) }
            .map { it to score(it, x) }
            .sortedByDescending { it.second }.take(90)
        val picks = spread(scored, 36, { it.genres }, { it.kind })
        return if (picks.size >= 6) HomeRow("foryou", Texts.get(R.string.row_for_you), picks) else null
    }

    private val allKnown by lazy { runCatching { knownSeries() }.getOrDefault(emptyList()) }

    /**
     * One tile for every film series this line has two films of or more, in the order of [SeriesList.order]; taste is
     * the [score] of its films, with the best known ahead. A tile has the series' own poster; until TMDB was asked for it, that of its first film. The
     * first ones in the row are asked for first, for the next time the rows are built.
     */
    private suspend fun seriesTiles(x: Ctx): HomeRow? {
        val taste = x.taste
        val has = catalog.listed(allKnown.flatMap { it.keys }.distinct())
        val list = SeriesList.inCatalog(allKnown, has.keys)
        if (list.size < 4) return null
        val places = list.mapIndexed { i, s ->
            val films = s.keys.mapNotNull { has[it] }
            SeriesPlace(s.id, films.map { score(it, x) }.average().toFloat() + 0.6f * (1f - i.toFloat() / list.size),
                busy = films.any { it.key in taste.lately }, seen = films.all { it.key in taste.watched }, added = films.map { it.addedTs })
        }
        val byId = list.associateBy { it.id }
        val shown = SeriesList.order(places, x.now.toLocalDate().toEpochDay(), System.currentTimeMillis() / 1000).take(SERIES_TILES).map { byId.getValue(it) }
        val looks = trends.knownLooks(shown.map { it.id })
        scope.launch {
            // Those never asked for first; then the few whose month is over.
            for (s in shown.sortedBy { it.id in looks }) { Watching.awaitIdle(); runCatching { trends.fetchLook(s.id) } }
        }
        val keys = shown.associate { it.id to SeriesList.whole(allKnown, it.id, looks[it.id]?.keys.orEmpty()).second }
        // Films that came out since our list was made.
        val later = catalog.listed(keys.values.flatten().filter { it !in has }.distinct())
        return HomeRow(SERIES_ROW, Texts.get(R.string.row_film_series), shown.map { s ->
            val look = looks[s.id]
            val films = keys.getValue(s.id).mapNotNull { has[it] ?: later[it] }
            val face = films.firstOrNull { it.poster != null } ?: films.first()
            Card(SeriesList.KEY + s.id, KIND_MOVIE, look?.name?.ifBlank { null } ?: s.name, null, look?.poster ?: face.poster, look?.backdrop ?: face.backdrop,
                0.0, films.fold(-1L) { a, f -> a and f.genres }, 0, 0, face.lang, 0, look?.plot, label = Texts.plural(R.plurals.n_films, films.size))
        })
    }

    /** The next episode of each of your series, or one of the last days you did not see yet. */
    private suspend fun episodes(): HomeRow? {
        val today = LocalDate.now()
        val all = calendar.list()
        val next = EpisodeDates.next(all, today)
        if (next.isEmpty()) return null
        val week = EpisodeDates.thisWeek(all, today)
        return HomeRow(CALENDAR_ROW, Texts.get(R.string.row_calendar), next.take(CALENDAR_TILES).map { (_, t) -> episodeCard(t, today, dated = true) }, RowStyle.WIDE,
            note = if (week > 0) Texts.get(R.string.count_this_week, week) else null)
    }

    /** [s] with what TMDB keeps apart from it ([SeriesList.whole]), under the name of the whole. */
    private suspend fun whole(s: Trends.FilmSeries): Trends.FilmSeries {
        val (id, keys) = SeriesList.whole(allKnown, s.id, s.keys)
        val name = if (id == s.id) s.name else trends.knownLooks(listOf(id))[id]?.name?.ifBlank { null } ?: allKnown.first { it.id == id }.name
        return Trends.FilmSeries(id, name, keys)
    }

    /** The name of film series [id] and the films of it this line has, oldest first. */
    suspend fun seriesFilms(id: Long): Pair<String, List<Card>> {
        val look = trends.knownLooks(listOf(id))[id]
        val known = allKnown.firstOrNull { it.id == id }
        val keys = SeriesList.whole(allKnown, id, look?.keys.orEmpty()).second
        val cards = catalog.listed(keys)
        return (look?.name?.ifBlank { null } ?: known?.name.orEmpty()) to keys.mapNotNull { cards[it] }
    }

    /** The other films of the film series [key] is part of that this line has, in order of release, with the series' name. */
    suspend fun filmSeries(key: String): Pair<String, List<Card>>? {
        val s = whole(trends.collection(key)?.takeIf { it.name.isNotBlank() } ?: return null)
        val cards = catalog.listed(s.keys)
        return (s.name to s.keys.filter { it != key }.mapNotNull { cards[it] }).takeIf { it.second.isNotEmpty() }
    }

    /**
     * "More like this": TMDB's recommendations for the title, limited to what this line has, topped up
     * with our own genre-based picks when TMDB knows too few that are in the catalog.
     */
    suspend fun similar(seed: Card, kind: Int? = null, service: Long = 0): List<Card> {
        val seedIsKids = seed.genres and Genre.KIDS.bit != 0L
        // Already seen or thumbed down: not suggested again, not even on another title's page.
        val hidden = library.hidden()
        val keys = trends.recommendations(seed.key)
        val found = catalog.listed(keys)
        val fromTmdb = keys.mapNotNull { found[it] }.filter {
            (kind == null || it.kind == kind) && (service == 0L || it.services and service != 0L) &&
                (seedIsKids || it.genres and Genre.KIDS.bit == 0L) && it.key !in hidden
        }
        if (fromTmdb.size >= 12) return fromTmdb.take(30)
        val seen = fromTmdb.mapTo(HashSet()) { it.key }
        return (fromTmdb + ownSimilar(seed, kind, service).filter { it.key !in seen && it.key !in hidden }).take(30)
    }

    /** Our own fallback: titles sharing the most genres with [seed], from the same era. */
    private suspend fun ownSimilar(seed: Card, kind: Int?, service: Long): List<Card> {
        if (seed.genres == 0L) return emptyList()
        val pool = catalog.cards(TitleQuery(kind = kind, services = service, genresAny = seed.genres, sort = Sort.RATING, minRating = 5.5, limit = 240)) +
            catalog.cards(TitleQuery(kind = kind, services = service, genresAny = seed.genres, limit = 120))
        return pool.asSequence().filter { it.key != seed.key }.distinctBy { it.key }
            .map { c ->
                val shared = java.lang.Long.bitCount(c.genres and seed.genres)
                val extra = java.lang.Long.bitCount(c.genres and seed.genres.inv())
                // Same era matters: a 2026 epic is more like other recent epics than like one from 1982.
                val gap = if (c.year != null && seed.year != null) kotlin.math.abs(c.year - seed.year).coerceAtMost(30) else 15
                val era = (1f - gap / 30f) * 2f
                val sameService = if (c.services and seed.services != 0L) .5f else 0f
                c to (shared * 2f - extra * 0.5f + era + sameService + (if (c.kind == seed.kind) 1f else 0f) +
                    (c.rating / 10).toFloat() + (if (c.lang == 0) .5f else 0f))
            }
            .sortedByDescending { it.second }.map { it.first }.take(60).toList()
    }
}

/** A picture for each of these genres and mixes, each of another title. The mixes choose first: fewer titles are both. */
internal fun genreArt(bits: List<Long>, cards: List<Card>): Map<Long, String> {
    val used = HashSet<String>()
    return bits.sortedByDescending { it.countOneBits() }.mapNotNull { b ->
        cards.firstOrNull { it.genres and b == b && !it.backdrop.isNullOrBlank() && it.backdrop !in used }?.let { used += it.backdrop!!; b to it.backdrop }
    }.toMap()
}
