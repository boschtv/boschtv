package nl.boschtv.tv.core

/** One subtitle or audio track, as the file describes it. [language] is a code ("nl", "en-US"), [name] the file's own label. */
data class TrackInfo(val language: String?, val name: String?, val forced: Boolean = false, val hearingImpaired: Boolean = false)

/**
 * Makes sense of the long track lists of films taken from a streaming service (thirty subtitle
 * languages is normal): the viewer's languages come first, the rest goes behind "More languages".
 */
object TrackList {
    private val SDH = Regex("""\b(sdh|cc|hearing|hard of hearing|doven|slechthorend\w*|malentendants?|sordos|hörgeschädigte)\b""", RegexOption.IGNORE_CASE)
    private val FORCED = Regex("""\b(forced|foreign|gedwongen|forcé|forzados?)\b""", RegexOption.IGNORE_CASE)

    private val SPOKEN_OVER = Regex("""\b(commentary|commentaar|kommentar|commentaire|comentarios?|audio description|descriptive|described|audiodescri\w*|narrat\w*)\b""", RegexOption.IGNORE_CASE)

    /** Files often only say it in the track's name: "English [SDH]", "Dutch (Forced)". */
    fun hearingImpaired(name: String?) = name != null && SDH.containsMatchIn(name)
    fun forced(name: String?) = name != null && FORCED.containsMatchIn(name)
    /** A sound track with someone talking about the film, or describing it. */
    fun spokenOver(name: String?) = name != null && SPOKEN_OVER.containsMatchIn(name)

    /** Words in a track's name that tell nothing about it. */
    private val NOISE = setOf(
        "full", "sub", "subs", "subtitle", "subtitles", "ondertitel", "ondertitels", "ondertiteling", "untertitel", "titres", "subtítulos", "altyazı",
        "default", "normal", "regular", "text", "track", "audio", "srt", "subrip", "pgs", "ass", "ssa", "vobsub", "utf", "utf8", "und",
    )
    /** The same for the sound a film was made with, once the line says "(original)" itself: "English (original) · Original". */
    val ORIGINAL = listOf("original", "originale", "originales", "originals", "origineel", "originele", "originalton", "originalfassung", "orijinal", "version", "versie", "versión", "ov", "vo")
    private val WORD = Regex("""[\p{L}\p{N}'’]+""")
    private val ADDRESS = Regex("""https?:|www\.|\w\.(com|net|org|info|tv|to|me|cc|io)\b""", RegexOption.IGNORE_CASE)
    private const val EXTRA = 28

    /**
     * What a track's [name] says on top of its language: "Commentary" in "English Commentary (Full)". Null when
     * that is nothing: the language once more ([own]: its names and codes, "Dutch", "Nederlands", "nld"), a word
     * like "Subtitles", a number, or the address of who made it.
     */
    fun extra(name: String?, own: Collection<String>): String? {
        if (name == null || ADDRESS.containsMatchIn(name)) return null
        val drop = own.flatMap { n -> WORD.findAll(n.lowercase()).map { it.value } }.toSet() + NOISE
        val words = WORD.findAll(name).toList()
        val first = words.indexOfFirst { it.value.lowercase() !in drop }
        if (first < 0) return null
        val last = words.indexOfLast { it.value.lowercase() !in drop }
        var said = if (first == 0 && last == words.lastIndex) name.trim() else name.substring(words[first].range.first, words[last].range.last + 1)
        for ((open, close) in listOf('(' to ')', '[' to ']')) if (said.count { it == open } > said.count { it == close }) said += close
        if (said.all { it.isDigit() }) return null
        if (said.length <= EXTRA) return said
        return said.take(EXTRA).let { cut -> cut.substring(0, cut.lastIndexOf(' ').takeIf { it > EXTRA / 2 } ?: cut.length) }.trimEnd(' ', '-', ',', '(', '[', '.', ':') + "…"
    }

    private val TAGS = Regex("""<[^>]*>|\{[^}]*\}""")
    private val SOUND = Regex("""^[-–\s]*[\[(]\s*[\p{L}♪][^\])]*[\])]|^[-–\s]*[♪♫][♪♫\s]*$""")

    /** A line only subtitles for the hard of hearing have: "[door slams]", "(SIGHS) No.", "♪♪". */
    fun soundLine(text: String): Boolean = SOUND.containsMatchIn(TAGS.replace(text, "").trim())

    private fun code(language: String?) = language?.substringBefore('-')?.lowercase()

    /** Whether a track is in one of the viewer's languages ([preferred], most wanted first). */
    fun wanted(t: TrackInfo, preferred: List<String>) = code(t.language) in preferred

    /**
     * The order to show [tracks] in, as positions in the given list: the viewer's languages first, in the
     * order of [preferred]; within a language the plain track, then the one for the hard of hearing, then
     * the one with only the foreign dialogue; everything else after that, in the file's own order.
     */
    fun order(tracks: List<TrackInfo>, preferred: List<String>): List<Int> = tracks.indices.sortedWith(
        compareBy<Int> { i -> preferred.indexOf(code(tracks[i].language)).let { if (it < 0) preferred.size else it } }
            .thenBy { i -> if (wanted(tracks[i], preferred)) (if (tracks[i].forced) 2 else if (tracks[i].hearingImpaired) 1 else 0) else 0 }
            .thenBy { it })

    /**
     * Which tracks go behind "More languages": those not in the viewer's languages. A short list, or one
     * with nothing in the viewer's languages, is simply shown whole.
     */
    fun folded(tracks: List<TrackInfo>, preferred: List<String>): Set<Int> {
        if (tracks.size <= 6 || tracks.none { wanted(it, preferred) }) return emptySet()
        return tracks.indices.filterNot { wanted(tracks[it], preferred) }.toSet()
    }

    /**
     * The sound a dubbed file starts with: the track in the dub's own language ([spoken], all its spellings),
     * else the first one the file gives no language (the dub is often the unmarked one, next to an "English"
     * that is marked). Null: nothing to go by, the file's own default plays.
     */
    fun dub(tracks: List<TrackInfo>, spoken: List<String>): Int? =
        tracks.indices.firstOrNull { wanted(tracks[it], spoken) }
            ?: tracks.indices.firstOrNull { code(tracks[it].language).let { c -> c == null || c == "und" } }

    /** Labels that would read the same get a number: "English", "English 2". */
    /** "nl" for "nl-BE"; null for a tag that names no language ("und", "qaa"). */
    fun spoken(tag: String?): String? = tag?.lowercase()?.substringBefore('-')?.substringBefore('_')
        ?.takeIf { it.length in 2..3 && it !in setOf("und", "unk", "zxx", "mis", "mul") && !(it.length == 3 && it[0] == 'q') }

    fun distinct(labels: List<String>): List<String> {
        val seen = HashMap<String, Int>()
        return labels.map { l -> val n = (seen[l] ?: 0) + 1; seen[l] = n; if (n == 1) l else "$l $n" }
    }
}
