package nl.boschtv.tv.data

import nl.boschtv.tv.R
import nl.boschtv.tv.ui.Texts
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.emitAll
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.withContext
import nl.boschtv.tv.core.Genre
import nl.boschtv.tv.core.Service
import nl.boschtv.tv.data.db.ChannelDao
import nl.boschtv.tv.data.db.ChannelEntity
import nl.boschtv.tv.data.db.ContentIds
import nl.boschtv.tv.data.db.EpisodeEntity
import nl.boschtv.tv.data.db.FavoriteEntity
import nl.boschtv.tv.data.db.KIND_MOVIE
import nl.boschtv.tv.data.db.MyListEntity
import nl.boschtv.tv.data.db.ProgressEntity
import nl.boschtv.tv.data.db.RatingEntity
import nl.boschtv.tv.data.db.RecentChannelEntity
import nl.boschtv.tv.data.db.TitleEntity
import nl.boschtv.tv.data.db.UserDatabase
import kotlin.math.exp
import kotlin.math.sqrt

/** A title the profile liked, to suggest more like it: how much, and whether with a thumbs up. */
class Seed(val card: Card, val weight: Float, val liked: Boolean)

/** A recently watched station that can be reopened from the combined Continue Watching row. */
data class LiveContinuation(val channel: ChannelEntity, val watchedAt: Long)

/**
 * What we have learned about one profile's taste from what was watched, liked, saved and left alone.
 * [genre] and [service] run from -1 (avoids) to 1 (favourite); see [genreAffinity] for how genres are
 * measured against the catalog.
 */
class Taste(
    val genre: FloatArray,
    val service: FloatArray,
    /** Everything started or finished: left out of the recommendation rows. */
    val watched: Set<String>,
    val disliked: Set<String>,
    /** What was liked most and most recently, best first: the titles "Because you watched" starts from. */
    val seeds: List<Seed> = emptyList(),
    /** Started and left alone, or thumbs down: what they point to counts against a title. */
    val dropped: List<Pair<String, Float>> = emptyList(),
    /** Films against series: 1 only films, -1 only series, 0 both alike or too little to tell. */
    val kind: Float = 0f,
    /** The release year liked titles centre on, and how far they spread around it; null with too little to tell. */
    val era: Pair<Float, Float>? = null,
    /** [genre] for what is watched in one part of the week ([daypart]); null where there is too little of it. */
    val parts: List<FloatArray?> = List(DAYPARTS) { null },
    /** Seen to the end a good while ago and liked: worth offering again. */
    val again: List<String> = emptyList(),
) {
    val hasHistory get() = watched.isNotEmpty() || seeds.isNotEmpty()

    /** [part]: the part of the week it is now; taste then leans a little towards what is watched at such times. */
    fun genreScore(mask: Long, part: Int = -1): Float {
        val now = parts.getOrNull(part)
        var s = 0f; var n = 0
        for (g in Genre.entries) if (mask and g.bit != 0L) {
            s += if (now != null) 0.7f * genre[g.ordinal] + 0.3f * now[g.ordinal] else genre[g.ordinal]
            n++
        }
        return if (n == 0) 0f else s / sqrt(n.toFloat())
    }
    fun serviceScore(mask: Long): Float {
        var s = 0f
        for (v in Service.entries) if (mask and v.bit != 0L) s = maxOf(s, service[v.ordinal])
        return s
    }
    /** Between -1 and 1: how well a title's release year fits the years this profile watches. */
    fun eraScore(year: Int?): Float {
        val (mean, sd) = era ?: return 0f
        year ?: return 0f
        val z = (year - mean) / sd
        return (exp(-0.5 * z * z).toFloat() * 2f - 1f).coerceIn(-1f, 1f)
    }
}

/**
 * Watch progress, "Continue watching", next/new episodes, My List, thumbs and favourite channels.
 * Every change to what a profile made goes through here.
 */
