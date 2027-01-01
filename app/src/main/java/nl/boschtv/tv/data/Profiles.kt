package nl.boschtv.tv.data

import androidx.room.withTransaction
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import nl.boschtv.tv.R
import nl.boschtv.tv.data.db.RemovedEntity
import nl.boschtv.tv.data.db.UserDatabase
import nl.boschtv.tv.data.db.ProfileEntity
import nl.boschtv.tv.ui.Avatars
import nl.boschtv.tv.ui.Texts

/** The people on this TV, and which of them is watching. There is always at least one. */
class Profiles(private val db: UserDatabase, private val prefs: Prefs, scope: CoroutineScope) {
    private val dao get() = db.profiles()

    /** Told that a profile was made, changed or removed here, to pass it on to the household's other devices. */
    var did: () -> Unit = {}

    /** Every profile in the order they were put in, or else were made; null until the database has answered. */
    val all: StateFlow<List<ProfileEntity>?> = dao.observe().stateIn(scope, SharingStarted.Eagerly, null)

    /** The one watching: the chosen profile, or the oldest one when that was never chosen or is gone (so another order never changes who is watching). */
    val active: StateFlow<ProfileEntity?> = combine(dao.observe(), prefs.profile) { list, id -> watching(list, id) }
        .stateIn(scope, SharingStarted.Eagerly, null)

    init {
        // Profile 1 is the one the data from before profiles belongs to (see the 5 → 6 migration).
        scope.launch(Dispatchers.IO) {
            if (dao.count() == 0) runCatching { dao.insert(ProfileEntity(id = 1, name = Texts.get(R.string.profile_default), avatar = Avatars.emoji[0], color = 0)) }
        }
    }

    /** The active profile's id; waits for the database on a cold start. */
    suspend fun id(): Long = active.filterNotNull().first().id

    suspend fun ids(): List<Long> = withContext(Dispatchers.IO) { dao.ids() }

    suspend fun select(id: Long) = prefs.saveProfile(id)

    /** Saves [p] (a new one when its id is 0) and returns its id. */
    suspend fun save(p: ProfileEntity): Long = withContext(Dispatchers.IO) {
        val clean = p.copy(name = p.name.trim().take(MAX_NAME), changedAt = Clock.after(p.changedAt))
        (if (clean.id == 0L) dao.insert(clean) else { dao.update(clean); clean.id }).also { did() }
    }

    /** Puts a profile at [place] among the others, 1 being the first. The rest keeps its order, on every device of the household. */
    suspend fun move(id: Long, place: Int) = withContext(Dispatchers.IO) {
        db.withTransaction {
            val list = dao.inOrder()
            // One time for all of them: of two orders made on two devices, the last one counts as a whole.
            val at = Clock.after(list.maxOfOrNull { it.placedAt } ?: 0)
            moved(list, id, place).forEachIndexed { i, p -> dao.update(p.copy(place = i + 1, placedAt = at)) }
        }
        did()
    }

    /** Removes a profile and everything it watched, saved and rated. The last profile cannot go. */
    suspend fun delete(id: Long) = withContext(Dispatchers.IO) {
        if (dao.count() <= 1) return@withContext
        db.withTransaction {
            val lib = db.library()
            dao.syncId(id)?.let { lib.noteRemoved(RemovedEntity(0, RemovedEntity.PROFILE, it, Clock.now())) }
            lib.clearRemoved(id)
            lib.clearAllProgress(id); lib.clearHidden(id); lib.clearList(id); lib.clearRatings(id); lib.clearFavorites(id)
            db.watched().clear(id)
            dao.delete(id)
        }
        did()
    }

    companion object {
        const val MAX = 8
        const val MAX_NAME = 20

        /** The profile [id] of [list], or else the one made first, wherever it stands in the list. */
        fun watching(list: List<ProfileEntity>, id: Long?): ProfileEntity? =
            list.firstOrNull { it.id == id } ?: list.minWithOrNull(compareBy({ it.createdAt }, { it.id }))

        /** [list] with the profile [id] at [place], 1 being the first. */
        fun moved(list: List<ProfileEntity>, id: Long, place: Int): List<ProfileEntity> {
            val me = list.firstOrNull { it.id == id } ?: return list
            val rest = list - me
            val at = (place - 1).coerceIn(0, rest.size)
            return rest.take(at) + me + rest.drop(at)
        }

        /** [list] in the order of [ids]; a profile that is not in there (just made on another device) comes last. */
        fun arranged(list: List<ProfileEntity>, ids: List<Long>): List<ProfileEntity> =
            ids.mapNotNull { id -> list.firstOrNull { it.id == id } } + list.filter { it.id !in ids }
    }
}
