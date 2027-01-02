package nl.boschtv.tv.data

import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import nl.boschtv.tv.R
import nl.boschtv.tv.core.CameraKind
import nl.boschtv.tv.core.CameraSet
import nl.boschtv.tv.core.Cameras
import nl.boschtv.tv.core.ChannelCopies
import nl.boschtv.tv.core.CopyFact
import nl.boschtv.tv.core.ChannelKind
import nl.boschtv.tv.core.ChannelKinds
import nl.boschtv.tv.core.ContentPrefs
import nl.boschtv.tv.ui.Texts
import nl.boschtv.tv.ui.title
import nl.boschtv.tv.data.db.AppDatabase
import nl.boschtv.tv.data.db.ChannelEntity
import nl.boschtv.tv.data.db.ChannelSettingEntity
import nl.boschtv.tv.data.db.CopyFactEntity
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

/**
 * A group of the channel list: a country the viewer chose, or a topic across them ("Sport", "Kids"); never the
 * provider's lists, which are packages and qualities ("Nederland Ultra", "Basis TV+").
 */
data class LiveGroup(val id: String, val name: String, val channels: List<LiveChannel>)

/** One version of a channel in the choice of versions: the copy and what to call it. */
data class ChannelVersion(val copy: ChannelEntity, val label: String, val tier: Int, val mark: String = copy.name, val fact: CopyFact = CopyFact()) {
    /** What is spoken, as far as known. */
    val languages: List<String> get() = fact.languages

    /** Known to be in another language than [v]. */
    fun foreignTo(v: ChannelVersion): Boolean = languages.isNotEmpty() && v.languages.isNotEmpty() && languages.none { it in v.languages }

    companion object {
        /** The versions in another language than [now], the best of each language: the same programme with other commentary. */
        fun otherLanguages(versions: List<ChannelVersion>, now: ChannelVersion?): List<ChannelVersion> {
            val seen = now?.languages.orEmpty().toMutableSet()
            return versions.filter { v -> v.copy.id != now?.copy?.id && v.languages.isNotEmpty() && v.languages.none { it in seen } && seen.addAll(v.languages) }
        }
    }
}

/**
 * The channel list with each channel once. Built from the catalog the first time it is asked for after a
 * catalog update, and kept in memory: a list of thousands of channels is merged in well under a second,
 * but not on every key press.
 */
class LiveChannels(private val context: Context, private val db: AppDatabase, private val user: UserDatabase, private val prefs: Prefs) {
    /** [main]: the ordinary channels (of everything, or of series) in number order. [content]: whose countries these are. */
    class Snapshot(val all: List<LiveChannel>, val groups: List<LiveGroup>, val main: List<LiveChannel> = emptyList(), private val content: ContentPrefs = ContentPrefs(),
                   /** The families of the cameras of a race: see [listed]. */
                   private val cameras: Set<String> = emptySet()) {
        val byFamily: Families = Families(all.associateBy { it.family }, content)
        /** The channels to go through: without the cameras of a race, which are chosen from the race itself. Search has them all. */
        val listed: List<LiveChannel> = if (cameras.isEmpty()) all else all.filter { it.family !in cameras }
        private val byId: Map<Long, LiveChannel> = buildMap { all.forEach { ch -> ch.copies.forEach { put(it.id, ch) } } }
        fun of(channelId: Long): LiveChannel? = byId[channelId]
        fun group(id: String) = groups.firstOrNull { it.id == id }
        /** The provider groups that hold the cameras of a race, in channel order. Read once, when a race is watched. */
        val cameraSets: Map<String, CameraSet<LiveChannel>> by lazy {
            val byGroup = LinkedHashMap<String, MutableList<Pair<Int, LiveChannel>>>()
            all.forEach { ch -> ch.copies.distinctBy { it.groupId }.forEach { byGroup.getOrPut(it.groupId) { ArrayList() } += it.sort to ch } }
            buildMap { byGroup.forEach { (group, list) -> Cameras.set(list.sortedBy { it.first }.map { it.second }) { it.name }?.let { put(group, it) } } }
        }
    }