class Library(private val user: UserDatabase, private val channels: ChannelDao, private val catalog: Catalog, private val profiles: Profiles) {
    private val dao get() = user.library()
    val version = MutableStateFlow(0)

    /** Everything read or written here is the active profile's. */
    private suspend fun pid() = profiles.id()

    /** Screens that show the library rebuild; also called when another profile starts watching. */
    fun changed() { version.value++ }

    /** [contentId] comes from [ContentIds]. */
    suspend fun progress(contentId: String): ProgressEntity? = withContext(Dispatchers.IO) { dao.progress(pid(), contentId) }
    suspend fun progressOf(titleKey: String): List<ProgressEntity> = withContext(Dispatchers.IO) { dao.progressOf(pid(), titleKey) }

    suspend fun saveMovie(t: TitleEntity, streamId: Long, container: String?, positionMs: Long, durationMs: Long) =
        save(ProgressEntity(
            profileId = pid(), contentId = ContentIds.movie(t.key), titleKey = t.key, season = null, number = null, label = null,
            image = t.backdrop(), streamId = streamId, container = container,
            positionMs = positionMs, durationMs = durationMs, finished = false, updatedAt = 0,
        ))

    suspend fun saveEpisode(e: EpisodeEntity, positionMs: Long, durationMs: Long) = save(episodeRow(pid(), e, positionMs, durationMs), e)

    private fun episodeRow(profile: Long, e: EpisodeEntity, positionMs: Long, durationMs: Long) = ProgressEntity(
        profileId = profile, contentId = ContentIds.of(e), titleKey = e.titleKey, season = e.season, number = e.number,
        label = Texts.get(R.string.episode_line, e.season, e.number, e.name), image = e.image, streamId = null, container = null,
        positionMs = positionMs, durationMs = durationMs, finished = false, updatedAt = 0,
    )

    private suspend fun save(p: ProgressEntity, episode: EpisodeEntity? = null) = withContext(Dispatchers.IO) {
        val dur = p.durationMs.coerceAtLeast(0)
        val before = dao.progress(p.profileId, p.contentId)
        // Under a minute in: not worth a "Continue watching" tile yet.
        if (p.positionMs < 60_000 && before == null) return@withContext
        val finished = dur > 0 && (p.positionMs >= dur * 0.93 || dur - p.positionMs < 120_000 && dur > 600_000)
        // Watching something again that was already seen keeps it seen: the checkmark stays, it does not
        // come back in "Continue watching", and where the series goes on next is still decided by it.
        if (keepsSeen(before?.finished, finished)) return@withContext
        dao.saveProgress(p.copy(durationMs = dur, finished = finished, updatedAt = System.currentTimeMillis()))
        if (finished && episode != null) queueNext(p.profileId, episode)
        changed()
    }

    /** Finishing an episode puts the next one in "Continue watching". */
    private suspend fun queueNext(profile: Long, finished: EpisodeEntity) {
        val next = nextEpisode(finished.titleKey, finished.id) ?: return
        if (dao.progress(profile, ContentIds.of(next)) == null) {
            dao.saveProgress(episodeRow(profile, next, 0, next.durationSecs * 1000).copy(updatedAt = System.currentTimeMillis()))
        }
    }

    suspend fun nextEpisode(titleKey: String, afterId: String): EpisodeEntity? = withContext(Dispatchers.IO) {
        val eps = catalog.episodes(titleKey)
        eps.getOrNull(eps.indexOfFirst { it.id == afterId } + 1)
    }

    /**
     * After a catalog refresh: every series we are fully caught up on gets its episode list re-checked,
     * so a newly released episode shows up in "Continue watching" by itself. Done for every profile.
     */
    suspend fun refreshNextUp() = withContext(Dispatchers.IO) {
        var added = false
        for (profile in profiles.ids()) added = refreshNextUp(profile) || added
        if (added) changed()
    }

