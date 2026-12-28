package nl.boschtv.tv.data.household

import nl.boschtv.tv.data.household.Opened.Damaged
import nl.boschtv.tv.data.household.Opened.Is
import nl.boschtv.tv.data.household.Opened.Newer
import java.io.ByteArrayOutputStream
import java.nio.charset.CodingErrorAction
import java.util.zip.Deflater
import java.util.zip.Inflater

/**
 * What is kept of a household, one item per profile, per title and per profile's favourite channels, and how two
 * versions of an item become one: the same as sync/format/items.ts, which contracts/sync/format.json checks.
 * Merging gives the same answer in any order and any number of times.
 *
 * Two times on everything: `at` is what the app shows and sorts by, `changed` is when somebody did it. They
 * differ: "mark as seen" keeps an old `at` on purpose. The newest `changed` wins. All times are the server's.
 *
 * A film or episode has two things that are each decided on their own: how far it was watched (the newest `changed`)
 * and whether it is finished (the newest `marked`). So watching a part of a finished episode on a device that did not
 * know it was finished leaves it finished, and taking the mark off counts everywhere.
 */
const val FORMAT = 1

/** No item gets near this; a made-up one must not fill the memory. */
private const val MAX_TEXT = 8 shl 20

/** A film (season and number -1) or an episode. */
data class Seen(
    val season: Int,
    val number: Int,
    val positionMs: Long,
    val durationMs: Long,
    val finished: Boolean,
    val at: Long,
    override val changed: Long,
    /** When it was finished, or when that was taken off again; 0: neither. Never later than [changed]. */
    val marked: Long = usualMark(finished, positionMs, changed),
) : Changed

/** What `marked` is when an item does not say: made by an app from before it, or simply this. */
fun usualMark(finished: Boolean, positionMs: Long, changed: Long): Long = if (finished || positionMs == 0L) changed else 0

/** Something that is on or off (My List: 1/0) or up, down or neither (thumbs: 1/-1/0). Off is kept, so that it wins. */
data class Mark(val value: Int, override val changed: Long) : Changed

data class Channel(val channel: String, val epgId: String?, val on: Boolean, val at: Long, override val changed: Long) : Changed

interface Changed { val changed: Long }

sealed interface Item { val profile: String }

data class TitleItem(
    override val profile: String,
    /** The app's key for it: "m:t123" or "m:n:name:2025". */
    val key: String,
    /** To find it again at a provider whose key for it is another one. */
    val name: String,
    val year: Int?,
    val tmdb: Long?,
    val seen: List<Seen>,
    val list: Mark?,
    val thumb: Mark?,
    /** Taken out of Continue watching at this moment. */
    val hidden: Long,
    /** Its history was erased at this moment: whatever was seen before is gone. */
    val cleared: Long,
) : Item

data class ProfileItem(
    /** The same on every device. */
    override val profile: String,
    val name: String,
    val avatar: String,
    val color: Int,
    val kids: Boolean,
    val createdAt: Long,
    override val changed: Long,
    val deleted: Boolean,
    /** "Clear watch history" at this moment, for every title. */
    val cleared: Long,
) : Item, Changed

data class ChannelsItem(override val profile: String, val channels: List<Channel>) : Item

fun idOf(ids: ByteArray, item: Item): String = when (item) {
    is ProfileItem -> itemId(ids, "profile" + NUL + item.profile + NUL)
    is ChannelsItem -> itemId(ids, "channels" + NUL + item.profile + NUL)
    is TitleItem -> itemId(ids, "title" + NUL + item.profile + NUL + item.key)
}

// ---- As bytes: a format number, then the sealed, deflated JSON. Short arrays, because an item can hold hundreds of episodes.

private fun bit(b: Boolean) = if (b) 1 else 0
private fun pack(m: Mark?): Any = if (m == null) 0 else listOf(m.value, m.changed)

private fun pack(s: Seen): List<Any> {
    val row = listOf(s.season, s.number, s.positionMs, s.durationMs, bit(s.finished), s.at, s.changed - s.at)
    return if (s.marked == usualMark(s.finished, s.positionMs, s.changed)) row else row + (s.changed - s.marked)
}