    /** Channels by family; one saved when all English channels were counted as one country is still found ("2/cnn"). */
    class Families(private val exact: Map<String, LiveChannel>, private val content: ContentPrefs) {
        private val byKey by lazy { exact.values.groupBy { it.family.substringAfter('/') } }
        operator fun get(family: String): LiveChannel? = exact[family] ?: byKey[family.substringAfter('/')]?.firstOrNull { ch ->
            content.countryOf(ch.family)?.let { content.moved(family.substringBefore('/'), it) } == true
        }
    }

    private val lock = Mutex()
    @Volatile private var cached: Snapshot? = null
    @Volatile private var settings = HashMap<String, ChannelSettingEntity?>()

    /** The catalog changed: the next [snapshot] is built again. */
    fun invalidate() { cached = null }

    suspend fun snapshot(): Snapshot = cached ?: lock.withLock {
        cached ?: withContext(Dispatchers.Default) { build() }.also { cached = it }
    }

    /**
     * The cameras to choose from while [ch] is on: those of its own group first, with the drivers of another
     * when its own has none. [race]: the sport data says a race is on this channel, whatever it is called.
     * [broadcast]: the channel the cameras were opened from, while one of them is on. [showing]: the channels the
     * sport data finds the same race on, to choose from next to the group's own. [other]: another sport is on now
     * (darts on a channel named after Formula 1), so its name says nothing. Null without cameras.
     */
    suspend fun cameras(ch: LiveChannel, race: Boolean = false, broadcast: LiveChannel? = null, showing: List<LiveChannel> = emptyList(), other: Boolean = false): CameraSet<LiveChannel>? = withContext(Dispatchers.Default) {
        val camera = Cameras.read(ch.name)
        if (other && !race && broadcast == null && (camera == null || camera.kind == CameraKind.MAIN)) return@withContext null
        if (camera == null && !race) return@withContext null
        val sets = snapshot().cameraSets
        val own = ch.copies.firstNotNullOfOrNull { sets[it.groupId] }
        // "Data channel", or a name that ends in "Williams", means nothing outside such a group.
        if (own == null && !race && camera?.kind != CameraKind.MAIN) return@withContext null
        val riders = own?.takeIf { it.drivers.isNotEmpty() } ?: sets.values.firstOrNull { it.drivers.isNotEmpty() }
        val set = own ?: riders ?: sets.values.firstOrNull() ?: return@withContext null
        val main = broadcast ?: if (camera == null || camera.kind == CameraKind.MAIN) ch else set.broadcast ?: riders?.broadcast
        // In channel order, whichever of them is on: the one just chosen stays where it was in the list.
        val feeds = (listOfNotNull(main) + set.feeds + riders?.feeds.orEmpty() + showing.filter { Cameras.read(it.name).let { r -> r == null || r.kind == CameraKind.MAIN } })
            .distinctBy { it.family }.take(FEEDS).sortedBy { it.number }
        CameraSet(main, set.extras, riders?.drivers.orEmpty(), feeds)
    }

    /** The broadcast [ch] is a camera of, also when it was not opened from there (search, an address). Null for any other channel. */
    suspend fun broadcastOf(ch: LiveChannel): LiveChannel? =
        if (Cameras.read(ch.name).let { it == null || it.kind == CameraKind.MAIN }) null else cameras(ch)?.broadcast?.takeIf { it.family != ch.family }

