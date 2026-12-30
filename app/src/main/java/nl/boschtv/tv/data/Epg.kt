package nl.boschtv.tv.data

import android.util.Base64
import androidx.room.withTransaction
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext
import nl.boschtv.tv.data.db.AppDatabase
import nl.boschtv.tv.data.db.ChannelEntity
import nl.boschtv.tv.data.db.ProgrammeEntity
import nl.boschtv.tv.data.xtream.XtreamClient
import java.util.concurrent.ConcurrentHashMap

/** Programme guide, fetched per channel on demand and cached for a few hours. */
class Epg(private val db: AppDatabase, private val client: XtreamClient, private val prefs: Prefs, private val extra: ExtraGuide? = null) {
    private val fetchedAt = ConcurrentHashMap<Long, Long>()

    /** At most two guide downloads at once: the provider throttles when a whole screen of rows asks together. */
    private val gate = Semaphore(2)

    /** Programmes still running at [from] and after it (current one first when [from] is now). */
    suspend fun upcoming(channel: ChannelEntity, limit: Int = 12, from: Long = System.currentTimeMillis()): List<ProgrammeEntity> = withContext(Dispatchers.IO) {
        // The guide is kept once per channel, on its first copy (see ChannelDao.gatherProgrammes), whichever
        // copy the provider has it under: the 4K / cable / other-quality ones often come without a guide id.
        val copies = copiesOf(channel)
        val home = copies.first().id
        val withId = (listOf(channel) + copies).filter { !it.epgId.isNullOrBlank() }.distinctBy { it.epgId!!.lowercase() }
        // No copy has a guide id: borrow from a channel of the same name that has one. Without such a twin, ask
        // for the channel's own listings anyway: some providers have them under the stream itself.
        if (withId.isEmpty() && !db.channels().hasSource(home, ExtraGuide.SOURCE)) twinWithGuide(channel)?.let { return@withContext upcoming(it, limit, from) }
        val now = System.currentTimeMillis()
        var list = db.channels().programmes(home, from, limit)
        val last = fetchedAt[home] ?: 0L
        val stale = list.isEmpty() || list.last().stop < now + 3 * 3600_000L
        if (stale && now - last > 30 * 60_000L || now - last > 6 * 3600_000L && last != 0L) {
            fetchedAt[home] = now
            // Listings from the free guide are fuller than the provider's: not replaced by them.
            if (list.isNotEmpty() && db.channels().hasSource(home, ExtraGuide.SOURCE)) return@withContext list
            runCatching { gatherOnce() }
            // A copy can have a guide id and still no listings: then the next one is asked.
            for (copy in if (withId.isNotEmpty()) withId.take(3) else listOf(channel)) {
                if (runCatching { gate.withPermit { fetch(copy.id, home) } }.getOrDefault(false)) break
            }
            list = db.channels().programmes(home, from, limit)
        }
        list
    }

    /** Every copy of [channel] in channel order: its guide is kept on the first. */
    private suspend fun copiesOf(channel: ChannelEntity): List<ChannelEntity> =
        (if (channel.family.isBlank()) emptyList() else db.channels().family(channel.family)).ifEmpty { listOf(channel) }

    private val gathering = Mutex()
    private var gathered = false

    /** Listings an older version kept on every copy, brought together before the first one is fetched on its own. */
    private suspend fun gatherOnce() = gathering.withLock {
        if (!gathered) db.channels().gatherProgrammes()
        gathered = true
    }

    /** The copy a channel's guide is kept on: the first of its family in channel order ([all] is in that order), else the channel itself. */
    private fun homes(all: List<ChannelEntity>): (ChannelEntity) -> Long {
        val first = HashMap<String, Long>()
        for (it in all) if (it.family.isNotBlank() && it.family !in first) first[it.family] = it.id
        return { first[it.family] ?: it.id }
    }

