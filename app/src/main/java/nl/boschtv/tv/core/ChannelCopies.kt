package nl.boschtv.tv.core

import java.text.Normalizer

/**
 * What one copy of a channel is, read from its name: its picture class ([tier]: 1 SD, 2 HD, 3 Full HD,
 * 4 4K, 5 8K), whether the name said so ([labelled]), and what else it says ([extras]: "HEVC", "50 fps", a backup).
 */
data class CopyQuality(val tier: Int, val labelled: Boolean, val extras: List<String>, val backup: Boolean) {
    /** Higher is better; a copy that calls itself a backup comes after its equal. */
    val score: Int get() = tier * 10 + (if (labelled) 1 else 0) - (if (backup) 5 else 0)
}

/**
 * What is known of a copy beyond its name: the height of the picture it really sends ([lines], 0 until it has
 * played), the languages of its sound when it has several tracks ([heard]; the tag of a single track is often
 * the channel's country) and the language the viewer says is spoken ([spoken]).
 */
data class CopyFact(val lines: Int = 0, val heard: List<String> = emptyList(), val spoken: String? = null) {
    val languages: List<String> get() = spoken?.let { listOf(it) } ?: heard
    /** The picture class as [CopyQuality.tier] has it, 0 when not known. */
    val tier: Int get() = when { lines <= 0 -> 0; lines >= 2900 -> 5; lines >= 1800 -> 4; lines >= 900 -> 3; lines >= 650 -> 2; else -> 1 }

    /** How it comes in line for a viewer who speaks [home]: theirs by their own word first, one in another language last. */
    fun rank(home: String?): Int = when { home == null -> 1; spoken == home -> 0; languages.isEmpty() || home in languages -> 1; else -> 2 }

    companion object {
        /** The height of a picture as a 16:9 one: 3840x1600 is 4K. */
        fun lines(width: Int, height: Int): Int = maxOf(height, width * 9 / 16)
    }
}

/** A channel as the viewer sees it: one name, with every copy the provider lists of it. */
data class MergedChannel<T>(val key: String, val name: String, val copies: List<T>)

/**
 * Providers list a channel many times: "NPO 1 HD", "NPO 1 FHD", "NPO 1 4K", "NPO 1 SD", "NPO 1 HEVC",
 * "NPO 1 (B)", often each in a group of its own ("NL HD", "NL 4K"). The viewer sees the channel once and
 * picks the copy; these rules say which names are the same channel and what each copy is.
 */
object ChannelCopies {
    private val uhd = setOf("8k", "4k", "uhd", "2160p", "2160", "uhd4k")
    // "8K" copies are mostly 4K sent at a much higher bitrate, sometimes a real 8K picture: a class of their
    // own above 4K. A 4K TV starts on them; a box that can't decode one moves on to the 4K copy at once.
    private const val EIGHT_K = "8k"
    private val fhd = setOf("fhd", "1080p", "1080i", "1080", "fullhd")
    private val hd = setOf("hd", "720p", "720", "hq")
    private val sd = setOf("sd", "576p", "576i", "576", "480p", "lq")
    private val backups = setOf("backup", "bk", "bkp", "reserve")
    private val extraWords = mapOf(
        "hevc" to "HEVC", "h265" to "HEVC", "x265" to "HEVC", "h264" to "H.264", "avc" to "H.264",
        "50fps" to "50 fps", "60fps" to "60 fps", "25fps" to "25 fps", "raw" to "RAW", "hdr" to "HDR",
        "dv" to "Dolby Vision",
    )
    // Written apart in names, read as one word: "Full HD", "H.265", "50 FPS", "4K UHD".
    private val joined = listOf(
        Regex("""\bfull\s+hd\b""") to "fullhd", Regex("""\bh\s*\.?\s*26([45])\b""") to "h26$1",
        Regex("""\b(\d{2})\s*fps\b""") to "$1fps", Regex("""\bdolby\s+vision\b""") to "dv",
        // "(B)", "[B]": a backup copy. A bare B stays part of the name ("Plan B").
        Regex("""[(\[]\s*b\s*[)\]]""") to " backup ",
        // "8K+", "4K+": a quality mark with a plus, not a timeshift channel ("RTL 4 +1").
        Regex("""\b([48]k)\s*\+""") to "$1",
    )
    private val joinedRaw = listOf(
        Regex("""(?i)\bfull\s+hd\b""") to "FHD", Regex("""(?i)\bh\s*\.?\s*26([45])\b""") to "H26$1",
        Regex("""(?i)\b(\d{2})\s+fps\b""") to "$1FPS", Regex("""(?i)\bdolby\s+vision\b""") to "DV",
        Regex("""(?i)[(\[]\s*b\s*[)\]]""") to "(backup)",
        Regex("""(?i)\b([48]K)\s*\+""") to "$1",
    )
    private val tierPlus = Regex("""(?i)\b([48]K)\s*\+""")
    private val smallCaps = "ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘʀꜱᴛᴜᴠᴡʏᴢ".zip("abcdefghijklmnoprstuvwyz").toMap()
    private val marks = Regex("""\p{Mn}+""")
    private val split = Regex("""[^a-z0-9+]+""")
    private val anyScript = Regex("""[^\p{L}\p{Nd}+]+""")
    private val trimEdges = Regex("""^[\s|┃:\-–•_/]+|[\s|┃:\-–•_/(\[]+$""")

