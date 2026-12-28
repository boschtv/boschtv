package nl.boschtv.tv.core

/** What a channel of a race weekend shows. */
enum class CameraKind {
    /** An ordinary broadcast, with commentary. */
    MAIN,
    /** Where every car is on the track. */
    MAP,
    /** Lap times and sectors. */
    DATA,
    /** One picture that goes from car to car. */
    ONBOARDS,
    /** The camera in one driver's car. */
    DRIVER,
}

/** The teams on the grid: what to call them, their colour, and how providers write them (longest first). */
enum class RaceTeam(val title: String, val colour: Long, internal vararg val spellings: String) {
    RED_BULL("Red Bull Racing", 0xFF3671C6, "red bull racing", "redbull racing", "red bull", "redbull"),
    FERRARI("Ferrari", 0xFFE8002D, "scuderia ferrari", "ferrari"),
    MERCEDES("Mercedes", 0xFF27F4D2, "mercedes amg", "mercedes"),
    MCLAREN("McLaren", 0xFFFF8000, "mclaren", "mc laren"),
    ASTON_MARTIN("Aston Martin", 0xFF229971, "aston martin", "aston"),
    ALPINE("Alpine", 0xFFFF87BC, "alpine"),
    WILLIAMS("Williams", 0xFF64C4FF, "williams"),
    HAAS("Haas", 0xFFB6BABD, "haas f1 team", "haas team", "haasteam", "haas"),
    // Its old name is still in many lists.
    RACING_BULLS("Racing Bulls", 0xFF6692FF, "racing bulls", "racig bulls", "alpha tauri", "alphatauri"),
    AUDI("Audi", 0xFFD0563F, "sauber audi", "kick sauber audi", "audi"),
    SAUBER("Sauber", 0xFF52E252, "kick sauber", "stake sauber", "sauber"),
    CADILLAC("Cadillac", 0xFFD4C08A, "cadillac");

    companion object {
        /** The team a table calls [name] ("Red Bull", "Haas F1 Team"). */
        fun of(name: String): RaceTeam? = Titles.fold(name).let { n -> entries.firstOrNull { t -> t.spellings.any { " $n ".contains(" $it ") } } }
    }
}

/** One camera, read from the name of its channel. A driver has a [code] ("VER"), a [driver] and a [team]. */
data class RaceCamera(val kind: CameraKind, val code: String = "", val driver: String = "", val team: RaceTeam? = null)

/** What you hear on a broadcast of the race: a [LANGUAGE], the [INTERNATIONAL] one, only the cars, or a commentator by [NAME]. */
enum class VoiceKind { LANGUAGE, INTERNATIONAL, NONE, NAME }

/** The commentary of a broadcast, with what it [said]: a language's code ("nl") or a name ("Olav Mol"). */
data class Voice(val kind: VoiceKind, val said: String = "")

/** A channel and the camera it carries. */
data class CameraOn<T>(val camera: RaceCamera, val channel: T)

/**
 * The cameras of one provider group. [drivers] come team by team, in the order the provider first names the
 * teams. [feeds] are the broadcasts to choose from, the same race with other commentary; [broadcast] is the one
 * the cameras belong to.
 */
data class CameraSet<T>(val broadcast: T?, val extras: List<CameraOn<T>>, val drivers: List<CameraOn<T>>, val feeds: List<T> = listOfNotNull(broadcast)) {
    val teams: List<List<CameraOn<T>>> get() = drivers.groupBy { it.camera.team }.values.toList()
    /** The order to step through them: the broadcast, the extra pictures, the drivers. */
    val all: List<T> get() = listOfNotNull(broadcast) + extras.map { it.channel } + drivers.map { it.channel }
}

/**
 * Providers list the cameras of a Formula 1 weekend as channels of their own: "VER VERSTAPPEN ┃ RED BULL
 * RACING", "F1 TV PRO | DATA CHANNEL", "MAP TRACKER". These rules say which channel is which camera, and
 * which ones belong together.
 */
object Cameras {
    private val race = Regex("""(?:^| )(?:f ?1|formula ?1|formula one|formule ?1|formel ?1)(?: |$)""")
    // Races of before, other classes and programmes about them: no picture of the race that is on now.
    private val other = Regex("""(?:^| )(?:replays?|herhaling(?:en)?|seasons?|seizoen(?:en)?|schema|kids|classics?|f ?[23]|formula ?[23]|formule ?[23]|formel ?[23]|(?:19|20)\d\d)(?: |$)""")
    private val map = Regex("""(?:^| )(?:tracker|track map|track position(?:s|ing)?)(?: |$)""")
    private val data = Regex("""(?:^| )(?:data channel|data|live timing|timing)(?: |$)""")
    private val onboards = Regex("""(?:^| )on ?boards?(?: |$)""")
    private val service = Regex("""^(?:f ?1 tv pro|f ?1 tv|f ?1)(?: |$)""")
    private val letters = Regex("""^[a-z ]+$""")
    private val teams = RaceTeam.entries.flatMap { t -> t.spellings.map { it to t } }.sortedByDescending { it.first.length }
    // Three letters before a name are the driver's code ("OSC PIASTRI"), except where they are a first name.
    private val firstNames = setOf("max", "leo", "jos", "jan", "tom", "ben", "sam", "dan", "jon", "jak", "kim")

