package nl.boschtv.tv.data.household

import nl.boschtv.tv.data.db.HouseholdDatabase
import nl.boschtv.tv.data.db.MetaEntity
import nl.boschtv.tv.data.db.SharedItemEntity

/** A login this device linked, to follow a changed password. [open]: with the key others come in with. */
data class Linked(val host: String, val username: String, val code: String, val open: Boolean)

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
    /** The newest format the app could read when it was last open: see Household.open. */
    val reads: Int = READS,
) : Member {
    /** Holds keys: never in a log. */
    override fun toString() = "Me($device)"
}

/** What this device remembers about the household. Each of these happens entirely or not at all. */
interface HouseholdStore {
    suspend fun me(): Me?
    suspend fun items(): List<Reconciler.Known>

    /** The keys of logins, which take long to work out. */
    suspend fun logins(): Map<String, LoginKeys>
    suspend fun saveLogin(name: String, keys: LoginKeys)

    /** In a household: nothing of it is known yet. */
    suspend fun begin(me: Me)
    suspend fun end()
    suspend fun save(me: Me?, items: List<Reconciler.Known> = emptyList(), gone: List<String> = emptyList())
}

class RoomHouseholdStore(private val db: HouseholdDatabase) : HouseholdStore {
    private val dao get() = db.items()

    override suspend fun me(): Me? = dao.meta(ME)?.let(::read)

    override suspend fun items(): List<Reconciler.Known> = dao.all().map { Reconciler.Known(it.id, it.rev, it.item?.let(::unpacked), it.newer) }

    override suspend fun logins(): Map<String, LoginKeys> = buildMap {
        for (it in dao.metaLike("$LOGIN%")) {
            // Kept by an app of before 2.44: only the code, so that one is worked out again.
            val key = fromBase64(it.value.substringAfter(' ', "")).takeIf { k -> k?.size == 32 } ?: continue
            put(it.key.removePrefix(LOGIN), LoginKeys(it.value.substringBefore(' '), key))
        }
    }

    override suspend fun saveLogin(name: String, keys: LoginKeys) = dao.save(MetaEntity(LOGIN + name, "${keys.code} ${toBase64(keys.key)}"))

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
                "linked" to m.linked.map { listOf(it.host, it.username, it.code, it.open) }, "reads" to m.reads,
            ),
        )

        fun read(text: String): Me {
            val o = parseJson(text) as Map<*, *>
            return Me(
                o["device"] as String, o["secret"] as String, o["household"] as String, o["after"] as String, (o["syncedAt"] as Double).toLong(), o["joining"] == true,
                (o["linked"] as List<*>).map { it as List<*>; Linked(it[0] as String, it[1] as String, it[2] as String, it.getOrNull(3) == true) },
                reads = (o["reads"] as? Double)?.toInt() ?: 1,
            )
        }
    }
}
