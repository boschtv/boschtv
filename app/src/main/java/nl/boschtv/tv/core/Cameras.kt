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
    CADILLAC("Cadillac", 0xFFD4C08A, "cadillac"),
}

/** One camera, read from the name of its channel. A driver has a [code] ("VER"), a [driver] and a [team]. */
data class RaceCamera(val kind: CameraKind, val code: String = "", val driver: String = "", val team: RaceTeam? = null)

/** A channel and the camera it carries. */
data class CameraOn<T>(val camera: RaceCamera, val channel: T)

/**
 * The cameras of one provider group. [drivers] come team by team, in the order the provider first names the
 * teams.
 */
data class CameraSet<T>(val broadcast: T?, val extras: List<CameraOn<T>>, val drivers: List<CameraOn<T>>) {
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

    /** The fewest drivers in a group that make it a set of cameras: one name that happens to end in "Williams" is none. */
    private const val DRIVERS = 3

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
        return CameraSet(
            read.firstOrNull { it.camera.kind == CameraKind.MAIN }?.channel, extras,
            if (enough) drivers.groupBy { it.camera.team }.values.flatten() else emptyList(),
        )
    }
}