    private suspend fun build(): Snapshot = coroutineScope {
        val dao = db.channels()
        val now = System.currentTimeMillis()
        // Next to each other: with a large guide the last one takes longest.
        val guideRead = async { runCatching { dao.genresBetween(now, now + 24 * 3600_000L) }.getOrDefault(emptyList()) }
        val groupNames = dao.groups().associate { it.id to it.name }
        val channels = dao.all()
        val families = LinkedHashMap<String, MutableList<ChannelEntity>>()
        for (ch in channels) families.getOrPut(familyOf(ch)) { ArrayList() } += ch
        // What every channel shows over the next day, from the guide: what kind of channel it is.
        val guide = HashMap<Long, MutableList<Long>>()
        guideRead.await().forEach { guide.getOrPut(it.channelId) { ArrayList() } += it.genres }
        var n = 0
        val kinds = HashMap<String, ChannelKind>()
        val all = families.map { (family, copies) ->
            // The name as the best-labelled copy writes it, without what only one copy says.
            val named = copies.maxByOrNull { ChannelCopies.quality(it.name).score } ?: copies.first()
            val name = ChannelCopies.base(named.name)
            kinds[family] = ChannelKinds.of(name, copies.mapNotNull { groupNames[it.groupId] }.distinct(),
                copies.map { guide[it.id].orEmpty() }.maxByOrNull { it.size }.orEmpty())
            LiveChannel(
                family = family,
                name = name,
                logo = copies.firstNotNullOfOrNull { it.logo?.takeIf { l -> l.isNotBlank() } },
                copies = copies,
                number = ++n,
                groups = emptyList(),
            )
        }
        val content = runCatching { prefs.content() }.getOrDefault(ContentPrefs())
        val countryOf = all.associate { it.family to (content.countryOf(it.family) ?: content.country) }
        val place = content.tv.withIndex().associate { (i, tv) -> tv.country to i }
        fun placeOf(ch: LiveChannel) = place[countryOf.getValue(ch.family)] ?: content.tv.size
        // The cameras of a race are chosen from its broadcast, not zapped past one by one (a driver each, twenty
        // of them): out of the lists, and numbered after everything else so no other channel's number moves.
        // Only looked for in groups named after the sport, and left where they were when no broadcast leads there.
        val aside = HashSet<String>()
        val raceGroups = groupNames.filterValues { Cameras.isRace(it) }.keys
        if (raceGroups.isNotEmpty()) all.filter { ch -> ch.copies.any { it.groupId in raceGroups } }.let { near ->
            for (id in raceGroups) {
                val own = near.filter { ch -> ch.copies.any { it.groupId == id } }
                if (Cameras.set(own) { it.name }?.broadcast == null) continue
                own.filterTo(ArrayList()) { ch -> Cameras.read(ch.name).let { it != null && it.kind != CameraKind.MAIN } }.mapTo(aside) { it.family }
            }
        }
        val byCategory = LinkedHashMap<Category, MutableList<LiveChannel>>()
        Category.entries.forEach { byCategory[it] = ArrayList() }
        for (ch in all) if (ch.family !in aside) {
            val country = countryOf.getValue(ch.family)
            val kind = kinds.getValue(ch.family).let { if (it == ChannelKind.GENERAL && content.tv(country)?.sportOnly == true) ChannelKind.SPORT else it }
            byCategory.getValue(Category.of(kind, first = country == content.country)) += ch
        }
        // Numbered as on Dutch television (1 NPO 1 ... 4 RTL 4 ... 9 Net5), then category by category, your first
        // country first: the number keys find the same channel whatever order the provider lists them in.
        val ordered = byCategory.entries.flatMap { (cat, list) ->
            list.sortedWith(compareBy<LiveChannel>({ if (cat == Category.GENERAL) ChannelKinds.dutchNumber(it.name) ?: Int.MAX_VALUE else Int.MAX_VALUE }, ::placeOf))
        } + all.filter { it.family in aside }
        val numbered = ordered.mapIndexed { i, ch -> ch.copy(number = i + 1) }.associateBy { it.family }
        fun numbered(list: List<LiveChannel>) = list.map { numbered.getValue(it.family) }.sortedBy { it.number }
        val general = numbered(byCategory.getValue(Category.GENERAL) + byCategory.getValue(Category.ABROAD))
        val ordinary = general.mapTo(HashSet()) { it.family }
        // A row per country with everything it has, its ordinary channels first; then the topics, across countries.
        val countries = content.tv.filter { !it.sportOnly }.mapNotNull { (country) ->
            val own = numbered(all.filter { countryOf.getValue(it.family) == country && it.family !in aside }).sortedBy { it.family !in ordinary }
            if (own.isEmpty()) null else LiveGroup(if (country == content.country) FIRST_COUNTRY else COUNTRY + country.code, country.title(), own)
        }
        val topics = byCategory.filter { it.key.label != null && it.value.isNotEmpty() }.map { (cat, list) -> LiveGroup(cat.id, Texts.get(cat.label!!), numbered(list)) }
        Snapshot(ordered.map { numbered.getValue(it.family) }, countries + topics, (general + numbered(byCategory.getValue(Category.SERIES))).sortedBy { it.number }, content, aside)
    }