/** The item as the text that is kept, also on this device. */
fun packed(i: Item): String = json(
    when (i) {
        is ProfileItem -> listOf("p", i.profile, i.name, i.avatar, i.color, bit(i.kids), i.createdAt, i.changed, bit(i.deleted), i.cleared)
        is ChannelsItem -> listOf("c", i.profile, i.channels.map { listOf(it.channel, it.epgId, bit(it.on), it.at, it.changed - it.at) })
        is TitleItem -> listOf(
            "t", i.profile, i.key, i.name, i.year, i.tmdb, pack(i.list), pack(i.thumb), i.hidden, i.cleared,
            i.seen.map(::pack),
        )
    },
)

private fun Any?.long() = (this as Double).toLong()
private fun Any?.int() = (this as Double).toInt()
private fun Any?.on() = this == 1.0
private fun Any?.mark() = (this as? List<*>)?.let { Mark(it[0].int(), it[1].long()) }

/** Null when it is not an item. */
fun unpacked(text: String): Item? = runCatching {
    val j = parseJson(text) as List<*>
    when (j[0]) {
        "p" -> ProfileItem(
            j[1] as String, j[2] as String, j[3] as String, j[4].int(), j[5].on(), j[6].long(), j[7].long(), j[8].on(), j[9].long(),
        )
        "c" -> ChannelsItem(
            j[1] as String,
            (j[2] as List<*>).map { c -> c as List<*>; Channel(c[0] as String, c[1] as String?, c[2].on(), c[3].long(), c[3].long() + c[4].long()) },
        )
        "t" -> TitleItem(
            j[1] as String, j[2] as String, j[3] as String, j[4]?.int(), j[5]?.long(),
            list = j[6].mark(), thumb = j[7].mark(), hidden = j[8].long(), cleared = j[9].long(),
            seen = (j[10] as List<*>).map { s ->
                s as List<*>
                val seen = Seen(s[0].int(), s[1].int(), s[2].long(), s[3].long(), s[4].on(), s[5].long(), s[5].long() + s[6].long())
                if (s.size > 7) seen.copy(marked = seen.changed - s[7].long()) else seen
            },
        )
        else -> null
    }
}.getOrNull()

fun encode(lock: ByteArray, id: String, item: Item): ByteArray =
    byteArrayOf(FORMAT.toByte()) + seal(lock, deflate(packed(item).toByteArray()), "$FORMAT:$id")

sealed interface Opened {
    data class Is(val item: Item) : Opened

    /** Made by a newer app. Leave it alone and never save over it. */
    data object Newer : Opened

    /** Not ours, or changed on the way. */
    data object Damaged : Opened
}

fun decode(lock: ByteArray, id: String, data: ByteArray): Opened {
    val format = (data.firstOrNull() ?: return Damaged).toInt() and 255
    if (format > FORMAT) return Newer
    val plain = open(lock, data.copyOfRange(1, data.size), "$format:$id") ?: return Damaged
    val text = runCatching {
        Charsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT).decode(java.nio.ByteBuffer.wrap(inflate(plain))).toString()
    }.getOrNull()
    return text?.let(::unpacked)?.let(::Is) ?: Damaged
}

private fun deflate(b: ByteArray): ByteArray {
    val d = Deflater(9, true)
    try {
        d.setInput(b)
        d.finish()
        val out = ByteArrayOutputStream(b.size / 2 + 16)
        val part = ByteArray(8192)
        while (!d.finished()) out.write(part, 0, d.deflate(part))
        return out.toByteArray()
    } finally {
        d.end()
    }
}

private fun inflate(b: ByteArray): ByteArray {
    val d = Inflater(true)
    try {
        // One byte extra, which zlib asks for when there is no header around it.
        d.setInput(b.copyOf(b.size + 1))
        val out = ByteArrayOutputStream(b.size * 4)
        val part = ByteArray(8192)
        while (!d.finished()) {
            val n = d.inflate(part)
            check(n > 0 || d.finished()) { "cut off" }
            out.write(part, 0, n)
            check(out.size() <= MAX_TEXT) { "too big" }
        }
        return out.toByteArray()
    } finally {
        d.end()
    }
}