    private val brackets = Regex("""[\[(]([^\])]*)[\])]""")
    private val international = setOf("int", "intl", "international", "world")
    private val languages = mapOf("nl" to "nl", "de" to "de", "fr" to "fr", "es" to "es", "pt" to "pt", "it" to "it", "pl" to "pl", "tr" to "tr",
        "ar" to "ar", "en" to "en", "eng" to "en", "uk" to "en")

    /** The fewest drivers in a group that make it a set of cameras: one name that happens to end in "Williams" is none. */
    private const val DRIVERS = 3

    /** Whether a group of channels called [name] is about Formula 1. */
    fun isRace(name: String): Boolean = Titles.fold(name).let { race.containsMatchIn(it) && !other.containsMatchIn(it) }

    /** The camera a channel called [name] carries; null for one that has nothing to do with a race. */
    fun read(name: String): RaceCamera? {
        val n = Titles.fold(name)
        if (n.isBlank()) return null
        driver(n)?.let { return it }
        if (other.containsMatchIn(n)) return null
        return when {
            map.containsMatchIn(n) -> RaceCamera(CameraKind.MAP)
            data.containsMatchIn(n) -> RaceCamera(CameraKind.DATA)
            onboards.containsMatchIn(n) -> RaceCamera(CameraKind.ONBOARDS)
            race.containsMatchIn(n) -> RaceCamera(CameraKind.MAIN)
            else -> null
        }
    }

    /**
     * What the catalog calls a channel. Elsewhere what stands in brackets says nothing about the channel itself,
     * but Formula 1's own broadcast is listed once per commentary, told apart there only: "F1 TV PRO HD [OLAV
     * MOL]", "F1 TV PRO (DE)". Kept, each is a channel of its own.
     */
    fun channelName(raw: String): String {
        val name = Titles.channel(raw)
        if (!brackets.containsMatchIn(raw) || !service.containsMatchIn(Titles.fold(name)) || read(name)?.kind != CameraKind.MAIN) return name
        // "[4K]", "[B]": a copy of the same broadcast.
        val said = brackets.findAll(raw).map { it.groupValues[1].trim() }.firstOrNull { Titles.fold(it).isNotEmpty() && ChannelCopies.key("f1 [$it]") != ChannelCopies.key("f1") }
        return if (said == null || Titles.fold(name).endsWith(" " + Titles.fold(said))) name else "$name · $said"
    }

    /** The commentary of Formula 1's own broadcast, from its channel's [name]; null when it doesn't say, and for any other channel. */
    fun voice(name: String): Voice? {
        val n = Titles.fold(ChannelCopies.base(name))
        if (!service.containsMatchIn(n)) return null
        val words = service.replace(n, "").split(' ').filter { it.isNotEmpty() && it != "live" }
        return when {
            words.isEmpty() || !letters.matches(words.joinToString(" ")) -> null
            "fx" in words -> Voice(VoiceKind.NONE)
            words.all { it in international } -> Voice(VoiceKind.INTERNATIONAL)
            words.size == 1 && words[0] in languages -> Voice(VoiceKind.LANGUAGE, languages.getValue(words[0]))
            else -> Voice(VoiceKind.NAME, words.joinToString(" ") { w -> w.replaceFirstChar { it.uppercaseChar() } })
        }
    }

    private fun driver(folded: String): RaceCamera? {
        val n = service.replace(folded, "").trim()
        val (spelling, team) = teams.firstOrNull { (s, _) -> n.endsWith(" $s") } ?: return null
        val said = n.removeSuffix(spelling).trim()
        if (!letters.matches(said)) return null
        var words = said.split(' ').filter { it.isNotEmpty() }
        if (words.size > 1) {
            val first = words.first()
            val code = first.length in 3..4 && words.drop(1).any { it.startsWith(first) }
            if (code || first.length == 3 && first !in firstNames) words = words.drop(1)
        }
        if (words.size > 3) return null
        val surname = words.last()
        return RaceCamera(CameraKind.DRIVER, surname.take(3).uppercase(), words.joinToString(" ") { w -> w.replaceFirstChar { it.uppercaseChar() } }, team)
    }

    /**
     * The cameras among the channels of one group; null when they are no set: fewer than [DRIVERS] drivers, and
     * not two different extra pictures either ("Timing" next to "Track positioning").
     */
    fun <T> set(channels: List<T>, name: (T) -> String): CameraSet<T>? {
        val read = channels.mapNotNull { ch -> read(name(ch))?.let { CameraOn(it, ch) } }
        val drivers = read.filter { it.camera.kind == CameraKind.DRIVER }.distinctBy { it.camera }
        val extras = read.filter { it.camera.kind in setOf(CameraKind.MAP, CameraKind.DATA, CameraKind.ONBOARDS) }
            .distinctBy { it.camera.kind }.sortedBy { it.camera.kind.ordinal }
        val enough = drivers.size >= DRIVERS
        if (!enough && extras.size < 2) return null
        val feeds = read.filter { it.camera.kind == CameraKind.MAIN }.map { it.channel }
        return CameraSet(feeds.firstOrNull(), extras, if (enough) drivers.groupBy { it.camera.team }.values.flatten() else emptyList(), feeds)
    }
}