    /** What a channel mostly shows, in the order shown and numbered. Without a [label]: shown under its country. */
    enum class Category(val label: Int?) {
        GENERAL(null), SPORT(R.string.cat_sport), FILMS(R.string.cat_films), SERIES(R.string.cat_series),
        KIDS(R.string.cat_kids), DOCS(R.string.cat_docs), NEWS(R.string.cat_news), MUSIC(R.string.cat_music),
        /** Channels of everything from the viewer's other countries. */
        ABROAD(null), EVENTS(R.string.cat_events);

        val id get() = "k/$name"

        companion object {
            fun of(kind: ChannelKind, first: Boolean): Category = when (kind) {
                ChannelKind.GENERAL -> if (first) GENERAL else ABROAD
                ChannelKind.SPORT -> SPORT; ChannelKind.FILMS -> FILMS; ChannelKind.SERIES -> SERIES; ChannelKind.KIDS -> KIDS
                ChannelKind.DOCS -> DOCS; ChannelKind.NEWS -> NEWS; ChannelKind.MUSIC -> MUSIC; ChannelKind.EVENTS -> EVENTS
            }
        }
    }

    companion object {
        /** The group of the viewer's first country, whichever that is, and what the others' start with ("k/c/IR"). */
        const val FIRST_COUNTRY = "k/GENERAL"
        const val COUNTRY = "k/c/"

        /** The most broadcasts of one race to choose from: four lines of two. */
        private const val FEEDS = 8
    }

    /** What the catalog says, or for one from before families were kept, worked out from the name. */
    private fun familyOf(ch: ChannelEntity) = ch.family.ifBlank { ChannelCopies.family("0", ch.name) }

    /**
     * The best copy for this screen: on a 4K TV the "8K" one, which is in practice a 4K picture at a much
     * higher bitrate and looks sharper (a real 8K picture the box can't decode moves on to the next copy at
     * once); Full HD otherwise, where a 4K copy only costs bandwidth.
     */
    val screenTier: Int by lazy {
        val mode = runCatching {
            @Suppress("DEPRECATION")
            (context.getSystemService(Context.WINDOW_SERVICE) as android.view.WindowManager).defaultDisplay.supportedModes.maxOf { maxOf(it.physicalWidth, it.physicalHeight) }
        }.getOrNull() ?: 1920
        when { mode >= 3000 -> 5; mode >= 1600 -> 3; else -> 2 }
    }

    suspend fun setting(family: String): ChannelSettingEntity? =
        if (settings.containsKey(family)) settings[family] else withContext(Dispatchers.IO) { user.live().setting(family) }.also { settings[family] = it }

    suspend fun saveSetting(family: String, change: (ChannelSettingEntity) -> ChannelSettingEntity) = withContext(Dispatchers.IO) {
        val now = setting(family) ?: ChannelSettingEntity(family, 0, null, null, null, 0)
        val next = change(now).copy(updatedAt = System.currentTimeMillis())
        user.live().saveSetting(next)
        settings[family] = next
    }

    /** What is known of the copies, by family and mark. All of it at once: a line for each version ever played. */
    @Volatile private var facts: Map<String, CopyFactEntity>? = null
    /** The viewer's own language, as read by the last [versions]. */
    @Volatile private var home: String? = null

    private suspend fun facts(): Map<String, CopyFactEntity> =
        facts ?: withContext(Dispatchers.IO) { user.live().facts().associateBy { it.id } }.also { facts = it }

