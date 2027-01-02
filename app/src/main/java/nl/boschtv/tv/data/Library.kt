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
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import nl.boschtv.tv.core.Genre
import nl.boschtv.tv.core.Service
import nl.boschtv.tv.data.household.Did
import nl.boschtv.tv.data.household.TitleAt
import nl.boschtv.tv.data.db.ChannelDao
import nl.boschtv.tv.data.db.ChannelEntity
import nl.boschtv.tv.data.db.ContentIds
import nl.boschtv.tv.data.db.HiddenEntity
import nl.boschtv.tv.data.db.EpisodeEntity
import nl.boschtv.tv.data.db.FavoriteEntity
import nl.boschtv.tv.data.db.KIND_MOVIE
import nl.boschtv.tv.data.db.MyListEntity
import nl.boschtv.tv.data.db.ProgressEntity
import nl.boschtv.tv.data.db.RatingEntity
import nl.boschtv.tv.data.db.RemovedEntity
import nl.boschtv.tv.data.db.TitleEntity
import nl.boschtv.tv.data.db.UserDatabase
import nl.boschtv.tv.data.db.WatchedEntity
import kotlin.math.exp
import kotlin.math.sqrt

/** A title the profile liked, to suggest more like it: how much, and whether with a thumbs up. */
class Seed(val card: Card, val weight: Float, val liked: Boolean)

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
    /** Watched in the last month and not left after a look, the latest first: what someone is busy with now. */
    val lately: Set<String> = emptySet(),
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

private const val MINUTE_MS = 60_000L
/** One line of the stats is never longer than this, and never has a longer break in it. */
private const val EVENING_MS = 12 * 60 * MINUTE_MS
private const val BREAK_MS = 2 * 60 * MINUTE_MS

/**
 * Watch progress, "Continue watching", next/new episodes, My List, thumbs and favourite channels.
 * Every change to what a profile made goes through here.
 */
class Library(private val user: UserDatabase, private val channels: ChannelDao, private val catalog: Catalog, private val profiles: Profiles) {
    private val dao get() = user.library()
    val version = MutableStateFlow(0)

    /** Told what somebody did here, to pass it on to the household's other devices. */
    var did: (Did) -> Unit = {}

    /** Progress is read and then written: one at a time, or a late save would undo the checkmark of the one before it. */
    private val writing = Mutex()

    /** Everything read or written here is the active profile's. */
    private suspend fun pid() = profiles.id()

    /** Screens that show the library rebuild; also called when another profile starts watching. */
    fun changed() { version.value++ }

    /** [contentId] comes from [ContentIds]. */
    suspend fun progress(contentId: String): ProgressEntity? = withContext(Dispatchers.IO) { dao.progress(pid(), contentId) }
    /** What was done with the episodes of a series (or with a film); nothing when none of it was watched. */
    suspend fun progressOf(titleKey: String): List<ProgressEntity> = withContext(Dispatchers.IO) {
        dao.progressOf(pid(), titleKey).let { rows -> if (rows.none { it.begun }) emptyList() else rows.filter { it.updatedAt > 0 } }
    }

    suspend fun saveMovie(t: TitleEntity, streamId: Long, container: String?, positionMs: Long, durationMs: Long) =
        save(ProgressEntity(
            profileId = pid(), contentId = ContentIds.movie(t.key), titleKey = t.key, season = null, number = null, label = null,
            image = t.backdrop(), streamId = streamId, container = container,
            positionMs = positionMs, durationMs = durationMs, finished = false, updatedAt = 0,
        ), knownMs = t.durationSecs * 1000)

    suspend fun saveEpisode(e: EpisodeEntity, positionMs: Long, durationMs: Long) =
        save(episodeRow(pid(), e, positionMs, durationMs), e, knownMs = e.durationSecs * 1000)

    private fun episodeRow(profile: Long, e: EpisodeEntity, positionMs: Long, durationMs: Long) = ProgressEntity(
        profileId = profile, contentId = ContentIds.of(e), titleKey = e.titleKey, season = e.season, number = e.number,
        label = Texts.get(R.string.episode_line, e.season, e.number, e.name), image = e.image, streamId = null, container = null,
        positionMs = positionMs, durationMs = durationMs, finished = false, updatedAt = 0,
    )

