package nl.boschtv.tv.player

import nl.boschtv.tv.data.xtream.USER_AGENT
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.io.OutputStream

/**
 * A goal or a card fetched from the provider's catch-up to the box, so it can play next to the show being
 * watched without holding a stream of its own. Catch-up comes as an HLS list of pieces (a minute each at
 * some providers); only the pieces around the moment are fetched, and of a long piece only the part that
 * is needed.
 */
object ClipFetch {
    data class Piece(val url: HttpUrl, val start: Long, val length: Long)

    /** Extra on either side of the clip: a piece cut in the middle starts on the next whole picture. */
    private const val MARGIN_BEFORE = 3_000L
    private const val MARGIN_AFTER = 2_000L
    /** A piece shorter than this is fetched whole: cutting it saves little. */
    private const val CUT_FROM = 10_000L
    private const val TS_PACKET = 188L
    private val bandwidth = Regex("[:,]BANDWIDTH=(\\d+)")

    /** The pieces of an HLS list, with where each starts (ms from the start of the list). */
    internal fun pieces(base: HttpUrl, playlist: String): List<Piece> {
        val out = ArrayList<Piece>()
        var t = 0L
        var dur = 0L
        for (raw in playlist.lineSequence()) {
            val l = raw.trim()
            when {
                l.startsWith("#EXTINF:") -> dur = ((l.removePrefix("#EXTINF:").substringBefore(',').trim().toDoubleOrNull() ?: 0.0) * 1000).toLong()
                l.isEmpty() || l.startsWith("#") -> Unit
                else -> { base.resolve(l)?.let { out += Piece(it, t, dur) }; t += dur }
            }
        }
        return out
    }

    /** A list of qualities instead of pieces: the sharpest one (by the bandwidth it says; the first when it says none). */
    internal fun variant(base: HttpUrl, playlist: String): HttpUrl? {
        if ("#EXT-X-STREAM-INF" !in playlist) return null
        var rate: Long? = null
        val found = ArrayList<Pair<Long, String>>()
        for (l in playlist.lineSequence().map { it.trim() }) {
            if (l.startsWith("#EXT-X-STREAM-INF")) rate = bandwidth.find(l)?.groupValues?.get(1)?.toLongOrNull() ?: 0L
            else if (rate != null && l.isNotEmpty() && !l.startsWith("#")) { found += rate to l; rate = null }
        }
        return found.maxByOrNull { it.first }?.let { base.resolve(it.second) }
    }

    /** The pieces [from]..[to] (ms into the list) touch. */
    internal fun needed(pieces: List<Piece>, from: Long, to: Long): List<Piece> =
        pieces.filter { it.start < to && it.start + it.length > from }

    /** Where to cut a piece of [size] bytes to keep [from]..[to] of it (ms into the piece), on whole TS packets. */
    internal fun cut(size: Long, length: Long, from: Long, to: Long): LongRange {
        if (length <= 0 || size <= 0) return 0L until size
        val a = (size * from.coerceIn(0, length) / length).let { it - it % TS_PACKET }
        val b = (size * to.coerceIn(0, length) / length).let { minOf(size, it + TS_PACKET - it % TS_PACKET) }
        return a until maxOf(a, b)
    }

    /**
     * Writes [from]..[to] (ms into the catch-up at [url]) to [out]. False when the provider gave nothing
     * usable. Blocking: call it off the main thread.
     */
    fun fetch(http: OkHttpClient, url: String, from: Long, to: Long, out: File): Boolean {
        var list = url.toHttpUrlOrNull() ?: return false
        var text: String
        var hops = 0
        while (true) {
            val (final, body) = http.newCall(get(list)).execute().use { r ->
                if (!r.isSuccessful) return false
                r.request.url to (r.body?.string() ?: return false)
            }
            text = body; list = final
            list = variant(final, body)?.takeIf { hops++ < 2 } ?: break
        }
        val wanted = needed(pieces(list, text), from - MARGIN_BEFORE, to + MARGIN_AFTER)
        if (wanted.isEmpty()) return false
        var written = 0L
        out.outputStream().buffered(256 * 1024).use { o ->
            for (p in wanted) {
                val keep = (from - MARGIN_BEFORE - p.start).coerceAtLeast(0)..(to + MARGIN_AFTER - p.start).coerceAtMost(p.length)
                written += piece(http, p, keep.first, keep.last, o)
            }
        }
        return written > 64 * 1024
    }

    /**
     * One piece, or the part [from]..[to] (ms) of it; the bytes written. One request, read up to the end of
     * the part and then dropped: a real provider's catch-up server answered neither HEAD nor a byte range,
     * so the answer's own length says where the part is.
     */
    private fun piece(http: OkHttpClient, p: Piece, from: Long, to: Long, o: OutputStream): Long {
        val r = http.newCall(get(p.url)).execute()
        val whole = p.length < CUT_FROM || (from <= 0 && to >= p.length)
        val size = r.body?.contentLength() ?: -1L
        if (whole || size <= 0) return copy(r, 0, Long.MAX_VALUE, o)
        val range = cut(size, p.length, from, to)
        return copy(r, range.first, range.last + 1, o)
    }

    /** Copies bytes [skip]..[until] of the answer. */
    private fun copy(r: okhttp3.Response, skip: Long, until: Long, o: OutputStream): Long = r.use {
        if (!r.isSuccessful) return 0
        val input = r.body?.byteStream() ?: return 0
        val buf = ByteArray(64 * 1024)
        var pos = 0L
        var written = 0L
        while (pos < until) {
            val n = input.read(buf)
            if (n < 0) break
            val a = (skip - pos).coerceIn(0, n.toLong()).toInt()
            val b = (until - pos).coerceIn(0, n.toLong()).toInt()
            if (b > a) { o.write(buf, a, b - a); written += b - a }
            pos += n
        }
        written
    }

    private fun get(url: HttpUrl) = Request.Builder().url(url).header("User-Agent", USER_AGENT).build()
}

/**
 * The clips of one run, each from the first of its sources that has it. A copy whose catch-up turned out
 * missing is not asked again, and after [limit] misses no source is: a run of failed requests can get the
 * account refused by the provider for a while.
 */
class ClipTries(private val limit: Int = CLIP_MISSES) {
    private val dead = HashSet<Long>()
    var misses = 0
        private set

    fun first(sources: List<LiveSession.ClipSource>, fetch: (LiveSession.ClipSource) -> Boolean): Boolean {
        for (src in sources) {
            if (misses >= limit) return false
            if (src.copy in dead) continue
            if (fetch(src)) return true
            dead += src.copy
            misses++
        }
        return false
    }
}