    /**
     * The whole guide in one go: the provider's XMLTV file, for every channel we keep, from an hour ago
     * to a day and a half ahead. This is what lets the guide be searched across channels; a provider
     * without such a file keeps working per channel as before. Returns how many programmes were stored.
     */
    /** [interruptible]: stops (with [Watching.Started]) the moment something starts playing; what came in stays. */
    suspend fun fillAll(interruptible: Boolean = false): Int = withContext(Dispatchers.IO) {
        val src = prefs.source()
        if (!src.isConfigured) return@withContext 0
        db.channels().gatherProgrammes()
        // Several copies of a channel (HD, 4K) share one guide: it is stored once, on the first copy, whichever
        // of them has the guide id.
        val all = db.channels().all()
        val homeOf = homes(all)
        val byGuideId = all.filter { !it.epgId.isNullOrBlank() }.groupBy { it.epgId!!.lowercase() }
            .mapValues { (_, chs) -> chs.map(homeOf).distinct() }
        // Channels the free guide covers keep its listings: the provider's are not written over them. Only while
        // those still reach well ahead: when the free guide stops coming, the provider's take over again.
        val covered = db.channels().withSource(ExtraGuide.SOURCE, System.currentTimeMillis() + 12 * 3600_000L).toHashSet()
        if (byGuideId.isEmpty()) return@withContext 0
        val from = System.currentTimeMillis() - 3600_000L
        val to = from + 37 * 3600_000L
        // Channels the provider keeps an archive of also keep what already aired: to watch back what was missed.
        val archived = all.filter { it.archive }.mapTo(HashSet(), homeOf)
        val past = from - 7 * 86_400_000L
        val batch = ArrayList<ProgrammeEntity>(2000)
        val cleared = HashSet<Long>()
        var stored = 0
        suspend fun flush() {
            if (batch.isEmpty()) return
            val rows = batch.toList(); batch.clear()
            db.withTransaction {
                // The first time a channel shows up its old listings go, so a changed schedule leaves no leftovers.
                val fresh = rows.map { it.channelId }.distinct().filter { cleared.add(it) }
                fresh.chunked(500).forEach { db.channels().clearProgrammesAfter(it, from) }
                db.channels().insertProgrammes(rows)
            }
            stored += rows.size
        }
        client.xmltv(src) { stream ->
            kotlinx.coroutines.runBlocking {
                var n = 0
                nl.boschtv.tv.core.XmlTv.read(stream, wanted = { byGuideId.containsKey(it.lowercase()) }) { p ->
                    if (interruptible && ++n % 500 == 0) Watching.interruptIfActive()
                    if (p.stop < past || p.start > to) return@read
                    val aired = p.stop < from
                    for (id in byGuideId.getValue(p.channel.lowercase())) if (id !in covered && (!aired || id in archived)) batch += entity(id, p, 0)
                    if (batch.size >= 2000) kotlinx.coroutines.runBlocking { flush() }
                }
                flush()
            }
        }
        // These channels are complete now: no need to ask for them one by one for a while.
        val now = System.currentTimeMillis()
        cleared.forEach { fetchedAt[it] = now }
        stored
    }

    private fun entity(channelId: Long, p: nl.boschtv.tv.core.XmlTvProgramme, source: Int): ProgrammeEntity {
        val genres = nl.boschtv.tv.core.GuideGenre.of(p.categories, p.title, p.subtitle)
        val (title, subtitle) = nl.boschtv.tv.core.SportTitles.of(p.title, p.subtitle, genres, p.description, p.categories.joinToString(" "))
        return ProgrammeEntity(
            channelId, p.start, p.stop, title.take(160), p.description?.take(400),
            subtitle = subtitle?.take(160),
            categories = p.categories.joinToString("|").take(120).ifBlank { null },
            genres = genres,
            episode = p.episode?.take(24), image = p.image?.take(400), year = p.year, source = source,
        )
    }

    /**
     * The free guide for this viewer's country over the provider's ([ExtraGuide]): for each channel it
     * knows by name, its listings replace the provider's, four days ahead. Returns how many were stored.
     * [due]: which countries to read. [onStart] and [onDone] are told of each: done is only one that came in whole.
     */
    suspend fun fillExtra(
        content: nl.boschtv.tv.core.ContentPrefs, interruptible: Boolean = false, due: (String) -> Boolean = { true },
        onStart: suspend (String) -> Unit = {}, onDone: suspend (String, Boolean) -> Unit = { _, _ -> },
    ): Int = withContext(Dispatchers.IO) {
        val guide = extra ?: return@withContext 0
        val sources = guide.files(content).filter { due(it.code) }
        if (sources.isEmpty()) return@withContext 0
        val all = db.channels().all()
        if (all.isEmpty()) return@withContext 0
        db.channels().gatherProgrammes()
        val homeOf = homes(all)
        // Our channels by language group and name: "0/npo1" -> the copy of NPO 1 its guide is kept on.
        val byFamily = all.groupBy({ it.family.ifBlank { nl.boschtv.tv.core.ChannelCopies.family("0", it.name) } }, homeOf).mapValues { (_, ids) -> ids.distinct() }
        val from = System.currentTimeMillis() - 3600_000L
        val to = from + 4 * 86_400_000L
        val archived = all.filter { it.archive }.mapTo(HashSet(), homeOf)
        val past = from - 7 * 86_400_000L
        var stored = 0
        for (source in sources) {
            onStart(source.code)
            val file = guide.fetch(source)
            if (file == null) { onDone(source.code, false); continue }
            val before = stored
            val ids = HashMap<String, List<Long>>()
            val firstOf = HashMap<String, List<Long>>()
            val batch = ArrayList<ProgrammeEntity>(2000)
            val cleared = HashSet<Long>()
            suspend fun flush() {
                if (batch.isEmpty()) return
                val rows = batch.toList(); batch.clear()
                db.withTransaction {
                    val fresh = rows.map { it.channelId }.distinct().filter { cleared.add(it) }
                    fresh.chunked(500).forEach { db.channels().clearProgrammesAfter(it, from) }
                    db.channels().insertProgrammes(rows)
                }
                stored += rows.size
            }
            val read = runCatching {
                java.util.zip.GZIPInputStream(file.inputStream().buffered()).use { input ->
                    kotlinx.coroutines.runBlocking {
                        var n = 0
                        nl.boschtv.tv.core.XmlTv.read(input,
                            wanted = { it in ids },
                            // "NPO.1.nl" with the name "NPO 1": found among our channels by its name, else by its id.
                            onChannel = { id, names ->
                                val candidates = names + id.substringBeforeLast('.').replace('.', ' ')
                                fun ours(name: String) = byFamily[nl.boschtv.tv.core.ChannelCopies.family(content.prefix(source.country), name)]
                                val exact = candidates.firstNotNullOfOrNull(::ours)
                                if (exact != null) {
                                    ids[id] = exact
                                    // A channel guessed earlier as this one ("ESPN" as "ESPN 1") gives way to the real one.
                                    firstOf.entries.removeAll { (gid, l) -> (l == exact).also { if (it) ids.remove(gid) } }
                                } else {
                                    // "ESPN" in the guide, "ESPN 1" here: a first channel the guide names without its number.
                                    candidates.filterNot { it.trimEnd().lastOrNull()?.isDigit() == true }.firstNotNullOfOrNull { ours("$it 1") }
                                        ?.takeIf { l -> ids.values.none { it == l } }?.let { ids[id] = it; firstOf[id] = it }
                                }
                            },
                        ) { p ->
                            if (interruptible && ++n % 500 == 0) Watching.interruptIfActive()
                            if (p.stop < past || p.start > to) return@read
                            val aired = p.stop < from
                            for (id in ids.getValue(p.channel)) if (!aired || id in archived) batch += entity(id, p, ExtraGuide.SOURCE)
                            if (batch.size >= 2000) kotlinx.coroutines.runBlocking { flush() }
                        }
                        flush()
                    }
                }
            }.onFailure { if (it is Watching.Started) throw it }
            val now = System.currentTimeMillis()
            cleared.forEach { fetchedAt[it] = now }
            onDone(source.code, read.isSuccess && stored > before)
        }
        stored
    }