    /**
     * The player may not know the length yet (still loading, just retried or switched copy, or a file that
     * does not say): then the length saved before, or the catalog's, is kept. Saving 0 would empty the
     * "Continue watching" bar and its time left.
     */
    private suspend fun save(p: ProgressEntity, episode: EpisodeEntity? = null, knownMs: Long = 0) = write {
        val before = dao.progress(p.profileId, p.contentId)
        val dur = p.durationMs.takeIf { it > 0 } ?: before?.durationMs?.takeIf { it > 0 } ?: knownMs.coerceAtLeast(0)
        // Under a minute in: not worth a "Continue watching" tile yet.
        if (p.positionMs < 60_000 && before == null) return@write
        val atEnd = atEnd(p.positionMs, dur)
        // Watching something again that was already seen keeps its checkmark, and from here on also the place in it.
        // Only a look into it changes nothing.
        val seen = before?.finished == true
        val rewatch = before?.rewatching == true
        if (seen && !rewatch && !atEnd && glimpsed(p.positionMs, dur)) return@write
        val now = Clock.after(before?.changedAt)
        dao.saveProgress(p.copy(durationMs = dur, finished = seen || atEnd, updatedAt = now, changedAt = now, markedAt = if (atEnd) now else before?.markedAt ?: 0))
        if (atEnd && episode != null) queueNext(p.profileId, episode, rewatch)
        changed()
        val wasAtEnd = before != null && atEnd(before.positionMs, before.durationMs)
        if (atEnd && !wasAtEnd) note(p.profileId, p.titleKey, 0, 1)
        did(if (atEnd && !wasAtEnd) Did.FINISHED else Did.PROGRESS)
    }

    /** [ms] of a title was played, for the stats. Where somebody is in it is saved apart (saveMovie, saveEpisode), which also passes this on. */
    suspend fun played(titleKey: String, ms: Long) = write { note(pid(), titleKey, ms, 0) }

    /** The same for a live channel. */
    suspend fun playedLive(channel: String, ms: Long) = write {
        note(pid(), WatchedEntity.LIVE + channel, ms, 0)
        did(Did.LIVE)
    }

    /** Goes on with what was just being watched here, or else begins a new line: see [WatchedEntity]. */
    private suspend fun note(profile: Long, key: String, ms: Long, done: Int) {
        val dao = user.watched()
        val now = Clock.now()
        val going = dao.going(profile, key, (now - EVENING_MS) / MINUTE_MS)?.takeIf { now - ms - it.start * MINUTE_MS - it.ms < BREAK_MS }
        if (going != null) return dao.save(going.copy(ms = going.ms + ms, done = going.done + done))
        // Zapped past.
        if (ms < MINUTE_MS && done == 0) return
        // Not before the history was last cleared: that would be cleared as well. And what another device began in the same minute stays its own.
        val cleared = this.dao.removedAt(profile, RemovedEntity.HISTORY, "") ?: 0
        var start = maxOf((now - ms) / MINUTE_MS, cleared / MINUTE_MS + 1)
        while (dao.at(profile, key, start) != null) start++
        dao.save(WatchedEntity(profile, key, start, ms, done, here = true))
    }

    /** What the active profile watched from [from] on, oldest first. */
    suspend fun watchedSince(from: Long): List<WatchedEntity> = withContext(Dispatchers.IO) { user.watched().since(pid(), from / MINUTE_MS) }

    private suspend fun <T> write(block: suspend () -> T): T = withContext(Dispatchers.IO) { writing.withLock { block() } }

    /** Nothing here changes while [block] runs: somebody else reads and writes the same tables (household/Tables.kt). */
    suspend fun alone(block: suspend () -> Unit) = write(block)

