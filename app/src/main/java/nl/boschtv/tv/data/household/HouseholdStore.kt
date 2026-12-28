package nl.boschtv.tv.data.household

import nl.boschtv.tv.data.db.HouseholdDatabase
import nl.boschtv.tv.data.db.MetaEntity
import nl.boschtv.tv.data.db.SharedItemEntity

/** A login this device linked, to follow a changed password. */
data class Linked(val host: String, val username: String, val code: String)

/** This device's place in the household. */
data class Me(
    override val device: String,
    override val secret: String,
    /** The household key: opens everything. Never sent. */
    val household: String,
    /** How far the server's changes were read. */
    val after: String = "",
    val syncedAt: Long = 0,
    /** Came into a household that was there already, and has not had everything of it yet. */
    val joining: Boolean,
    val linked: List<Linked>,
) : Member {
    /** Holds keys: never in a log. */
    override fun toString() = "Me($device)"
}

/** What this device remembers about the household. Each of these happens entirely or not at all. */
interface HouseholdStore {
    suspend fun me(): Me?
    suspend fun items(): List<Reconciler.Known>

    /** The codes of logins, which take long to work out. */
    suspend fun codes(): Map<String, String>
    suspend fun saveCode(name: String, code: String)

    /** In a household: nothing of it is known yet. */
    suspend fun begin(me: Me)
    suspend fun end()
    suspend fun save(me: Me?, items: List<Reconciler.Known> = emptyList(), gone: List<String> = emptyList())
}

class RoomHouseholdStore(private val db: HouseholdDatabase) : HouseholdStore {
    private val dao get() = db.items()

    override suspend fun me(): Me? = dao.meta(ME)?.let(::read)

    override suspend fun items(): List<Reconciler.Known> = dao.all().map { Reconciler.Known(it.id, it.rev, it.item?.let(::unpacked), it.newer) }

    override suspend fun codes(): Map<String, String> = dao.metaLike("$LOGIN%").associate { it.key.removePrefix(LOGIN) to it.value }

    override suspend fun saveCode(name: String, code: String) = dao.save(MetaEntity(LOGIN + name, code))

    override suspend fun begin(me: Me) = dao.begin(MetaEntity(ME, written(me)))

    override suspend fun end() = dao.end(ME)

    override suspend fun save(me: Me?, items: List<Reconciler.Known>, gone: List<String>) =
        dao.change(me?.let { MetaEntity(ME, written(it)) }, items.map { SharedItemEntity(it.id, it.rev, it.item?.let(::packed), it.newer) }, gone)

    private companion object {
        const val ME = "me"
        const val LOGIN = "login:"

        fun written(m: Me): String = json(
            mapOf(
                "device" to m.device, "secret" to m.secret, "household" to m.household, "after" to m.after, "syncedAt" to m.syncedAt, "joining" to m.joining,
                "linked" to m.linked.map { listOf(it.host, it.username, it.code) },
            ),
        )

        fun read(text: String): Me {
            val o = parseJson(text) as Map<*, *>
            return Me(
                o["device"] as String, o["secret"] as String, o["household"] as String, o["after"] as String, (o["syncedAt"] as Double).toLong(), o["joining"] == true,
                (o["linked"] as List<*>).map { it as List<*>; Linked(it[0] as String, it[1] as String, it[2] as String) },
            )
        }
    }
}