    private suspend fun refreshNextUp(profile: Long): Boolean {
        val bySeries = dao.recentProgress(profile, 400).filter { it.isEpisode }.groupBy { it.titleKey }
        var added = false
        for ((key, rows) in bySeries.entries.take(40)) {
            if (rows.any { !it.finished }) continue
            val last = rows.maxByOrNull { (it.season ?: 0) * 10_000 + (it.number ?: 0) } ?: continue
            catalog.detail(key, maxAgeMs = 3600_000L) ?: continue
            val eps = catalog.episodes(key)
            val next = eps.firstOrNull { it.season * 10_000 + it.number > (last.season ?: 0) * 10_000 + (last.number ?: 0) } ?: continue
            if (dao.progress(profile, ContentIds.of(next)) != null) continue
            dao.saveProgress(episodeRow(profile, next, 0, next.durationSecs * 1000).copy(
                label = nl.boschtv.tv.ui.Texts.get(nl.boschtv.tv.R.string.new_episode, next.season, next.number), updatedAt = System.currentTimeMillis(),
            ))
            added = true
        }
        return added
    }

    /** One tile per title: the most recent unfinished film or episode. */
    suspend fun continueWatching(): List<Card> = withContext(Dispatchers.IO) {
        val rows = dao.recentProgress(pid(), 300).filter { !it.finished }.distinctBy { it.titleKey }.take(30)
        val cards = catalog.byKeys(rows.map { it.titleKey })
        // An episode shows its own still, as in the episode list: the one stored now, which TMDB may have
        // filled in after the tile was made (the "next episode" tile is made before its still is known).
        val stills = rows.filter { it.isEpisode }.map { it.titleKey }.distinct()
            .associateWith { k -> catalog.episodes(k).associate { (it.season to it.number) to it.image } }
        rows.mapNotNull { p ->
            val c = cards[p.titleKey] ?: return@mapNotNull null
            val still = if (p.isEpisode) stills[p.titleKey]?.get(p.season to p.number)?.takeIf { !it.isNullOrBlank() } else null
            c.copy(
                progress = if (p.durationMs > 0) (p.positionMs.toFloat() / p.durationMs).coerceIn(0f, 1f) else 0f,
                label = p.label ?: remaining(p), wideImage = still ?: p.image ?: c.backdrop,
            )
        }
    }

    private fun remaining(p: ProgressEntity): String? {
        val left = (p.durationMs - p.positionMs) / 60_000
        return if (p.durationMs > 0 && left > 0) Texts.get(R.string.min_left_short, nl.boschtv.tv.ui.duration(left * 60)) else null
    }

    suspend fun rawContinue(limit: Int): List<ProgressEntity> = withContext(Dispatchers.IO) {
        dao.recentProgress(pid(), 300).filter { !it.finished }.distinctBy { it.titleKey }.take(limit)
    }

    /** Actual viewing time orders live and VOD together; merely queuing the next episode is not a watch. */
    suspend fun continueUpdatedAt(): Map<String, Long> = withContext(Dispatchers.IO) {
        dao.recentProgress(pid(), 600).filter { it.positionMs >= 60_000 }
            .distinctBy { it.titleKey }.associate { it.titleKey to it.updatedAt }
    }

    /** Where "Play" on a series should start: the unfinished episode, else the one after the last watched. */
    suspend fun resumePoint(titleKey: String): Pair<EpisodeEntity, Long>? = withContext(Dispatchers.IO) {
        val eps = catalog.episodes(titleKey)
        if (eps.isEmpty()) return@withContext null
        val rows = dao.progressOf(pid(), titleKey).sortedByDescending { it.updatedAt }
        // The history knows an episode by season and number; which video that is comes from the current catalog.
        val current = rows.firstOrNull { !it.finished }
        val lastDone = rows.firstOrNull { it.finished }
        resumeEpisode(eps, current?.season, current?.number, lastDone?.season, lastDone?.number)
            .let { (e, isCurrent) -> e to if (isCurrent) current!!.positionMs else 0L }
    }

