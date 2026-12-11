package nl.boschtv.tv.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.withContext
import nl.boschtv.tv.data.db.Airing
import nl.boschtv.tv.data.db.LiveHistoryEntity
import nl.boschtv.tv.data.db.LiveSavedEntity
import nl.boschtv.tv.data.db.ProgrammeEntity
import nl.boschtv.tv.data.db.ReminderEntity
import nl.boschtv.tv.data.db.UserDatabase

/** A programme with its channel, from the guide of one channel: the form the Live TV page's actions take. */
fun ProgrammeEntity.on(ch: LiveChannel) = Airing(
    ch.main.id, ch.name, ch.logo, ch.family, start, stop, title, description, subtitle, categories, genres, episode, image, year,
)

/**
 * What a profile keeps from live TV: programmes to watch later, shows it follows, reminders, and what
 * it watched (for "Continue watching" and "Your shows"). Kept in the [UserDatabase], by channel name and
 * programme title, so it survives updates, logging out and another provider.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class LiveLibrary(private val user: UserDatabase, private val profiles: Profiles) {
    private val dao get() = user.live()
    /** Changes whenever something is saved, followed or reminded: screens showing it read again. */
    val version = MutableStateFlow(0)
    fun changed() { version.value++ }

    private suspend fun pid() = profiles.id()

    val saved: Flow<List<LiveSavedEntity>> = profiles.active.filterNotNull().flatMapLatest { dao.observeSaved(it.id) }
    val reminders: Flow<List<ReminderEntity>> = profiles.active.filterNotNull().flatMapLatest { dao.observeReminders(it.id) }

    /** Saved to watch later ([LiveSavedEntity.start] > 0), and followed shows ([LiveSavedEntity.start] 0). */
    suspend fun savedNow(): List<LiveSavedEntity> = withContext(Dispatchers.IO) { dao.saved(pid()) }

    fun isLater(saved: List<LiveSavedEntity>, a: Airing) = saved.any { it.start == a.start && it.family == a.family && it.title == a.title }
    fun isFollowed(saved: List<LiveSavedEntity>, title: String) = saved.any { it.start == 0L && it.title.equals(title, ignoreCase = true) }

    suspend fun toggleLater(a: Airing) = withContext(Dispatchers.IO) {
        val p = pid()
        if (isLater(dao.saved(p), a)) dao.unsave(p, a.family, a.start, a.title)
        else dao.save(LiveSavedEntity(p, a.family, a.start, a.title, a.stop, a.channelName, a.subtitle, a.description, a.image, System.currentTimeMillis()))
        version.value++
    }

    suspend fun toggleFollow(a: Airing) = withContext(Dispatchers.IO) {
        val p = pid()
        val had = dao.saved(p).filter { it.start == 0L && it.title.equals(a.title, ignoreCase = true) }
        if (had.isNotEmpty()) had.forEach { dao.unsave(p, it.family, 0, it.title) }
        else dao.save(LiveSavedEntity(p, "", 0, a.title, 0, a.channelName, null, a.description, a.image, System.currentTimeMillis()))
        version.value++
    }

    suspend fun toggleReminder(a: Airing): Boolean = withContext(Dispatchers.IO) {
        val p = pid()
        val on = dao.allReminders().any { it.profileId == p && it.family == a.family && it.start == a.start }
        if (on) dao.unremind(p, a.family, a.start) else dao.remind(ReminderEntity(p, a.family, a.start, a.title, a.channelName))
        version.value++
        !on
    }

    suspend fun reminded(): List<ReminderEntity> = withContext(Dispatchers.IO) { val p = pid(); dao.allReminders().filter { it.profileId == p } }

    /** Reminders of every profile that start within [withinMs] (or started a moment ago): to bring up now. */
    suspend fun dueReminders(withinMs: Long): List<ReminderEntity> = withContext(Dispatchers.IO) {
        val now = System.currentTimeMillis()
        dao.pruneReminders(now - 10 * 60_000L)
        dao.allReminders().filter { it.start - now in -5 * 60_000L..withinMs }
    }

    /** A reminder switched off from the list of notifications, switched on again. */
    suspend fun restoreReminder(r: ReminderEntity) = withContext(Dispatchers.IO) { dao.remind(r); version.value++ }

    suspend fun dismissReminder(r: ReminderEntity) = withContext(Dispatchers.IO) { dao.unremind(r.profileId, r.family, r.start); version.value++ }

    /** The channels watched last, each once, most recent first. */
    suspend fun recentChannels(limit: Int = 12): List<LiveHistoryEntity> = withContext(Dispatchers.IO) {
        dao.pruneHistory(System.currentTimeMillis() - 60 * 86_400_000L)
        dao.recent(pid(), 200).distinctBy { it.family }.take(limit)
    }

    /** How long each channel was watched over the last weeks: what "popular" means for this profile. */
    suspend fun channelMinutes(days: Int = 30): Map<String, Long> = withContext(Dispatchers.IO) {
        dao.since(pid(), System.currentTimeMillis() - days * 86_400_000L).groupBy { it.family }.mapValues { (_, l) -> l.sumOf { it.watchedMs } / 60_000 }
    }

    /**
     * Programmes this profile watched for a while in the last weeks, by title: a series watched this week is
     * likely wanted next week. The news and other daily fare are left to the caller to leave out.
     */
    suspend fun watchedTitles(days: Int = 21, minMinutes: Int = 10): List<String> = withContext(Dispatchers.IO) {
        dao.since(pid(), System.currentTimeMillis() - days * 86_400_000L)
            .filter { it.title != null && it.start > 0 }
            .groupBy { it.title!! }
            .filter { (_, l) -> l.sumOf { it.watchedMs } >= minMinutes * 60_000L }
            .entries.sortedByDescending { (_, l) -> l.maxOf { it.updatedAt } }
            .map { it.key }
    }

    suspend fun forgetChannel(family: String) = withContext(Dispatchers.IO) { dao.forget(pid(), family); version.value++ }

    suspend fun prune() = withContext(Dispatchers.IO) {
        // Saved programmes the archive no longer holds go after a week past their end.
        dao.pruneSaved(System.currentTimeMillis() - 8 * 86_400_000L)
    }
}