    /**
     * Finishing an episode puts the next one in "Continue watching": from the start, or where it was left
     * when it was already begun. One seen before stays seen, and comes up only for who is watching it all
     * again ([rewatch]).
     */
    private suspend fun queueNext(profile: Long, finished: EpisodeEntity, rewatch: Boolean = false) {
        val next = nextEpisode(finished.titleKey, finished.id) ?: return
        val before = dao.progress(profile, ContentIds.of(next))
        if (before?.finished == true && !rewatch) return
        val row = before?.let { if (it.finished && !it.rewatching) it.copy(positionMs = 0) else it }
        val now = Clock.after(row?.changedAt)
        dao.saveProgress((row ?: episodeRow(profile, next, 0, next.durationSecs * 1000)).copy(
            updatedAt = now, changedAt = if (row == null || row.changedAt == ProgressEntity.SUGGESTED) ProgressEntity.SUGGESTED else now,
        ))
    }

    /**
     * Ticks an episode off without playing it. The furthest one moves the series on to the episode after it;
     * an earlier one only gets its checkmark, and where the viewer is stays as it was.
     */
    suspend fun markWatched(e: EpisodeEntity) = markWatched(listOf(e))

    /** The same for several episodes of one series at once: a season, or all of it. */
    suspend fun markWatched(eps: List<EpisodeEntity>) = write {
        val key = eps.firstOrNull()?.titleKey ?: return@write
        val profile = pid()
        val rows = dao.progressOf(profile, key)
        val had = rows.associateBy { it.contentId }
        val todo = eps.filter { had[ContentIds.of(it)]?.finished != true }
        val last = todo.maxByOrNull { episodeAt(it.season, it.number) } ?: return@write
        val now = Clock.after(todo.mapNotNull { had[ContentIds.of(it)]?.changedAt }.maxOrNull())
        val later = rows.filter { it.at > episodeAt(last.season, last.number) && it.begun }
        dao.saveAllProgress(todo.map { e ->
            val before = had[ContentIds.of(e)]
            val dur = before?.durationMs?.takeIf { it > 0 } ?: (e.durationSecs * 1000)
            (before ?: episodeRow(profile, e, 0, 0)).copy(
                positionMs = dur, durationMs = dur, finished = true,
                updatedAt = later.minOfOrNull { it.updatedAt }?.coerceAtMost(before?.updatedAt ?: now) ?: now, changedAt = now, markedAt = now,
            )
        })
        if (later.isEmpty()) queueNext(profile, last)
        changed()
        did(Did.OTHER)
    }

    /** Takes the checkmark off: the episode is to be watched again, from its start. */
    suspend fun markNotWatched(e: EpisodeEntity) = markNotWatched(listOf(e))

    /** The same for several episodes of one series at once. */
    suspend fun markNotWatched(eps: List<EpisodeEntity>) = write {
        val key = eps.firstOrNull()?.titleKey ?: return@write
        val ids = eps.mapTo(HashSet()) { ContentIds.of(it) }
        val marked = dao.progressOf(pid(), key).filter { it.finished && it.contentId in ids }
        if (marked.isEmpty()) return@write
        val now = Clock.after(marked.maxOf { it.changedAt })
        dao.saveAllProgress(marked.map { it.copy(positionMs = 0, finished = false, changedAt = now, markedAt = now) })
        changed()
        did(Did.OTHER)
    }

    /**
     * Takes back what [markWatched] did to [eps]: they are again as in [before], all rows of their series from
     * before that, and so is the episode that comes next.
     */
    suspend fun putBack(eps: List<EpisodeEntity>, before: List<ProgressEntity>) = write {
        val key = eps.firstOrNull()?.titleKey ?: return@write
        val profile = pid()
        val rows = putBackRows(dao.progressOf(profile, key), before, eps.mapTo(HashSet()) { ContentIds.of(it) })
        if (rows.isEmpty()) return@write
        dao.saveAllProgress(rows)
        // Still further than at first, by what else was ticked off: the episode after that is next again.
        val after = dao.progressOf(profile, key)
        val far = furthestSeen(after)
        if (far != null && before.none { it.contentId == far.contentId && it.finished } && after.none { it.at > far.at && it.begun }) {
            catalog.episodes(key).firstOrNull { ContentIds.of(it) == far.contentId }?.let { queueNext(profile, it) }
        }
        changed()
        did(Did.OTHER)
    }