    suspend fun removeFromContinue(titleKey: String) = withContext(Dispatchers.IO) { dao.clearProgress(pid(), titleKey); changed() }
    suspend fun clearHistory() = withContext(Dispatchers.IO) {
        val profile = pid()
        dao.clearAllProgress(profile)
        dao.clearRecentChannels(profile)
        changed()
    }

    suspend fun inList(key: String) = withContext(Dispatchers.IO) { dao.inList(pid(), key) }
    suspend fun toggleList(key: String): Boolean = withContext(Dispatchers.IO) {
        val profile = pid()
        val now = !dao.inList(profile, key)
        if (now) dao.addToList(MyListEntity(profile, key, System.currentTimeMillis())) else dao.removeFromList(profile, key)
        changed(); now
    }
    suspend fun myList(): List<Card> = withContext(Dispatchers.IO) {
        val keys = dao.myList(pid())
        val cards = catalog.byKeys(keys)
        keys.mapNotNull { cards[it] }
    }

    suspend fun rating(key: String): Boolean? = withContext(Dispatchers.IO) { dao.rating(pid(), key)?.liked }
    suspend fun rate(key: String, liked: Boolean?) = withContext(Dispatchers.IO) {
        val profile = pid()
        if (liked == null) dao.unrate(profile, key) else dao.rate(RatingEntity(profile, key, liked, System.currentTimeMillis()))
        changed()
    }

    suspend fun watchedChannel(
        ch: ChannelEntity,
        watchedMs: Long,
        profileId: Long? = null,
        watchedAt: Long = System.currentTimeMillis(),
    ) = withContext(Dispatchers.IO) {
        // Brief returns neither create a continuation nor renew a previous qualifying watch.
        if (!LiveContinuationPolicy.qualifies(watchedMs)) return@withContext
        val profile = profileId ?: pid()
        dao.watchedChannel(RecentChannelEntity(profile, LiveChannels.key(ch) + "|" + ch.epgId.orEmpty(), ch.epgId, watchedAt, watchedMs))
        dao.trimRecentChannels(profile)
        changed()
    }

    suspend fun recentChannels(available: List<ChannelEntity>? = null): List<ChannelEntity> = withContext(Dispatchers.IO) {
        val resolve = recentResolver(available ?: channels.all())
        dao.recentChannels(pid()).mapNotNull(resolve).distinctBy { it.id }
    }

    /** A live station means "return to this channel", never resuming an old broadcast or seeking it. */
    suspend fun recentLiveContinuations(available: List<ChannelEntity>? = null): List<LiveContinuation> = withContext(Dispatchers.IO) {
        val all = available ?: channels.all()
        val resolve = recentResolver(all)
        val logical = LiveChannels.bundles(all).flatMap { copies ->
            val station = LiveChannels.station(copies)
            copies.map { it.id to station }
        }.toMap()
        val now = System.currentTimeMillis()
        dao.recentChannels(pid()).filter { LiveContinuationPolicy.eligible(it.watchedMs, it.watchedAt, now) }
            .mapNotNull { saved -> resolve(saved)?.let { LiveContinuation(logical[it.id] ?: it, saved.watchedAt) } }
            .distinctBy { it.channel.id }
    }

    /** Removes this station's live history across quality variants, without changing its favorite star. */
    suspend fun removeRecentChannel(ch: ChannelEntity) = withContext(Dispatchers.IO) {
        val profile = pid()
        val available = channels.all()
        val copies = LiveChannels.bundles((available + ch).distinctBy { it.id })
            .firstOrNull { variants -> variants.any { it.id == ch.id } }.orEmpty()
        val ids = copies.mapTo(HashSet()) { it.id }
        val guides = copies.mapNotNull { it.epgId?.takeIf(String::isNotBlank)?.let(LiveChannels::guideKey) }.toSet()
        for (saved in dao.recentChannels(profile)) {
            val sameGuide = saved.epgId?.takeIf(String::isNotBlank)?.let { LiveChannels.guideKey(it) in guides } == true
            val resolved = resolveRecent(saved, available)
            if (sameGuide || resolved != null && resolved.id in ids) dao.removeRecentChannel(profile, saved.channel)
        }
        changed()
    }