// ---- Merging

/** The newest; at the very same moment, the greater one as text, so that every device picks the same. */
private inline fun <T : Changed> newest(a: T, b: T, text: (T) -> List<Any?>): T = when {
    a.changed != b.changed -> if (a.changed > b.changed) a else b
    else -> if (json(text(a)) >= json(text(b))) a else b
}

private inline fun <T : Changed, K> eachNewest(a: List<T>, b: List<T>, key: (T) -> K, text: (T) -> List<Any?>): Collection<T> {
    val all = LinkedHashMap<K, T>()
    for (list in arrayOf(a, b)) for (v in list) {
        val k = key(v)
        val had = all[k]
        all[k] = if (had == null) v else newest(had, v, text)
    }
    return all.values
}

private fun marks(a: Mark?, b: Mark?): Mark? = if (a != null && b != null) newest(a, b) { listOf(it.value) } else a ?: b
private fun <T : Comparable<T>> greater(a: T?, b: T?): T? = if (a == null) b else if (b == null || a >= b) a else b

private fun both(a: Seen, b: Seen): Seen {
    val place = newest(a, b) { listOf(it.positionMs, it.durationMs, it.at) }
    val sign = if (a.marked != b.marked) (if (a.marked > b.marked) a else b) else if (a.finished) a else b
    return place.copy(finished = sign.finished, marked = sign.marked)
}

private fun allSeen(a: List<Seen>, b: List<Seen>, cleared: Long): List<Seen> {
    val all = LinkedHashMap<Pair<Int, Int>, Seen>()
    for (list in arrayOf(a, b)) for (s in list) {
        val k = s.season to s.number
        all[k] = all[k]?.let { both(it, s) } ?: s
    }
    return all.values.filter { it.changed > cleared }
        // A mark from before the history was erased is gone with it.
        .map { if (it.marked > cleared || (!it.finished && it.marked == 0L)) it else it.copy(finished = false, marked = 0) }
        .sortedWith(compareBy({ it.season }, { it.number }))
}

/** Two versions of the same item (the same id) as one. */
fun merge(a: TitleItem, b: TitleItem): TitleItem {
    val cleared = maxOf(a.cleared, b.cleared)
    return TitleItem(
        a.profile, a.key, name = greater(a.name, b.name)!!, year = greater(a.year, b.year), tmdb = greater(a.tmdb, b.tmdb),
        seen = allSeen(a.seen, b.seen, cleared),
        list = marks(a.list, b.list), thumb = marks(a.thumb, b.thumb),
        hidden = maxOf(a.hidden, b.hidden), cleared = cleared,
    )
}

fun merge(a: ProfileItem, b: ProfileItem): ProfileItem =
    // Deleting a profile is final: a change made elsewhere before that device heard of it does not bring it back.
    newest(a, b) { listOf(it.name, it.avatar, it.color, bit(it.kids)) }
        .copy(deleted = a.deleted || b.deleted, cleared = maxOf(a.cleared, b.cleared), createdAt = minOf(a.createdAt, b.createdAt))

fun merge(a: ChannelsItem, b: ChannelsItem): ChannelsItem = ChannelsItem(
    a.profile,
    eachNewest(a.channels, b.channels, { it.channel }) { listOf(bit(it.on), it.epgId, it.at) }.sortedBy { it.channel },
)

fun merge(a: Item, b: Item): Item = when {
    a is TitleItem && b is TitleItem -> merge(a, b)
    a is ProfileItem && b is ProfileItem -> merge(a, b)
    a is ChannelsItem && b is ChannelsItem -> merge(a, b)
    else -> error("not the same item")
}

/** What a device is called in "Your devices": [model], with [kind] of device it is always readable. */
fun deviceName(model: String, kind: String): String {
    val name = model.trim()
    if (name.isEmpty() || name.equals(kind, ignoreCase = true)) return kind
    return name.take(MAX_DEVICE_NAME - kind.length - 3).trim() + " (" + kind + ")"
}

/** As much as the server takes. */
const val MAX_DEVICE_NAME = 40