    /** The seasons of series [key], to tick off; null when its episodes could not be loaded. */
    suspend fun watchedSeasons(key: String): WatchedSeasons? = withContext(Dispatchers.IO) {
        val known = catalog.episodes(key)
        val eps = known.ifEmpty { catalog.detail(key, maxAgeMs = 0); catalog.episodes(key) }
        if (eps.isEmpty()) null else WatchedSeasons(this@Library, eps, dao.progressOf(pid(), key))
    }

    /**
     * How many episodes of [ep]'s season still come after it; 0 when it is the last (or the season is
     * too short for a countdown to mean anything).
     */
    suspend fun leftInSeason(ep: EpisodeEntity): Int = withContext(Dispatchers.IO) {
        val inSeason = catalog.episodes(ep.titleKey).filter { it.season == ep.season }
        if (inSeason.size < 3) 0 else inSeason.count { it.number > ep.number }
    }

    suspend fun nextEpisode(titleKey: String, afterId: String): EpisodeEntity? = withContext(Dispatchers.IO) {
        val eps = catalog.episodes(titleKey)
        eps.getOrNull(eps.indexOfFirst { it.id == afterId } + 1)
    }

    /**
     * After a catalog refresh: every series we are fully caught up on gets its episode list re-checked,
     * so a newly released episode shows up in "Continue watching" by itself, also when an older episode was
     * opened again since. Done for every profile. A series watched longer ago is only asked for when the provider
     * says something came in since: a show somebody finished years ago still tells about its new season.
     */
    suspend fun refreshNextUp() = withContext(Dispatchers.IO) {
        catalog.refreshWhatsNew()
        var added = false
        for (profile in profiles.ids()) added = refreshNextUp(profile) || added
        if (added) changed()
    }

    /**
     * Another device saved progress in these series: what comes next is put ready as if it was watched here, and
     * the episodes get the names they have in this catalog.
     */
    suspend fun watchedElsewhere(series: Set<TitleAt>) = withContext(Dispatchers.IO) {
        var added = false
        for ((profile, key) in series) {
            catalog.detail(key, maxAgeMs = 3600_000L) ?: continue
            val eps = catalog.episodes(key)
            write {
                for (p in dao.progressOf(profile, key)) {
                    if (p.label != null || !p.isEpisode) continue
                    val e = eps.firstOrNull { it.season == p.season && it.number == p.number } ?: continue
                    // It stays where it was, and nobody has to hear about it.
                    dao.saveProgress(p.copy(label = Texts.get(R.string.episode_line, e.season, e.number, e.name), image = p.image ?: e.image))
                    added = true
                }
            }
            added = refreshNextUp(profile, listOf(key)) || added
        }
        if (added) changed()
    }

    /** [only]: just these series, as a next episode and not as a new one. */
    private suspend fun refreshNextUp(profile: Long, only: List<String>? = null): Boolean {
        var added = false
        var asked = 0
        for ((i, key) in (only ?: dao.begun(profile).map { it.titleKey }.filter { it.startsWith("s:") }.take(FOLLOWED)).withIndex()) {
            val rows = dao.progressOf(profile, key)
            val last = furthestSeen(rows) ?: continue
            if (rows.any { !it.finished && it.at > last.at }) continue
            val title = catalog.title(key) ?: continue
            if (only != null || i < ALWAYS_ASKED || asked < ALWAYS_ASKED && mayHaveMore(title.addedTs, title.detailAt, System.currentTimeMillis())) {
                if (i >= ALWAYS_ASKED) asked++
                catalog.detail(key, maxAgeMs = 3600_000L)
            }
            val eps = catalog.episodes(key)
            val next = eps.firstOrNull { episodeAt(it.season, it.number) > last.at } ?: continue
            write {
                if (dao.progress(profile, ContentIds.of(next)) != null) return@write
                dao.saveProgress(episodeRow(profile, next, 0, next.durationSecs * 1000).copy(
                    label = if (only != null) Texts.get(R.string.episode_line, next.season, next.number, next.name)
                        else if (next.season > (last.season ?: 0)) Texts.get(R.string.new_season_n, next.season)
                        else Texts.get(R.string.new_episode, next.season, next.number),
                    updatedAt = if (only != null) last.updatedAt else Clock.now(),
                    changedAt = ProgressEntity.SUGGESTED,
                ))
                added = true
            }
        }
        return added
    }