    private fun resolveRecent(saved: RecentChannelEntity, available: List<ChannelEntity>): ChannelEntity? {
        val matching = available.filter { !saved.epgId.isNullOrBlank() && it.epgId == saved.epgId }
            .ifEmpty {
                val matches = LiveChannels.bundles(available.filter { LiveChannels.key(it) == recentKey(saved) })
                if (matches.size == 1) matches.first() else emptyList()
            }
        return LiveChannels.variants(matching).firstOrNull()
    }

    /** Normalize the catalogue once per refresh, rather than once for every history entry. */
    private fun recentKey(saved: RecentChannelEntity): String =
        nl.boschtv.tv.core.Titles.fold(LiveChannels.name(saved.channel.substringBefore('|')))

    private fun recentResolver(available: List<ChannelEntity>): (RecentChannelEntity) -> ChannelEntity? {
        val byGuide = available.filter { !it.epgId.isNullOrBlank() }.groupBy { it.epgId }
        val byName = available.groupBy(LiveChannels::key)
        return { saved ->
            val matching = byGuide[saved.epgId].orEmpty().ifEmpty {
                LiveChannels.bundles(byName[recentKey(saved)].orEmpty()).singleOrNull().orEmpty()
            }
            LiveChannels.variants(matching).firstOrNull()
        }
    }

    /** A profile's recent actual viewing, shared across providers, for a stable Home ordering. */
    suspend fun homeSignals(nowMillis: Long = System.currentTimeMillis()): HomeSignals = withContext(Dispatchers.IO) {
        val profile = pid()
        val history = dao.recentProgress(profile, 600)
        val ratings = dao.ratings(profile)
        val positive = history.filter { it.positionMs >= 60_000 }.groupBy { it.titleKey }
            .filterValues { engagement(it, nowMillis) > .45f }.keys.toMutableSet()
        positive += ratings.filter { it.liked }.map { it.titleKey }
        positive -= ratings.filterNot { it.liked }.map { it.titleKey }.toSet()
        val supported = catalog.byKeys(positive.toList()).values.fold(0L) { mask, card -> mask or card.genres }
        val taste = if (supported != 0L) taste() else null
        val genres = Genre.entries.filter { supported and it.bit != 0L && (taste?.genre?.get(it.ordinal) ?: 0f) >= .3f }
            .associate { it.bit to taste!!.genre[it.ordinal] }
        deriveHomeSignals(history, dao.recentChannels(profile), nowMillis).copy(genres = genres)
    }

    /* ---------- favourite channels ---------- */

    private suspend fun found(favorites: List<FavoriteEntity>): Map<FavoriteEntity, List<ChannelEntity>> =
        matchFavorites(favorites, channels.byNames(favorites.map { it.channel }), channels.byEpgIds(favorites.mapNotNull { it.epgId }))

    /** The active profile's favourites as they are in the current channel list, in the order they were starred. */
    suspend fun favoriteChannels(): List<ChannelEntity> = withContext(Dispatchers.IO) {
        found(dao.favorites(pid())).values.mapNotNull { it.firstOrNull() }.distinctBy { it.id }
    }

    /** Ids of every channel that shows a star for the active profile. */
    fun favoriteChannelIds(): Flow<Set<Long>> = flow {
        emitAll(dao.observeFavorites(pid()).map { favs -> found(favs).values.flatMapTo(HashSet()) { list -> list.map { it.id } } })
    }.flowOn(Dispatchers.IO)