    /** "When is the race on?": programmes by title across all channels, each one once (not per HD/4K copy). */
    suspend fun search(text: String, limit: Int = 24): List<nl.boschtv.tv.data.db.GuideHit> = withContext(Dispatchers.IO) {
        val q = text.trim()
        if (q.length < 3) return@withContext emptyList()
        db.channels().searchProgrammes(q, System.currentTimeMillis(), 300)
            .distinctBy { it.title.lowercase() to it.start }.take(limit)
    }

    private val quality = Regex("""\b(8k|4k|uhd|fhd|hd|sd|hevc|50fps|raw|dolby)\b""")
    private val spaces = Regex("""\s+""")
    private fun baseName(search: String) = spaces.replace(quality.replace(search, " "), " ").trim()

    /** A channel of the same name with a guide id, kept apart from [channel]'s own copies by its language group. */
    private suspend fun twinWithGuide(channel: ChannelEntity): ChannelEntity? {
        val base = baseName(channel.search)
        if (base.length < 3) return null
        return db.channels().search(base, 40).firstOrNull { !it.epgId.isNullOrBlank() && baseName(it.search) == base }
    }

    /** Asks the provider for the listings of the copy [streamId] and stores them on [channelId]. False when it has none. */
    private suspend fun fetch(streamId: Long, channelId: Long): Boolean {
        val src = prefs.source()
        val root = client.obj(src, "get_simple_data_table", "stream_id" to streamId.toString()) ?: return false
        val cutoff = System.currentTimeMillis() - 3600_000L
        val items = root.list("epg_listings").mapNotNull { raw ->
            val o = (raw as? Map<*, *>)?.let { @Suppress("UNCHECKED_CAST") nl.boschtv.tv.core.JsonObj(it as Map<String, Any?>) } ?: return@mapNotNull null
            val start = (o.long("start_timestamp") ?: return@mapNotNull null) * 1000
            val stop = (o.long("stop_timestamp") ?: return@mapNotNull null) * 1000
            if (stop < cutoff) return@mapNotNull null
            val raw = decode(o.str("title")) ?: return@mapNotNull null
            val description = decode(o.str("description"))
            val genres = nl.boschtv.tv.core.GuideGenre.of(emptyList(), raw)
            val (title, subtitle) = nl.boschtv.tv.core.SportTitles.of(raw, null, genres, description)
            ProgrammeEntity(channelId, start, stop, title.take(160), description?.take(400), subtitle = subtitle?.take(160), genres = genres)
        }
        if (items.isEmpty()) return false
        db.withTransaction {
            db.channels().clearProgrammesAfter(listOf(channelId), cutoff)
            items.chunked(300).forEach { db.channels().insertProgrammes(it) }
        }
        return true
    }

    /** Xtream sends EPG text base64-encoded; some panels send it plain. */
    private fun decode(s: String?): String? {
        if (s.isNullOrBlank()) return null
        val decoded = runCatching { String(Base64.decode(s, Base64.DEFAULT), Charsets.UTF_8) }.getOrNull()
        val ok = decoded != null && decoded.isNotBlank() && decoded.none { it == '�' }
        return (if (ok) decoded else s)?.trim()?.ifBlank { null }
    }
}