    /** The series the episode calendar follows for [profile]: watched in the last half year, or on My List; not one with a thumbs down. */
    suspend fun calendarSeries(profile: Long? = null): List<String> = withContext(Dispatchers.IO) {
        val of = profile ?: pid()
        val since = System.currentTimeMillis() - 183 * 86_400_000L
        val watched = dao.begun(of).filter { it.titleKey.startsWith("s:") && it.lastAt > since }.map { it.titleKey }
        (watched + dao.myList(of).filter { it.startsWith("s:") }).distinct().take(60).filter { dao.rating(of, it)?.liked != false }
    }

    /** How far the active profile is in series [key]: an episode at or before this place ([episodeAt]) was seen; 0 = none. */
    suspend fun seenUpTo(key: String): Long = withContext(Dispatchers.IO) { furthestSeen(dao.progressOf(pid(), key))?.at ?: 0L }

    /** One tile per title: the film, or the episode of a series, the viewer is in the middle of ([inProgress]). */
    suspend fun continueWatching(): List<Card> = withContext(Dispatchers.IO) {
        val rows = current(30)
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
                label = p.label ?: remaining(p), wideImage = wideOf(p, c, still),
            )
        }
    }

    private fun remaining(p: ProgressEntity): String? {
        val left = (p.durationMs - p.positionMs) / 60_000
        return if (p.durationMs > 0 && left > 0) Texts.get(R.string.min_left_short, nl.boschtv.tv.ui.duration(left * 60)) else null
    }

    suspend fun rawContinue(limit: Int): List<ProgressEntity> = withContext(Dispatchers.IO) {
        current(limit)
    }

    private suspend fun current(limit: Int): List<ProgressEntity> {
        val profile = pid()
        val rows = dao.recentProgress(profile, 200).groupBy { it.titleKey }.values.mapNotNull { inProgress(it) }
        return shown(rows).sortedByDescending { it.updatedAt }.take(limit)
    }

    /**
     * Where "Play" on a series should start: the episode in progress, else the one after the furthest seen.
     * All seen: the one after the last watched, for who is watching it all again.
     */
    suspend fun resumePoint(titleKey: String): Pair<EpisodeEntity, Long>? = withContext(Dispatchers.IO) {
        val eps = catalog.episodes(titleKey)
        if (eps.isEmpty()) return@withContext null
        val rows = dao.progressOf(pid(), titleKey)
        // The history knows an episode by season and number; which video that is comes from the current catalog.
        val current = inProgress(rows)
        val lastDone = furthestSeen(rows)?.takeIf { far -> eps.any { episodeAt(it.season, it.number) > far.at } }
            ?: lastSeen(rows)
        resumeEpisode(eps, current?.season, current?.number, lastDone?.season, lastDone?.number)
            .let { (e, isCurrent) -> e to if (isCurrent) current!!.positionMs else 0L }
    }

    /** The last episode of a series that is seen to its end ([seenAll]), where its page opens; null while there is something to go on with. */
    suspend fun seenAllOf(titleKey: String): EpisodeEntity? = withContext(Dispatchers.IO) { seenAll(catalog.episodes(titleKey), dao.progressOf(pid(), titleKey)) }

    /**
     * Out of "Continue watching" only: what was watched stays watched, and the place in the episode or film
     * is kept for when it is played again from its page.
     */
    suspend fun removeFromContinue(titleKey: String) = write {
        dao.hide(HiddenEntity(pid(), titleKey, Clock.now())); changed()
        did(Did.OTHER)
    }

    /** The titles taken out of "Continue watching" and not watched since. */
    suspend fun takenOutOfContinue(): Set<String> = withContext(Dispatchers.IO) {
        val hidden = dao.hidden(pid()).associate { it.titleKey to it.at }
        hidden.keys - hidden.keys.flatMap { shownInContinue(dao.progressOf(pid(), it), hidden) }.map { it.titleKey }.toSet()
    }

    /** Leaves out the titles taken out of "Continue watching", unless watched (or given a new episode) since. */
    private suspend fun shown(rows: List<ProgressEntity>): List<ProgressEntity> =
        freshInContinue(shownInContinue(rows, dao.hidden(pid()).associate { it.titleKey to it.at }), Clock.now())

    suspend fun clearHistory() = write {
        val profile = pid()
        noteRemoved(profile, RemovedEntity.HISTORY)
        dao.clearAllProgress(profile); dao.clearHidden(profile); user.watched().clear(profile); changed()
        did(Did.OTHER)
    }

    /** Remembers that something was taken away (see [RemovedEntity]), which was put there at [before]. */
    private suspend fun noteRemoved(profile: Long, kind: String, what: String = "", before: Long? = null) =
        dao.noteRemoved(RemovedEntity(profile, kind, what, Clock.after(before)))

    suspend fun inList(key: String) = withContext(Dispatchers.IO) { dao.inList(pid(), key) }
    suspend fun toggleList(key: String): Boolean = write {
        val profile = pid()
        val now = !dao.inList(profile, key)
        if (now) {
            dao.addToList(MyListEntity(profile, key, Clock.after(dao.removedAt(profile, RemovedEntity.LIST, key))))
            dao.forgetRemoved(profile, RemovedEntity.LIST, key)
        } else {
            noteRemoved(profile, RemovedEntity.LIST, key, dao.addedAt(profile, key))
            dao.removeFromList(profile, key)
        }
        changed(); did(Did.OTHER)
        now
    }
    suspend fun myList(): List<Card> = withContext(Dispatchers.IO) {
        val keys = dao.myList(pid())
        val cards = catalog.byKeys(keys)
        keys.mapNotNull { cards[it] }
    }

    suspend fun rating(key: String): Boolean? = withContext(Dispatchers.IO) { dao.rating(pid(), key)?.liked }
    suspend fun rate(key: String, liked: Boolean?) = write {
        val profile = pid()
        val before = dao.rating(profile, key)?.at
        if (liked == null) {
            noteRemoved(profile, RemovedEntity.RATING, key, before)
            dao.unrate(profile, key)
        } else {
            dao.rate(RatingEntity(profile, key, liked, Clock.after(before ?: dao.removedAt(profile, RemovedEntity.RATING, key))))
            dao.forgetRemoved(profile, RemovedEntity.RATING, key)
        }
        changed()
        did(Did.OTHER)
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

    /**
     * Stars or unstars a channel with all its copies: whichever copy a favourite was made on (the HD one
     * before channels were shown once), it goes. A new star is kept by the name of [copies]' first.
     */
    suspend fun toggleFavorite(copies: List<ChannelEntity>) = write {
        val profile = pid()
        val ids = copies.mapTo(HashSet()) { it.id }
        val starred = found(dao.favorites(profile)).filter { (_, list) -> list.any { it.id in ids } }.keys
        if (starred.isNotEmpty()) starred.forEach { unstar(profile, it) }
        else copies.firstOrNull { it.search.isNotBlank() }?.let { ch ->
            star(profile, ch)
        }
        did(Did.OTHER)
    }

    private suspend fun star(profile: Long, ch: ChannelEntity) {
        dao.addFavorite(FavoriteEntity(profile, ch.search, ch.epgId?.takeIf { it.isNotBlank() }, Clock.after(dao.removedAt(profile, RemovedEntity.FAVORITE, ch.search))))
        dao.forgetRemoved(profile, RemovedEntity.FAVORITE, ch.search)
    }

    private suspend fun unstar(profile: Long, f: FavoriteEntity) {
        noteRemoved(profile, RemovedEntity.FAVORITE, f.channel, f.addedAt)
        dao.removeFavorite(profile, f.channel)
    }

    suspend fun toggleFavorite(ch: ChannelEntity) = write {
        val profile = pid()
        val starred = found(dao.favorites(profile)).entries.firstOrNull { (_, list) -> list.any { it.id == ch.id } }?.key
        if (starred != null) unstar(profile, starred)
        else if (ch.search.isNotBlank()) star(profile, ch)
        did(Did.OTHER)
    }

    /** Titles never to suggest: anything this profile started or finished, and every thumbs down. */
    suspend fun hidden(): Set<String> = withContext(Dispatchers.IO) {
        val profile = pid()
        val keys = dao.begun(profile).mapTo(HashSet()) { it.titleKey }
        dao.ratings(profile).forEach { if (!it.liked) keys += it.titleKey }
        keys
    }

    suspend fun taste(): Taste = withContext(Dispatchers.IO) {
        val now = System.currentTimeMillis()
        val profile = pid()
        val zone = java.time.ZoneId.systemDefault()
        // Per title: how much it was liked ([engagement]), when it was last watched, and whether it was finished.
        val byTitle = LinkedHashMap<String, MutableList<ProgressEntity>>()
        val begun = dao.begun(profile).mapTo(LinkedHashSet()) { it.titleKey }
        for (p in dao.recentProgress(profile, 300)) if (p.titleKey in begun) byTitle.getOrPut(p.titleKey) { ArrayList() } += p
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
            watched = begun,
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
            lately = byTitle.keys.filter { (weight[it] ?: 0f) > 0f && now - (lastAt[it] ?: 0L) < 30 * 86_400_000L }.toSet(),
        )
    }
}