    private fun words(name: String): List<String> {
        // NFKD makes the small capitals some providers use ("ᴴᴰ", "ʰᵉᵛᶜ") ordinary letters.
        // Small capitals ("ʜᴅ", "ꜰʜᴅ") have no such form: they are mapped by hand.
        val plain = name.map { smallCaps[it] ?: it }.joinToString("")
        var s = marks.replace(Normalizer.normalize(plain, Normalizer.Form.NFKD), "").lowercase()
        for ((re, to) in joined) s = re.replace(s, to)
        val latin = s.split(split).filter { it.isNotEmpty() }
        // "شبکه ۳ HD": nothing but its number and quality is in Latin letters, so its own script names it.
        if (latin.any { w -> !isQualityWord(w) && w.any { it in 'a'..'z' } } || s.none { it.isLetter() && it !in 'a'..'z' }) return latin
        return Titles.plainScript(s).split(anyScript).filter { it.isNotEmpty() }
    }

    private fun isQualityWord(w: String) = w in uhd || w in fhd || w in hd || w in sd || w in extraWords

    /** The channel's name without what only one copy says: "NPO 1 FHD" -> "NPO 1", "RTL 4 ᴴᴰ (B)" -> "RTL 4". */
    fun base(name: String): String {
        // Keep the provider's own spelling: drop whole words that are quality or backup marks, in any case.
        var s = name
        for ((re, to) in joinedRaw) s = re.replace(s, to)
        val kept = Regex("""\S+""").findAll(s).map { it.value }.filterIndexed { i, t ->
            val ws = words(t)
            !(ws.isNotEmpty() && ws.all { isQualityWord(it) || (i > 0 && it in backups) })
        }
        return trimEdges.replace(kept.joinToString(" "), "").ifBlank { name.trim() }
    }

    /**
     * One channel written two ways: "ESPN" and "ESPN 1" with the same guide ([families] as family and guide id).
     * Gives each such family the one it joins ("0/espn" to "0/espn1").
     */
    fun numberOne(families: List<Pair<String, String?>>): Map<String, String> {
        val out = HashMap<String, String>()
        families.filter { !it.second.isNullOrBlank() }.groupBy({ it.second!! }, { it.first }).values.forEach { list ->
            val set = list.toSet()
            for (f in set) if ("${f}1" in set) out[f] = "${f}1"
        }
        return out
    }

    /** [key] within a country ([ContentPrefs.prefix]): what [nl.boschtv.tv.data.db.ChannelEntity.family] holds. */
    fun family(country: String, name: String) = "$country/" + key(name)

    /** One spelling for every copy of a channel: "NPO 1 HD", "npo1 fhd" and "NPO 1 ᴴᴰ" all give "npo1". */
    fun key(name: String): String {
        val ws = words(tierPlus.replace(name, "$1").replace("+", " plus "))
        val kept = ws.filterIndexed { i, w -> !isQualityWord(w) && !(w in backups && i > 0) }
        return (kept.ifEmpty { ws }).joinToString("")
    }