    private suspend fun saveFact(ch: LiveChannel, v: ChannelVersion, change: (CopyFactEntity) -> CopyFactEntity): Boolean {
        val id = ch.family + "|" + v.mark
        val now = facts()[id]
        val next = change(now ?: CopyFactEntity(id, 0, "", null, 0))
        if (next == (now ?: CopyFactEntity(id, 0, "", null, 0))) return false
        val dated = next.copy(updatedAt = System.currentTimeMillis())
        facts = facts().plus(id to dated)
        withContext(Dispatchers.IO) { user.live().saveFact(dated) }
        return true
    }

    /** What [v] sends, seen while it plays: the height of its picture and the languages of its sound tracks. True when that is new. */
    suspend fun learned(ch: LiveChannel, v: ChannelVersion, lines: Int, heard: List<String>): Boolean =
        saveFact(ch, v) { it.copy(lines = lines, heard = heard.joinToString(",")) }

    /** The viewer says which language [v] speaks; null takes it back. */
    suspend fun speaks(ch: LiveChannel, v: ChannelVersion, language: String?): Boolean = saveFact(ch, v) { it.copy(spoken = language) }

    /** The viewer picked [v]: it plays first on this channel from now on. */
    suspend fun choose(ch: LiveChannel, v: ChannelVersion) = saveSetting(ch.family) { it.copy(version = label(v.copy) + "\n" + v.mark) }

    /** The languages to choose from for a version: the viewer's own, and English. */
    suspend fun spoken(): List<String> = (prefs.content().steps.map { it.iso } + "en").distinct()

    private fun all(ch: LiveChannel): List<ChannelVersion> {
        val marks = ChannelCopies.marks(ch.copies.map { it.name })
        return ch.copies.mapIndexed { i, it ->
            val fact = facts?.get(ch.family + "|" + marks[i])?.let { f -> CopyFact(f.lines, f.heard.split(',').filter { l -> l.isNotEmpty() }, f.spoken) } ?: CopyFact()
            ChannelVersion(it, label(it, fact.tier), ChannelCopies.quality(it.name).tier, marks[i], fact)
        }
    }

    /**
     * The versions of a channel in the order to try them: the one chosen before (that very copy, or after
     * another provider one that is called the same), else the viewer's language and then the best this screen
     * shows, then the rest. When one fails the player moves on to the next.
     */
    suspend fun versions(ch: LiveChannel): List<ChannelVersion> {
        facts()
        home = prefs.content().home.spoken.iso
        // Put in order as the provider lists them (as [playsFirst] does), then named as they are offered.
        val named = offered(ch).associateBy { it.copy.id }
        val ordered = ChannelCopies.order(all(ch), { it.copy.name }, screenTier, fact = { it.fact }, home = home).map { named[it.copy.id] ?: it }
        val chosen = setting(ch.family)?.version ?: return ordered
        val first = ordered.firstOrNull { it.mark == chosen.substringAfter('\n', "") } ?: ordered.firstOrNull { label(it.copy) == chosen.substringBefore('\n') }
        return if (first == null) ordered else listOf(first) + (ordered - first)
    }

    /** The version that plays when nothing was chosen: the best this screen shows (what the channel list tags it with). */
    fun playsFirst(ch: LiveChannel): ChannelVersion = ChannelCopies.order(all(ch), { it.copy.name }, screenTier, fact = { it.fact }, home = home).first()

    /** The versions as they are offered to choose from: best first, each with a name of its own. */
    fun offered(ch: LiveChannel): List<ChannelVersion> {
        val list = ChannelCopies.order(all(ch), { it.copy.name }, 5, fact = { it.fact })
        return ChannelCopies.apart(list.map { it.label }).mapIndexed { i, l -> list[i].copy(label = l) }
    }

    fun label(copy: ChannelEntity, real: Int = 0): String = ChannelCopies.label(
        ChannelCopies.quality(copy.name),
        nl.boschtv.tv.ui.Texts.get(nl.boschtv.tv.R.string.version_standard),
        nl.boschtv.tv.ui.Texts.get(nl.boschtv.tv.R.string.version_backup),
        real,
    )
}