/** A film by its picture of now: the one kept when it was played is wrong once the film turns out to be another. */
internal fun wideOf(p: ProgressEntity, c: Card, still: String?): String? = if (p.isEpisode) still ?: p.image ?: c.backdrop else c.backdrop ?: p.image

val Card.kindLabel get() = nl.boschtv.tv.ui.Texts.get(if (SeriesList.idOf(key) != null) nl.boschtv.tv.R.string.kind_film_series else if (kind == KIND_MOVIE) nl.boschtv.tv.R.string.kind_movie else nl.boschtv.tv.R.string.kind_series)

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
    fun EpisodeEntity.at() = episodeAt(this.season, this.number)
    if (season != null && number != null) {
        eps.firstOrNull { it.season == season && it.number == number }?.let { return it to true }
        eps.firstOrNull { it.at() > season.toLong() * 100_000 + number }?.let { return it to false }
    }
    if (doneSeason != null && doneNumber != null) {
        eps.firstOrNull { it.at() > doneSeason.toLong() * 100_000 + doneNumber }?.let { return it to false }
    }
    return eps.first() to false
}

/** An episode's place in the order of its series. */
internal fun episodeAt(season: Int, number: Int): Long = season * 100_000L + number
private val ProgressEntity.at: Long get() = episodeAt(season ?: 0, number ?: 0)

