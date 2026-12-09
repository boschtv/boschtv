package nl.boschtv.tv.data

import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import nl.boschtv.tv.core.ChannelCopies
import nl.boschtv.tv.data.db.AppDatabase
import nl.boschtv.tv.data.db.ChannelEntity
import nl.boschtv.tv.data.db.ChannelSettingEntity
import nl.boschtv.tv.data.db.UserDatabase

/**
 * A channel as the viewer sees it: once, with every copy the provider lists of it ("NPO 1 HD", "NPO 1 FHD
 * 50FPS", "NPO 1 4K") as its versions. [number] is its place in the full list: what the number keys dial.
 */
data class LiveChannel(
    val family: String,
    val name: String,
    val logo: String?,
    /** In the provider's order; [LiveChannels.versions] gives the order to play them in. */
    val copies: List<ChannelEntity>,
    val number: Int,
    val groups: List<String>,
) {
    /** The copy that stands for the channel where one is needed (favourites, the guide). */
    val main: ChannelEntity get() = copies.first()
    val archive: Boolean get() = copies.any { it.archive }
    fun has(id: Long) = copies.any { it.id == id }
}

/** A group of the channel list ("Sport", "Kids"), with its channels each once. Groups that differ only in quality are one. */
data class LiveGroup(val id: String, val name: String, val channels: List<LiveChannel>)

/** One version of a channel in the choice of versions: the copy and what to call it. */
data class ChannelVersion(val copy: ChannelEntity, val label: String, val tier: Int)

/**
 * The channel list with each channel once. Built from the catalog the first time it is asked for after a
 * catalog update, and kept in memory: a list of thousands of channels is merged in well under a second,
 * but not on every key press.
 */
class LiveChannels(private val context: Context, private val db: AppDatabase, private val user: UserDatabase) {
    class Snapshot(val all: List<LiveChannel>, val groups: List<LiveGroup>) {
        val byFamily: Map<String, LiveChannel> = all.associateBy { it.family }
        private val byId: Map<Long, LiveChannel> = buildMap { all.forEach { ch -> ch.copies.forEach { put(it.id, ch) } } }
        fun of(channelId: Long): LiveChannel? = byId[channelId]
        fun group(id: String) = groups.firstOrNull { it.id == id }
    }

    private val lock = Mutex()
    @Volatile private var cached: Snapshot? = null
    @Volatile private var settings = HashMap<String, ChannelSettingEntity?>()

    /** The catalog changed: the next [snapshot] is built again. */
    fun invalidate() { cached = null }

    suspend fun snapshot(): Snapshot = cached ?: lock.withLock {
        cached ?: withContext(Dispatchers.Default) { build() }.also { cached = it }
    }

    private suspend fun build(): Snapshot {
        val dao = db.channels()
        val groupRows = dao.groups()
        val channels = dao.all()
        // "NEDERLAND HD" and "NEDERLAND 4K" are one group; an empty name after that ("4K") keeps its own.
        val groupKey = groupRows.associate { g -> g.id to (ChannelCopies.key(g.name).ifBlank { g.id }) }
        val groupName = LinkedHashMap<String, String>()
        groupRows.forEach { g -> groupName.putIfAbsent(groupKey.getValue(g.id), ChannelCopies.base(g.name)) }
        val families = LinkedHashMap<String, MutableList<ChannelEntity>>()
        for (ch in channels) families.getOrPut(familyOf(ch)) { ArrayList() } += ch
        var n = 0
        val all = families.map { (family, copies) ->
            // The name as the best-labelled copy writes it, without what only one copy says.
            val named = copies.maxByOrNull { ChannelCopies.quality(it.name).score } ?: copies.first()
            LiveChannel(
                family = family,
                name = ChannelCopies.base(named.name),
                logo = copies.firstNotNullOfOrNull { it.logo?.takeIf { l -> l.isNotBlank() } },
                copies = copies,
                number = ++n,
                groups = copies.mapNotNull { groupKey[it.groupId] }.distinct(),
            )
        }
        val inGroup = LinkedHashMap<String, MutableList<LiveChannel>>()
        groupName.keys.forEach { inGroup[it] = ArrayList() }
        for (ch in all) for (g in ch.groups) inGroup[g]?.add(ch)
        val groups = inGroup.filter { it.value.isNotEmpty() }.map { (id, list) -> LiveGroup(id, groupName[id] ?: id, list) }
        return Snapshot(all, groups)
    }

    /** What the catalog says, or for one from before families were kept, worked out from the name. */
    private fun familyOf(ch: ChannelEntity) = ch.family.ifBlank { ChannelCopies.family(0, ch.name) }

    /** The best picture this screen shows: 4K on a 4K TV, Full HD otherwise. A 4K copy on a Full HD TV only costs bandwidth. */
    val screenTier: Int by lazy {
        val mode = runCatching {
            @Suppress("DEPRECATION")
            (context.getSystemService(Context.WINDOW_SERVICE) as android.view.WindowManager).defaultDisplay.supportedModes.maxOf { maxOf(it.physicalWidth, it.physicalHeight) }
        }.getOrNull() ?: 1920
        when { mode >= 3000 -> 4; mode >= 1600 -> 3; else -> 2 }
    }

    suspend fun setting(family: String): ChannelSettingEntity? =
        if (settings.containsKey(family)) settings[family] else withContext(Dispatchers.IO) { user.live().setting(family) }.also { settings[family] = it }

    suspend fun saveSetting(family: String, change: (ChannelSettingEntity) -> ChannelSettingEntity) = withContext(Dispatchers.IO) {
        val now = setting(family) ?: ChannelSettingEntity(family, 0, null, null, null, 0)
        val next = change(now).copy(updatedAt = System.currentTimeMillis())
        user.live().saveSetting(next)
        settings[family] = next
    }

    /**
     * The versions of a channel in the order to try them: the one chosen before (by its label, so it is
     * still found after another provider), else the best this screen shows, then the rest. When one fails
     * the player moves on to the next.
     */
    suspend fun versions(ch: LiveChannel): List<ChannelVersion> {
        val chosen = setting(ch.family)?.version
        val labelled = ch.copies.map { ChannelVersion(it, label(it), ChannelCopies.quality(it.name).tier) }
        val ordered = ChannelCopies.order(labelled, { it.copy.name }, screenTier)
        val first = chosen?.let { c -> ordered.firstOrNull { it.label == c } }
        return if (first == null) ordered else listOf(first) + (ordered - first)
    }

    /** The versions as they are offered to choose from: best first. */
    fun offered(ch: LiveChannel): List<ChannelVersion> =
        ch.copies.map { ChannelVersion(it, label(it), ChannelCopies.quality(it.name).tier) }
            .sortedByDescending { ChannelCopies.quality(it.copy.name).score }

    fun label(copy: ChannelEntity): String = ChannelCopies.label(
        ChannelCopies.quality(copy.name),
        nl.boschtv.tv.ui.Texts.get(nl.boschtv.tv.R.string.version_standard),
        nl.boschtv.tv.ui.Texts.get(nl.boschtv.tv.R.string.version_backup),
    )
}
