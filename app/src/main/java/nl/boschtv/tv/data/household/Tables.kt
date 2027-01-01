package nl.boschtv.tv.data.household

import androidx.room.withTransaction
import nl.boschtv.tv.data.db.FavoriteEntity
import nl.boschtv.tv.data.db.HiddenEntity
import nl.boschtv.tv.data.db.MyListEntity
import nl.boschtv.tv.data.db.ProfileEntity
import nl.boschtv.tv.data.db.ProgressEntity
import nl.boschtv.tv.data.db.RatingEntity
import nl.boschtv.tv.data.db.RemovedEntity
import nl.boschtv.tv.data.db.UserDatabase
import nl.boschtv.tv.data.db.WatchedEntity

/** The rows of one table in memory, which knows what was changed about them. */
class Table<K : Any, R : Any>(rows: List<R>, private val key: (R) -> K, private val group: ((R) -> Any)? = null) {
    private val before = rows.associateBy(key)
    private val now = LinkedHashMap(before)
    private val touched = LinkedHashSet<K>()
    private val groups = HashMap<Any, LinkedHashMap<K, R>>()

    init {
        for ((k, r) in now) into(k, r)
    }

    private fun into(k: K, r: R) {
        group?.let { groups.getOrPut(it(r), ::LinkedHashMap)[k] = r }
    }

    val size get() = now.size
    val all: List<R> get() = now.values.toList()
    operator fun get(k: K): R? = now[k]
    fun of(group: Any): List<R> = groups[group]?.values?.toList().orEmpty()

    fun put(r: R) {
        val k = key(r)
        if (now[k] == r) return
        remove(k)
        now[k] = r
        into(k, r)
        touched += k
    }

    /** False when it was not there. */
    fun remove(k: K): Boolean {
        val r = now.remove(k) ?: return false
        group?.let { groups[it(r)]?.remove(k) }
        touched += k
        return true
    }

    inline fun removeIf(test: (R) -> Boolean) = all.filter(test).forEach { remove(keyOf(it)) }
    fun keyOf(r: R): K = key(r)

    val saved: List<R> get() = touched.mapNotNull { k -> now[k]?.takeIf { it != before[k] } }
    val gone: List<R> get() = touched.mapNotNull { k -> before[k]?.takeIf { k !in now } }
}

data class TitleAt(val profile: Long, val key: String)
data class SatAt(val profile: Long, val key: String, val start: Long)
data class NotedAt(val profile: Long, val kind: String, val what: String)

/** Everything the people on this TV made that a household shares, of all profiles. */
class Tables(
    profiles: List<ProfileEntity>, progress: List<ProgressEntity>, list: List<MyListEntity>, ratings: List<RatingEntity>,
    favorites: List<FavoriteEntity>, hidden: List<HiddenEntity>, removed: List<RemovedEntity>, watched: List<WatchedEntity>, lastProfileId: Long,
) {
    val profiles = Table(profiles, ProfileEntity::id)

    /** By profile and content id. */
    val progress = Table(progress, { TitleAt(it.profileId, it.contentId) }, { TitleAt(it.profileId, it.titleKey) })
    val list = Table(list, { TitleAt(it.profileId, it.titleKey) })
    val ratings = Table(ratings, { TitleAt(it.profileId, it.titleKey) })

    /** By profile and channel. */
    val favorites = Table(favorites, { TitleAt(it.profileId, it.channel) }, { it.profileId })
    val hidden = Table(hidden, { TitleAt(it.profileId, it.titleKey) })
    val removed = Table(removed, { NotedAt(it.profileId, it.kind, it.what) }, { it.profileId to it.kind })
    val watched = Table(watched, { SatAt(it.profileId, it.titleKey, it.start) }, { it.profileId })

    private var lastId = maxOf(lastProfileId, profiles.maxOfOrNull { it.id } ?: 0)

    /** Never one that was used before: rows of a profile that is gone may still be around. */
    fun nextProfileId(): Long = ++lastId

    /** Nothing in it but profiles. */
    val nothing get() = progress.size + list.size + ratings.size + favorites.size + hidden.size + removed.size + watched.size == 0
}

interface TablesStore {
    /** Everything as it is now, for [block] to look at and change; nobody else can change it meanwhile. */
    suspend fun <T> alone(block: (Tables) -> T): T
}

/** [locked]: keeps the app's own reading-then-writing out (Library). */
class RoomTables(private val db: UserDatabase, private val locked: suspend (suspend () -> Unit) -> Unit) : TablesStore {
    override suspend fun <T> alone(block: (Tables) -> T): T {
        var result: Result<T>? = null
        locked { result = Result.success(db.withTransaction { change(block) }) }
        return result!!.getOrThrow()
    }

    private suspend fun <T> change(block: (Tables) -> T): T {
        val dao = db.household()
        val t = Tables(
            dao.profiles(), dao.progress(), dao.list(), dao.ratings(), dao.favorites(), dao.hidden(), dao.removed(), dao.watched(), dao.lastProfileId() ?: 0,
        )
        val result = block(t)
        dao.removeProfiles(t.profiles.gone); dao.saveProfiles(t.profiles.saved)
        dao.removeProgress(t.progress.gone); dao.saveProgress(t.progress.saved)
        dao.removeList(t.list.gone); dao.saveList(t.list.saved)
        dao.removeRatings(t.ratings.gone); dao.saveRatings(t.ratings.saved)
        dao.removeFavorites(t.favorites.gone); dao.saveFavorites(t.favorites.saved)
        dao.removeHidden(t.hidden.gone); dao.saveHidden(t.hidden.saved)
        dao.removeRemoved(t.removed.gone); dao.saveRemoved(t.removed.saved)
        dao.removeWatched(t.watched.gone); dao.saveWatched(t.watched.saved)
        return result
    }
}
