package nl.boschtv.tv.data

import nl.boschtv.tv.core.Genre
import nl.boschtv.tv.core.JsonObj
import nl.boschtv.tv.core.Titles
import nl.boschtv.tv.core.programmeCategories
import nl.boschtv.tv.data.db.ChannelEntity
import nl.boschtv.tv.data.db.ChannelGroupEntity
import nl.boschtv.tv.data.db.ProgrammeEntity

enum class LiveProgrammeGenre(val genre: Genre? = null, val moviesOnly: Boolean = false) {
    ACTION_MOVIES(Genre.ACTION, true), COMEDY_MOVIES(Genre.COMEDY, true), DRAMA_MOVIES(Genre.DRAMA, true),
    MOVIES(moviesOnly = true), DOCUMENTARIES(Genre.DOCUMENTARY), KIDS(Genre.KIDS), NEWS, REALITY(Genre.REALITY),
}

data class LiveGenreRow(val genre: LiveProgrammeGenre, val events: List<LiveHighlight>)

private val movieCategory = Regex("\\b(?:movies?|films?|speelfilms?|bioscoopfilms?|telefilms?|cinema|actiefilms?|komediefilms?|dramafilms?)\\b")
private val seriesCategory = Regex("\\b(?:series?|episodes?|aflevering(?:en)?|sitcom|soap|serial|miniseries|tv drama)\\b")
private val episodeCode = Regex("\\bs\\d{1,2}\\s*e\\d{1,3}\\b", RegexOption.IGNORE_CASE)
private val newsCategory = Regex("\\b(?:news|nieuws|actualiteiten|current affairs|journal|journaal)\\b")
private val actionFilm = Regex("\\bactiefilms?\\b")
private val comedyFilm = Regex("\\bkomediefilms?\\b")
private val dramaFilm = Regex("\\bdramafilms?\\b")
private val childrenCategory = Regex("\\b(?:children|childrens|youth|kinderprogramma)\\b")
private val realityCategory = Regex("\\breality(?: ?(?:tv|shows?|programma))?\\b")

/** Genre evidence comes only from programme metadata; a film channel does not make every show a film. */
fun liveProgrammeGenres(programme: ProgrammeEntity): Set<LiveProgrammeGenre> {
    val categories = programme.categories?.takeIf { it.isNotBlank() } ?: return emptySet()
    val folded = Titles.fold(categories)
    var mask = Genre.mask(categories)
    // Dutch guide providers also use compounds instead of separate "Film" and "Actie" labels.
    if (actionFilm.containsMatchIn(folded)) mask = mask or Genre.ACTION.bit
    if (comedyFilm.containsMatchIn(folded)) mask = mask or Genre.COMEDY.bit
    if (dramaFilm.containsMatchIn(folded)) mask = mask or Genre.DRAMA.bit
    if (childrenCategory.containsMatchIn(folded)) mask = mask or Genre.KIDS.bit
    val movie = movieCategory.containsMatchIn(folded) && !seriesCategory.containsMatchIn(folded) && !episodeCode.containsMatchIn(programme.title)
    return buildSet {
        if (movie) {
            add(LiveProgrammeGenre.MOVIES)
            if (mask and Genre.ACTION.bit != 0L) add(LiveProgrammeGenre.ACTION_MOVIES)
            if (mask and Genre.COMEDY.bit != 0L) add(LiveProgrammeGenre.COMEDY_MOVIES)
            if (mask and Genre.DRAMA.bit != 0L) add(LiveProgrammeGenre.DRAMA_MOVIES)
        }
        if (mask and Genre.DOCUMENTARY.bit != 0L) add(LiveProgrammeGenre.DOCUMENTARIES)
        if (mask and Genre.KIDS.bit != 0L) add(LiveProgrammeGenre.KIDS)
        if (newsCategory.containsMatchIn(folded)) add(LiveProgrammeGenre.NEWS)
        if (realityCategory.containsMatchIn(folded)) add(LiveProgrammeGenre.REALITY)
    }
}

