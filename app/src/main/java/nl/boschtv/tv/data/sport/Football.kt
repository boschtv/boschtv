package nl.boschtv.tv.data.sport

/** What the panel of a football match works out from the shots and the shirts. Pure rules, the same in both apps. */
object Football {
    /** The minute of "45'+3'" without what was added to it: 45. Null when there is none. */
    fun minute(text: String): Int? = Regex("\\d+").find(text)?.value?.toIntOrNull()

    /** Which five minutes [text] falls in, from 0: 5' is the last of the first, and added time stays with its half. */
    fun slot(text: String): Int? = minute(text)?.let { (maxOf(it, 1) - 1) / 5 }

    /** How many fives a match has: eighteen, and six more once there is extra time. */
    fun slots(stats: MatchStats): Int =
        if ((stats.shots.map { it.minute } + stats.moments.map { it.minute }).any { (minute(it) ?: 0) > 90 }) 24 else 18

    /** The shots of one side in every five minutes. */
    fun perSlot(stats: MatchStats, home: Boolean): List<Int> {
        val found = stats.shots.filter { it.home == home }.mapNotNull { slot(it.minute) }.groupingBy { it }.eachCount()
        return List(slots(stats)) { found[it] ?: 0 }
    }

    /** A goal or a card on the bar of its five minutes, [slot]: the [place]th there, from 0, counted from the bar. */
    data class Mark(val moment: Moment, val slot: Int, val place: Int)

    /** The goals and cards of one side, each on the bar of its five minutes; a goal stands closer to the bar than a card. */
    fun marks(stats: MatchStats, home: Boolean): List<Mark> {
        val taken = mutableMapOf<Int, Int>()
        val (goals, cards) = stats.moments.filter { it.home == home && slot(it.minute) != null }.partition { it.kind == MomentKind.GOAL }
        return (goals + cards).map {
            val at = slot(it.minute)!!.coerceAtMost(slots(stats) - 1)
            val place = taken[at] ?: 0
            taken[at] = place + 1
            Mark(it, at, place)
        }
    }

    data class Shooter(val name: String, val home: Boolean, val shots: Int, val goals: Int)

    /** Who shot most, at most [n] of them and only from two shots; who scored goes first among equals. */
    fun shooters(stats: MatchStats, n: Int = 3): List<Shooter> = stats.shots.filter { it.player.isNotBlank() }.groupBy { it.player to it.home }
        .map { (who, all) -> Shooter(who.first, who.second, all.size, all.count { it.end == ShotEnd.GOAL }) }
        .filter { it.shots > 1 }.sortedWith(compareByDescending<Shooter> { it.shots }.thenByDescending { it.goals }).take(n)

    enum class Pattern { PLAIN, STRIPES, HALVES, BAND, HOOPS, SLEEVES, SASH }

    /** The home shirts everybody knows, by ESPN's number of the club. The colours are those of the day. */
    private val patterns: Map<String, Pattern> = listOf(
        // Newcastle, Brighton, Brentford, Sunderland, Bournemouth, Crystal Palace
        "361 331 337 366 349 384 " +
            // Real Sociedad, Barcelona, Atletico, Alaves, Espanyol, Deportivo, Levante, Athletic, Malaga, Betis
            "89 83 1068 96 88 90 1538 93 99 244 " +
            // Inter, Juventus, Milan, Atalanta, Udinese, Bologna, Lecce; Porto; Trabzonspor, Fenerbahce
            "110 111 103 105 118 107 113 437 997 436 " +
            // PSV, Jong PSV, Willem II, Sparta, ADO, Heracles, FC Eindhoven
            "148 9983 156 151 2726 3708 3732" to Pattern.STRIPES,
        // Feyenoord, Genoa, Galatasaray
        "142 3263 432" to Pattern.HALVES,
        // Ajax, Jong Ajax, Paris
        "139 10597 160" to Pattern.BAND,
        // Sporting, De Graafschap
        "2250 144" to Pattern.HOOPS,
        // Arsenal, Aston Villa, Braga
        "359 362 2994" to Pattern.SLEEVES,
        // Rayo Vallecano
        "101" to Pattern.SASH,
    ).flatMap { (ids, p) -> ids.split(" ").map { it to p } }.toMap()

    /** A shirt: [main] and, for what is drawn on it, [second]; [edge] for the collar and the sleeves. All "#rrggbb". */
    data class Shirt(val pattern: Pattern, val main: String, val second: String, val edge: String) {
        /** Whether a number on it is dark: on a light shirt. */
        val darkNumber: Boolean get() = light(main) > 0.55 && (pattern == Pattern.PLAIN || pattern == Pattern.SLEEVES || light(second) > 0.55 || pattern == Pattern.HALVES)
    }

    fun shirt(l: LineUp): Shirt {
        val main = clean(l.color) ?: "#ffffff"
        val second = clean(l.trim)?.takeIf { it != main }
        val pattern = (if (l.homeKit && second != null) patterns[l.teamId] else null) ?: Pattern.PLAIN
        val edge = second ?: if (light(main) > 0.55) "#1c2340" else "#ffffff"
        // A white shirt with a band, whichever of the two ESPN names first.
        return if (pattern == Pattern.BAND && second != null && light(second) > 0.9) Shirt(pattern, second, main, main) else Shirt(pattern, main, second ?: main, edge)
    }

    /** The keeper's: always another colour than the rest wears. ESPN doesn't say which. */
    fun keeper(field: Shirt): Shirt {
        val (r, g, b) = parts(field.main)
        val yellowish = r > 150 && g > 130 && b < 120
        return if (yellowish) Shirt(Pattern.PLAIN, "#f08a3c", "#f08a3c", "#1c2340") else Shirt(Pattern.PLAIN, "#f2d14b", "#f2d14b", "#1c2340")
    }

    private fun clean(hex: String?): String? = hex?.removePrefix("#")?.lowercase()?.takeIf { Regex("[0-9a-f]{6}").matches(it) }?.let { "#$it" }

    private fun parts(hex: String): List<Int> = hex.removePrefix("#").chunked(2).map { it.toInt(16) }

    /** How light a colour looks, 0 to 1. */
    fun light(hex: String): Double = parts(hex).let { (r, g, b) -> (0.299 * r + 0.587 * g + 0.114 * b) / 255 }
}