    fun quality(name: String): CopyQuality {
        val ws = words(name)
        val tier = when {
            EIGHT_K in ws -> 5
            ws.any { it in uhd } -> 4
            ws.any { it in fhd } -> 3
            ws.any { it in hd } -> 2
            ws.any { it in sd } -> 1
            else -> 2
        }
        val labelled = ws.any { it in uhd || it in fhd || it in hd || it in sd }
        val extras = ws.mapNotNull { extraWords[it] }.distinct()
        val backup = ws.withIndex().any { (i, w) -> w in backups && i > 0 }
        return CopyQuality(tier, labelled, extras, backup)
    }

    /**
     * Gathers the copies of each channel, in the order the channels first appear. [scope] keeps apart what
     * shares a name but is not the same channel (the British "Discovery" next to the Dutch one).
     */
    fun <T> merge(items: List<T>, name: (T) -> String, scope: (T) -> String = { "" }): List<MergedChannel<T>> {
        val byKey = LinkedHashMap<String, MutableList<T>>()
        val names = HashMap<String, String>()
        for (it in items) {
            val n = name(it)
            val k = scope(it) + "/" + key(n)
            byKey.getOrPut(k) { ArrayList() } += it
            names.putIfAbsent(k, base(n))
        }
        return byKey.map { (k, list) -> MergedChannel(k, names.getValue(k), list) }
    }

    /**
     * The copies in the order to try them: [preferredTier] (what the viewer last chose) or else the best the
     * screen shows ([maxTier]: Full HD on a Full HD screen, where a 4K copy only costs bandwidth); then the
     * sharper ones that remain, best first. A copy that failed goes to the back of the line, not out of it.
     * Names promise more than they send ("8K" that is 1080p): the copies that have played ([fact]) are put among
     * themselves by what they sent, the others keep their place. The language of the viewer ([home]) goes before it all.
     */
    fun <T> order(copies: List<T>, name: (T) -> String, maxTier: Int, preferredTier: Int? = null, fact: (T) -> CopyFact = { CopyFact() }, home: String? = null): List<T> {
        val cap = preferredTier ?: maxTier
        val q = copies.associateWith { quality(name(it)) }
        val within = copies.filter { q.getValue(it).tier <= cap }.sortedByDescending { q.getValue(it).score }
        val above = copies.filter { q.getValue(it).tier > cap }.sortedBy { q.getValue(it).score }
        val line = within + above
        val played = line.filter { fact(it).tier > 0 }.sortedBy { fact(it).tier.let { t -> if (t <= cap) -t else t } }.iterator()
        return line.map { if (fact(it).tier > 0) played.next() else it }.sortedBy { fact(it).rank(home) }
    }

    /** What tells copies apart, for the same names again with the next catalog: the name, and which of them with that name. */
    fun marks(names: List<String>): List<String> = numbered(names) { n, i -> "$n#$i" }

    /** "8K", "8K (2)": two versions that are called the same. */
    fun apart(labels: List<String>): List<String> = numbered(labels) { l, i -> "$l ($i)" }

    private fun numbered(list: List<String>, next: (String, Int) -> String): List<String> {
        val seen = HashMap<String, Int>()
        return list.map { val n = (seen[it] ?: 0) + 1; seen[it] = n; if (n == 1) it else next(it, n) }
    }

    /** What to call a copy in the choice of versions: "Full HD · HEVC", "4K", "HD · backup". [standard] for a plain name; [real]: what it sent when it played. */
    fun label(q: CopyQuality, standard: String, backupWord: String, real: Int = 0): String {
        val tier = if (real == 0 && !q.labelled) null else when (if (real > 0) real else q.tier) { 5 -> "8K"; 4 -> "4K"; 3 -> "Full HD"; 2 -> "HD"; else -> "SD" }
        val parts = listOfNotNull(tier) + q.extras + listOfNotNull(backupWord.takeIf { q.backup })
        return parts.joinToString(" · ").ifBlank { standard }
    }
}