/** Watched, or a part of it; not one only put ready to go on with. */
internal val ProgressEntity.begun: Boolean get() = finished || positionMs > 0

/** This many series are asked for new episodes after every refresh, and as many of those watched longer ago. */
private const val ALWAYS_ASKED = 40
private const val FOLLOWED = 400

/**
 * Something may have come in for a series since its episodes were asked for at [detailAt] (ms): the provider says
 * when that was ([addedTs], seconds), or says nothing (0), and then it is asked once a week.
 */
internal fun mayHaveMore(addedTs: Long, detailAt: Long, now: Long): Boolean =
    if (addedTs > 0) addedTs * 1000 > detailAt else now - detailAt > 7 * 86_400_000L

/**
 * What to save so that the episodes [ids] are again as in [before], given the [rows] there are now. One that had no
 * row keeps an empty one: other devices know of the checkmark, and have to hear that it is gone. The next episode that
 * was put ready meanwhile is no longer next.
 */
internal fun putBackRows(rows: List<ProgressEntity>, before: List<ProgressEntity>, ids: Set<String>): List<ProgressEntity> {
    val had = before.associateBy { it.contentId }
    val now = Clock.after(rows.maxOfOrNull { it.changedAt })
    return rows.mapNotNull { r ->
        val old = had[r.contentId]
        when {
            r.contentId !in ids -> r.copy(updatedAt = 0).takeIf { old == null && !r.begun && r.updatedAt > 0 }
            old == null -> r.copy(positionMs = 0, finished = false, updatedAt = 0, changedAt = now, markedAt = now).takeIf { r.begun || r.updatedAt > 0 }
            else -> old.copy(changedAt = now, markedAt = now).takeIf { it.copy(changedAt = r.changedAt, markedAt = r.markedAt) != r }
        }
    }
}