    suspend fun toggleFavorite(ch: ChannelEntity) = withContext(Dispatchers.IO) {
        val profile = pid()
        val starred = found(dao.favorites(profile)).entries.firstOrNull { (_, list) -> list.any { it.id == ch.id } }?.key
        if (starred != null) dao.removeFavorite(profile, starred.channel)
        else if (ch.search.isNotBlank()) dao.addFavorite(FavoriteEntity(profile, ch.search, ch.epgId?.takeIf { it.isNotBlank() }, System.currentTimeMillis()))
        changed()
    }

    /** Titles never to suggest: anything this profile started or finished, and every thumbs down. */
    suspend fun hidden(): Set<String> = withContext(Dispatchers.IO) {
        val profile = pid()
        val keys = dao.recentProgress(profile, 400).mapTo(HashSet()) { it.titleKey }
        dao.ratings(profile).forEach { if (!it.liked) keys += it.titleKey }
        keys
    }

    suspend fun taste(): Taste = withContext(Dispatchers.IO) {
        val now = System.currentTimeMillis()
        val profile = pid()
        val zone = java.time.ZoneId.systemDefault()
        // Per title: how much it was liked ([engagement]), when it was last watched, and whether it was finished.
        val byTitle = LinkedHashMap<String, MutableList<ProgressEntity>>()
        for (p in dao.recentProgress(profile, 600)) byTitle.getOrPut(p.titleKey) { ArrayList() } += p
        val weight = HashMap<String, Float>()
        byTitle.forEach { (key, rows) -> weight[key] = engagement(rows, now) }
        val ratings = dao.ratings(profile)
        // A thumb says it outright, whatever was or was not watched of it.
        ratings.forEach { weight[it.titleKey] = if (it.liked) maxOf(weight[it.titleKey] ?: 0f, 0f) + 1.6f else -1.5f }
        dao.myList(profile).forEach { if (it !in weight) weight[it] = 0.5f }

        val cards = catalog.byKeys(weight.keys.toList())
        val n = Genre.entries.size
        val pos = FloatArray(n); val neg = FloatArray(n)
        val partPos = List(DAYPARTS) { FloatArray(n) }; val partCount = IntArray(DAYPARTS)
        val s = FloatArray(Service.entries.size)
        var films = 0f; var series = 0f
        val years = ArrayList<Pair<Int, Float>>()
        for ((key, w) in weight) {
            val c = cards[key] ?: continue
            val gs = Genre.of(c.genres)
            val share = kotlin.math.abs(w) / sqrt(gs.size.coerceAtLeast(1).toFloat())
            gs.forEach { if (w > 0) pos[it.ordinal] += share else neg[it.ordinal] += share }
            if (w <= 0) continue
            Service.of(c.services).forEach { s[it.ordinal] += w }
            if (c.kind == KIND_MOVIE) films += w else series += w
            c.year?.let { years += it to w }
            byTitle[key]?.maxOfOrNull { it.updatedAt }?.let { at ->
                val part = daypart(java.time.Instant.ofEpochMilli(at).atZone(zone).toLocalDateTime())
                gs.forEach { partPos[part][it.ordinal] += share }
                partCount[part]++
            }
        }
        val base = runCatching { catalog.genreShares() }.getOrNull()
        val sMax = s.maxOrNull() ?: 0f
        if (sMax > 0f) for (i in s.indices) s[i] /= sMax
        val total = films + series
        val yearWeight = years.sumOf { it.second.toDouble() }.toFloat()
        val era = if (years.size >= 4 && yearWeight > 0f) {
            val mean = years.sumOf { (it.first * it.second).toDouble() }.toFloat() / yearWeight
            val variance = years.sumOf { ((it.first - mean) * (it.first - mean) * it.second).toDouble() }.toFloat() / yearWeight
            mean to sqrt(variance).coerceIn(4f, 25f)
        } else null
        val liked = ratings.filter { it.liked }.mapTo(HashSet()) { it.titleKey }
        val lastAt = byTitle.mapValues { (_, rows) -> rows.maxOf { it.updatedAt } }
        Taste(
            genre = genreAffinity(pos, neg, base), service = s,
            watched = byTitle.keys.toSet(),
            disliked = ratings.filter { !it.liked }.map { it.titleKey }.toSet(),
            // Best first: how much it was liked, with what was watched in the last weeks ahead of older favourites.
            seeds = weight.filter { it.value > 0.45f }.mapNotNull { (k, w) -> cards[k]?.takeIf { it.genres != 0L }?.let { Seed(it, w, k in liked) } }
                .sortedByDescending { it.weight + if (now - (lastAt[it.card.key] ?: 0L) < 21 * 86_400_000L) 0.5f else 0f },
            dropped = weight.filter { it.value < 0f }.map { it.key to it.value },
            // With little to go on this stays near 0: three films in a row do not make someone a film-only viewer.
            kind = if (total > 0f) (films - series) / total * (total / (total + 4f)) else 0f,
            era = era,
            parts = partPos.mapIndexed { i, p -> if (partCount[i] >= 4) genreAffinity(p, FloatArray(n), base) else null },
            again = byTitle.filter { (k, rows) ->
                val w = weight[k] ?: 0f
                val idle = now - rows.maxOf { it.updatedAt }
                val done = if (rows.any { it.isEpisode }) rows.count { it.finished } >= 4 else rows.any { it.finished }
                done && w > 0f && k !in ratings.filter { !it.liked }.map { it.titleKey } && idle > (if (k in liked) 60 else 120) * 86_400_000L
            }.keys.toList(),
        )
    }
}