/** Only named category/genre fields count; channel/category IDs and title words carry no genre evidence. */
fun xtreamProgrammeCategories(obj: JsonObj): String? {
    fun labels(value: Any?): List<String> = when (value) {
        is String -> listOf(value)
        is List<*> -> value.flatMap { labels(it) }
        is Map<*, *> -> listOfNotNull((value["name"] ?: value["label"]) as? String)
        else -> emptyList()
    }
    return programmeCategories(listOf("category", "categories", "genre", "genres").flatMap { labels(obj.map[it]) })
}

/** Reuse one station/language index for all discovery rails; all methods are pure and do no I/O. */
class LiveProgrammeDiscovery(
    channels: List<ChannelEntity>,
    familiarIds: Set<Long> = emptySet(),
    groups: List<ChannelGroupEntity> = emptyList(),
    recentIds: List<Long> = emptyList(),
    favoriteIds: Set<Long> = emptySet(),
) {
    private val channelsById = channels.associateBy { it.id }
    private val stationNames = channels.associate { it.id to LiveChannels.key(it) }
    private val languages = LiveChannelLanguage(groups)
    private val languageRanks = channels.associate { it.id to languages.rank(it) }
    private val stations = LiveChannels.bundles(channels).flatMap { copies ->
        val id = LiveChannels.station(copies).id
        copies.map { it.id to id }
    }.toMap()
    private val familiarStations = (familiarIds + recentIds + favoriteIds).mapNotNullTo(HashSet()) { stations[it] }
    private val favoriteStations = favoriteIds.mapNotNullTo(HashSet()) { stations[it] }
    private val recentOrder = buildMap<Long, Int> {
        recentIds.forEachIndexed { index, id -> stations[id]?.let { if (it !in this) put(it, index) } }
    }

    private fun candidates(programmes: List<ProgrammeEntity>, now: Long, currentOnly: Boolean, scores: List<SportScore> = emptyList()): List<LiveHighlight> {
        val priorities = HashMap<String, Int>()
        val matcher = sportsScoreMatcher(scores)
        return programmes.mapNotNull { programme ->
            val channel = channelsById[programme.channelId] ?: return@mapNotNull null
            if (languageRanks.getValue(channel.id) == 3 || programme.stop <= now ||
                programme.start > (if (currentOnly) now else now + 24 * 3600_000L)) return@mapNotNull null
            val familiar = stations[channel.id] in familiarStations
            if (languageRanks.getValue(channel.id) == 2 && !familiar) return@mapNotNull null
            val editorial = priorities.getOrPut(programme.title) { eventPriority(programme.title) }
            val score = matcher.match(programme)
            val importance = if ((editorial > 0 || score != null) && sportsEventStatus(programme, score, now) != null) maxOf(editorial, if (score != null) 100 else 0) else 0
            LiveHighlight(channel, programme, importance + if (familiar) 40 else 0)
        }
    }

    private fun preferred() = compareBy<LiveHighlight> { languageRanks.getValue(it.channel.id) }
        .thenByDescending { it.priority }.thenBy { it.channel.sort }

    /** Conflicting provider guide IDs can still carry the same broadcast. Merge only matching
     * station names and programme titles with overlapping times; playback station identities stay intact. */
    private fun deduplicate(events: List<LiveHighlight>, preference: Comparator<LiveHighlight> = preferred()): List<LiveHighlight> = events.groupBy {
        stationNames.getValue(it.channel.id) to Titles.fold(it.programme.title)
    }.values.flatMap { copies ->
        val clusters = mutableListOf<MutableList<LiveHighlight>>()
        var stop = Long.MIN_VALUE
        for (event in copies.sortedBy { it.programme.start }) {
            if (clusters.isNotEmpty() && event.programme.start < stop) {
                clusters.last().add(event)
                stop = maxOf(stop, event.programme.stop)
            } else {
                clusters.add(mutableListOf(event)); stop = event.programme.stop
            }
        }
        clusters.map { it.minWith(preference) }
    }

    fun genreRows(programmes: List<ProgrammeEntity>, now: Long): List<LiveGenreRow> {
        val genres = HashMap<ProgrammeEntity, Set<LiveProgrammeGenre>>()
        val categoryCache = HashMap<Pair<String?, Boolean>, Set<LiveProgrammeGenre>>()
        val events = candidates(programmes, now, currentOnly = false).filter {
            categoryCache.getOrPut(it.programme.categories to episodeCode.containsMatchIn(it.programme.title)) {
                liveProgrammeGenres(it.programme)
            }.also { found -> genres[it.programme] = found }.isNotEmpty()
        }
        return LiveProgrammeGenre.entries.mapNotNull { genre ->
            val row = deduplicate(events.filter { genre in genres.getValue(it.programme) })
                .sortedWith(compareBy<LiveHighlight> { it.programme.start > now }
                    .thenBy { languageRanks.getValue(it.channel.id) }
                    .thenBy { if (it.programme.start <= now) -it.priority.toLong() else it.programme.start }
                    .thenBy { it.channel.sort })
            row.takeIf { it.isNotEmpty() }?.let { LiveGenreRow(genre, it) }
        }
    }

    /** Editorial picks from this guide and viewing history; these are not audience measurements. */
    fun topNow(programmes: List<ProgrammeEntity>, now: Long, limit: Int = 10, scores: List<SportScore> = emptyList()): List<LiveHighlight> {
        val matcher = sportsScoreMatcher(scores)
        val liveEvents = HashSet<ProgrammeEntity>()
        val eligible = candidates(programmes, now, currentOnly = true, scores = scores)
            .filter { event ->
                val live = confirmedLiveSport(event.programme, matcher.match(event.programme), now)
                if (live) liveEvents.add(event.programme)
                // A list may contain fewer than ten picks. Provider order alone is no evidence
                // of relevance, and a bare league title still does not identify a live fixture.
                (live || stations[event.channel.id] in familiarStations) && (!isGenericSportsTitle(event.programme.title) || live)
            }
        val ranking = compareByDescending<LiveHighlight> { it.programme in liveEvents }
            .thenBy { recentOrder[stations.getValue(it.channel.id)] ?: Int.MAX_VALUE }
            .thenByDescending { stations[it.channel.id] in favoriteStations }
            .thenByDescending { it.priority }
            .thenBy { languageRanks.getValue(it.channel.id) }.thenBy { it.channel.sort }
        // Preserve the profile's preferred source while collapsing duplicate guide IDs, before
        // ranking the remaining programmes. Provider order must not discard that evidence.
        val broadcastPreference = compareBy<LiveHighlight> { languageRanks.getValue(it.channel.id) }.then(ranking)
        return deduplicate(eligible, broadcastPreference)
            .groupBy { stations.getValue(it.channel.id) }.values
            .map { copies -> copies.minWith(broadcastPreference.thenByDescending { it.programme.start }) }
            .sortedWith(ranking)
            .take(limit.coerceIn(0, 10))
    }
}

fun liveGenreHighlights(channels: List<ChannelEntity>, programmes: List<ProgrammeEntity>, now: Long,
    familiarIds: Set<Long> = emptySet(), groups: List<ChannelGroupEntity> = emptyList()): List<LiveGenreRow> =
    LiveProgrammeDiscovery(channels, familiarIds, groups).genreRows(programmes, now)

fun topLiveHighlights(channels: List<ChannelEntity>, programmes: List<ProgrammeEntity>, now: Long,
    familiarIds: Set<Long> = emptySet(), groups: List<ChannelGroupEntity> = emptyList(), limit: Int = 10, scores: List<SportScore> = emptyList(),
    recentIds: List<Long> = emptyList(), favoriteIds: Set<Long> = emptySet()): List<LiveHighlight> =
    LiveProgrammeDiscovery(channels, familiarIds, groups, recentIds, favoriteIds).topNow(programmes, now, limit, scores)
