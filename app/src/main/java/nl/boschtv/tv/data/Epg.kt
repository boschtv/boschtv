package nl.boschtv.tv.data

import android.util.Base64
import androidx.room.withTransaction
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext
import nl.boschtv.tv.data.db.AppDatabase
import nl.boschtv.tv.data.db.ChannelEntity
import nl.boschtv.tv.data.db.ProgrammeEntity
import nl.boschtv.tv.data.xtream.XtreamClient
import java.util.concurrent.ConcurrentHashMap

/** Programme guide, fetched per channel on demand and cached for a few hours. */
class Epg(private val db: AppDatabase, private val client: XtreamClient, private val prefs: Prefs) {
    private val fetchedAt = ConcurrentHashMap<Long, Long>()

    /** At most two guide downloads at once: the provider throttles when a whole screen of rows asks together. */
    private val gate = Semaphore(2)

    /** Programmes still running at [from] and after it (current one first when [from] is now). */
    suspend fun upcoming(channel: ChannelEntity, limit: Int = 12, from: Long = System.currentTimeMillis()): List<ProgrammeEntity> = withContext(Dispatchers.IO) {
        // The 4K / cable / other-quality copies of a channel come without a guide id: borrow the guide
        // from the copy of the same channel that has one (NPO 2 4K -> NPO 2 HD). Without such a twin, ask
        // for the channel's own listings anyway: some providers have them under the stream itself.
        if (channel.epgId.isNullOrBlank()) twinWithGuide(channel)?.let { return@withContext upcoming(it, limit, from) }
        val now = System.currentTimeMillis()
        var list = db.channels().programmes(channel.id, from, limit)
        val last = fetchedAt[channel.id] ?: 0L
        val stale = list.isEmpty() || list.last().stop < now + 3 * 3600_000L
        if (stale && now - last > 30 * 60_000L || now - last > 6 * 3600_000L && last != 0L) {
            try {
                gate.withPermit {
                    // A cancelled request waiting its turn must not hide this channel's guide for
                    // half an hour. Recheck after admission to combine overlapping requests.
                    if (fetchedAt[channel.id] == last || fetchedAt[channel.id] == null) {
                        fetch(channel.id)
                        fetchedAt[channel.id] = System.currentTimeMillis()
                    }
                }
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (_: Exception) {
                // Brief retry backoff for provider failures, rather than treating them as fresh data.
                fetchedAt[channel.id] = System.currentTimeMillis() - 29 * 60_000L
            }
            list = db.channels().programmes(channel.id, from, limit)
        }
        list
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
        // Several copies of a channel (HD, 4K) share one guide id: each gets the programmes.
        val byGuideId = db.channels().all().filter { !it.epgId.isNullOrBlank() }.groupBy({ it.epgId!!.lowercase() }, { it.id })
        if (byGuideId.isEmpty()) return@withContext 0
        val from = System.currentTimeMillis() - 3600_000L
        val to = from + 37 * 3600_000L
        val batch = ArrayList<ProgrammeEntity>(2000)
        val cleared = HashSet<Long>()
        var stored = 0
        suspend fun flush() {
            if (batch.isEmpty()) return
            val rows = batch.toList(); batch.clear()
            db.withTransaction {
                // The first time a channel shows up its old listings go, so a changed schedule leaves no leftovers.
                val fresh = rows.map { it.channelId }.distinct().filter { cleared.add(it) }
                fresh.chunked(500).forEach { db.channels().clearProgrammesOf(it) }
                db.channels().insertProgrammes(rows)
            }
            stored += rows.size
        }
        client.xmltv(src) { stream ->
            kotlinx.coroutines.runBlocking {
                var n = 0
                nl.boschtv.tv.core.XmlTv.read(stream, wanted = { byGuideId.containsKey(it.lowercase()) }) { p ->
                    if (interruptible && ++n % 500 == 0) Watching.interruptIfActive()
                    if (p.stop < from || p.start > to) return@read
                    for (id in byGuideId.getValue(p.channel.lowercase())) batch += ProgrammeEntity(id, p.start, p.stop, p.title.take(160), p.description?.take(400), p.image, p.categories)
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

    /** "When is the race on?": programmes by title across all channels, each one once (not per HD/4K copy). */
    suspend fun search(text: String, limit: Int = 24): List<nl.boschtv.tv.data.db.GuideHit> = withContext(Dispatchers.IO) {
        val q = text.trim()
        if (q.length < 3) return@withContext emptyList()
        db.channels().searchProgrammes(q, System.currentTimeMillis(), 300)
            .distinctBy { it.title.lowercase() to it.start }.take(limit)
    }

    private suspend fun twinWithGuide(channel: ChannelEntity): ChannelEntity? {
        val base = LiveChannels.key(channel)
        if (base.length < 3) return null
        // Do not truncate possible twins: a conflicting regional guide after the first page still
        // makes a guide-less copy ambiguous. Quality normalization matches the channel list's rules.
        val candidates = db.channels().search(base, Int.MAX_VALUE).filter { LiveChannels.key(it) == base }
        val copies = LiveChannels.bundles((candidates + channel).distinctBy { it.id }).singleOrNull() ?: return null
        return LiveChannels.variants(copies).firstOrNull { !it.epgId.isNullOrBlank() }
    }

    private suspend fun fetch(channelId: Long) {
        val src = prefs.source()
        val root = client.obj(src, "get_simple_data_table", "stream_id" to channelId.toString()) ?: return
        val cutoff = System.currentTimeMillis() - 3600_000L
        val existing = db.channels().programmes(channelId, cutoff, Int.MAX_VALUE).associateBy { it.start }
        val items = root.list("epg_listings").mapNotNull { raw ->
            val o = (raw as? Map<*, *>)?.let { @Suppress("UNCHECKED_CAST") nl.boschtv.tv.core.JsonObj(it as Map<String, Any?>) } ?: return@mapNotNull null
            val start = (o.long("start_timestamp") ?: return@mapNotNull null) * 1000
            val stop = (o.long("stop_timestamp") ?: return@mapNotNull null) * 1000
            if (stop < cutoff) return@mapNotNull null
            val title = decode(o.str("title")) ?: return@mapNotNull null
            val previous = existing[start]?.takeIf { it.title.equals(title, ignoreCase = true) }
            val image = listOf("backdrop", "image", "programme_image", "program_image", "icon", "cover")
                .firstNotNullOfOrNull { nl.boschtv.tv.core.programmeImageUrl(o.str(it)) } ?: previous?.image
            // The simple table often omits fields supplied by XMLTV. Keep that metadata only when
            // both the programme identity and start time still agree.
            ProgrammeEntity(channelId, start, stop, title, decode(o.str("description"))?.take(400), image, xtreamProgrammeCategories(o) ?: previous?.categories)
        }
        if (items.isEmpty()) return
        db.withTransaction {
            db.channels().clearProgrammes(channelId)
            items.chunked(300).forEach { db.channels().insertProgrammes(it) }
        }
    }

    /** Xtream sends EPG text base64-encoded; some panels send it plain. */
    private fun decode(s: String?): String? {
        if (s.isNullOrBlank()) return null
        val decoded = runCatching { String(Base64.decode(s, Base64.DEFAULT), Charsets.UTF_8) }.getOrNull()
        val ok = decoded != null && decoded.isNotBlank() && decoded.none { it == '�' }
        return (if (ok) decoded else s)?.trim()?.ifBlank { null }
    }
}