val Card.kindLabel get() = nl.boschtv.tv.ui.Texts.get(if (kind == KIND_MOVIE) nl.boschtv.tv.R.string.kind_movie else nl.boschtv.tv.R.string.kind_series)

/**
 * Which channels of the current list each favourite stands for. A favourite is a channel name: every
 * channel carrying that name ([byName], the list sorted as on screen) is it. Only when no channel has the
 * name any more (another provider writes it differently) does the guide id decide, and then the first
 * channel with that id ([byEpgId]) is taken, not all its HD and 4K variants. Favourites without a channel are left out.
 */
internal fun matchFavorites(
    favorites: List<FavoriteEntity>, byName: List<ChannelEntity>, byEpgId: List<ChannelEntity>,
): Map<FavoriteEntity, List<ChannelEntity>> {
    val names = byName.groupBy { it.search }
    val out = LinkedHashMap<FavoriteEntity, List<ChannelEntity>>()
    for (f in favorites) {
        val list = names[f.channel] ?: f.epgId?.let { id -> byEpgId.firstOrNull { it.epgId == id } }?.let(::listOf) ?: continue
        out[f] = list
    }
    return out
}

/**
 * The episode to play and whether it is the one in progress. An episode this provider does not list
 * (it numbers a season differently, or dropped one) never sends the viewer back to the start of the
 * series: the first episode after that point is taken instead.
 */
internal fun resumeEpisode(eps: List<EpisodeEntity>, season: Int?, number: Int?, doneSeason: Int?, doneNumber: Int?): Pair<EpisodeEntity, Boolean> {
    fun EpisodeEntity.at() = this.season.toLong() * 100_000 + this.number
    if (season != null && number != null) {
        eps.firstOrNull { it.season == season && it.number == number }?.let { return it to true }
        eps.firstOrNull { it.at() > season.toLong() * 100_000 + number }?.let { return it to false }
    }
    if (doneSeason != null && doneNumber != null) {
        eps.firstOrNull { it.at() > doneSeason.toLong() * 100_000 + doneNumber }?.let { return it to false }
    }
    return eps.first() to false
}

/** A rewatch that has not reached the end again leaves an episode or film marked as seen. */
internal fun keepsSeen(wasFinished: Boolean?, nowFinished: Boolean): Boolean = wasFinished == true && !nowFinished