/** Of the [rows] of one series: the episode furthest in it that was seen to the end. */
internal fun furthestSeen(rows: List<ProgressEntity>): ProgressEntity? = rows.filter { it.finished }.maxByOrNull { it.at }

/** The episode seen to the end most lately; ticked off at the same moment, the furthest of those. */
private fun lastSeen(rows: List<ProgressEntity>): ProgressEntity? =
    rows.filter { it.finished }.maxWithOrNull(compareBy<ProgressEntity> { it.updatedAt }.thenBy { it.at })

/**
 * The last of [eps] when the viewer has seen them all and is not watching any of it again; else null. There is
 * nothing to go on with then, and that is not the same as being at the first episode.
 */
internal fun seenAll(eps: List<EpisodeEntity>, rows: List<ProgressEntity>): EpisodeEntity? {
    if (inProgress(rows) != null) return null
    val last = lastSeen(rows) ?: return null
    return eps.lastOrNull()?.takeIf { episodeAt(it.season, it.number) <= last.at }
}

/** Far enough to count as seen: the credits. */
private fun atEnd(positionMs: Long, durationMs: Long): Boolean =
    durationMs > 0 && (positionMs >= durationMs * 0.93 || durationMs - positionMs < 120_000 && durationMs > 600_000)

/** Opened, but left within five minutes (or a quarter, of something short). */
private fun glimpsed(positionMs: Long, durationMs: Long): Boolean =
    positionMs > 0 && positionMs < if (durationMs > 0) minOf(durationMs / 4, 300_000L) else 300_000L

/** Seen before, and being watched again: it keeps its checkmark, and its place is somewhere before the end. */
internal val ProgressEntity.rewatching: Boolean get() = finished && durationMs > 0 && !atEnd(positionMs, durationMs)

/** Where playing it goes on; what was seen to the end starts over. */
internal val ProgressEntity.resumeMs: Long get() = if (finished && !rewatching) 0 else positionMs

/**
 * What the viewer is in the middle of, from all the [rows] of one title; null when that is nothing.
 *
 * A series goes on after the furthest episode seen. An episode from before that point (or that one itself, being
 * watched again) counts only when it was watched since, and for more than a look: opening an old episode for a
 * moment does not move the viewer back there. Watching on from there does, as then the episode before it was seen
 * since as well.
 */
internal fun inProgress(rows: List<ProgressEntity>): ProgressEntity? {
    // Every checkmark taken off again: as if it was never watched.
    if (rows.none { it.begun }) return null
    val far = furthestSeen(rows)
    fun ahead(p: ProgressEntity) = far == null || p.at > far.at
    val open = rows.filter {
        if (it.finished) it.rewatching && it.updatedAt >= far!!.updatedAt else ahead(it) || it.updatedAt > far!!.updatedAt
    }
    fun meant(p: ProgressEntity): Boolean {
        if (p.finished || !glimpsed(p.positionMs, p.durationMs)) return true
        val previous = rows.filter { it.at < p.at }.maxByOrNull { it.at } ?: return false
        return previous.finished && previous.updatedAt >= far!!.updatedAt
    }
    val latest = open.filter { meant(it) }.maxByOrNull { it.updatedAt }
        ?: open.filter { ahead(it) }.maxByOrNull { it.updatedAt }
        ?: return null
    // Several still to begin (checkmarks taken off by hand): the first of them.
    if (latest.positionMs > 0 || !ahead(latest)) return latest
    return open.filter { it.positionMs == 0L && ahead(it) }.minByOrNull { it.at } ?: latest
}

/** Untouched for three months: no longer something you are in the middle of. */
internal const val CONTINUE_MAX_AGE_MS = 90L * 24 * 3600 * 1000

internal fun freshInContinue(rows: List<ProgressEntity>, now: Long): List<ProgressEntity> =
    rows.filter { now - it.updatedAt < CONTINUE_MAX_AGE_MS }

/** [rows] without the titles in [hidden] (title → when it was taken out), unless watched again after that. */
internal fun shownInContinue(rows: List<ProgressEntity>, hidden: Map<String, Long>): List<ProgressEntity> =
    if (hidden.isEmpty()) rows else rows.filter { p -> hidden[p.titleKey]?.let { p.updatedAt > it } ?: true }
