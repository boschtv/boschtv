package nl.boschtv.tv.data.sport

/** How far a tournament is. [ROUND] has a number with it, [CARD] is a fight night's: no rounds there. */
enum class Stage { QUALIFYING, ROUND, QUARTER_FINAL, SEMI_FINAL, FINAL, CARD }

/**
 * One of the two in a [Bout]: a darts or tennis player, a fighter. [country] is a name ("Netherlands") and [flag]
 * its picture, both null for darts. [average] is a darts player's three-dart average in this match, [record] a
 * fighter's wins, losses and draws ("19-6-0"). [score] is in sets; [parts] the legs or games in each of them.
 * [seed] is a darts player's place in the seeding, null for who has none. [tiebreaks] has the points a tennis player
 * made in the tiebreak of each of [parts], null for a set without one.
 */
data class Side(
    val name: String,
    val shortName: String = name,
    val country: String? = null,
    val flag: String? = null,
    val average: Double? = null,
    val record: String? = null,
    val score: Int? = null,
    val parts: List<Int> = emptyList(),
    val winner: Boolean = false,
    val seed: Int? = null,
    val tiebreaks: List<Int?> = emptyList(),
) {
    /** The surname, for where there is little room: "van Gerwen", "Oliveira". */
    val last: String get() = name.split(' ').let { w ->
        // "Mayweather Jr." keeps the name it belongs to.
        val end = if (w.size > 2 && w.last().trimEnd('.').lowercase() in later) 2 else 1
        w.drop(w.indexOfFirst { it.firstOrNull()?.isLowerCase() == true }.takeIf { it > 0 } ?: (w.size - end)).joinToString(" ")
    }

    private companion object { val later = setOf("jr", "sr", "ii", "iii") }
}

/**
 * One match of a tournament or one fight of a night. A side is null as long as nobody knows who it will be.
 * [group] tells two draws apart, or is a fight's weight class ("Women's Singles", "Featherweight"); [court] is where,
 * and [card] what only a fight has.
 */
data class Bout(
    val id: String,
    val stage: Stage,
    val round: Int,
    val start: Long,
    val state: EventState,
    val one: Side?,
    val two: Side?,
    val group: String? = null,
    val court: String? = null,
    val card: OnCard? = null,
) {
    val sides: List<Side> get() = listOfNotNull(one, two)
}

/** What is played one after another with one ticket: an evening of darts, a day of tennis, a fight night. */
data class Session(val start: Long, val end: Long, val bouts: List<Bout>) {
    /** [end] is an estimate: begun and not all played yet is still going on, however long the matches take. */
    fun state(now: Long): EventState = when {
        now < start && bouts.none { it.state != EventState.PRE } -> EventState.PRE
        bouts.isNotEmpty() && bouts.all { it.state == EventState.DONE } -> EventState.DONE
        now < end -> EventState.LIVE
        now < end + OVERRUN && bouts.any { it.state != EventState.PRE } -> EventState.LIVE
        else -> EventState.DONE
    }

    /** How long after its estimated end it can still be on: a match nobody filled in the end of doesn't stay all night. */
    private companion object { const val OVERRUN = 3 * 3_600_000L }
}

/**
 * A player's way through the tournament: the matches they finished, first to last, each with their side of it and the
 * other's. [average] is over the matches that have one; [legs] is null when the legs of a match are not known.
 */
data class Run(val name: String, val played: List<Played>) {
    data class Played(val bout: Bout, val own: Side, val other: Side)

    val average: Double? get() = played.mapNotNull { it.own.average }.takeIf { it.isNotEmpty() }?.average()
    val sets: Pair<Int, Int> get() = played.sumOf { it.own.score ?: 0 } to played.sumOf { it.other.score ?: 0 }
    val legs: Pair<Int, Int>? get() = if (played.isEmpty() || played.any { it.own.parts.isEmpty() }) null else played.sumOf { it.own.parts.sum() } to played.sumOf { it.other.parts.sum() }
}

/** A photo that is free to use, for who names [by] and its [licence] with it. */
data class Face(val url: String, val by: String, val licence: String)

/** What Wikipedia calls them, to tell one from another with the same name; [about] is in the description of each. */
enum class Trade(val title: String, val about: String) { DARTS("darts player", "darts player"), BOXER("boxer", "box") }

/** A player's tournament so far: the matches they [won] and their average over all of them. */
data class PlayerForm(val name: String, val played: Int, val won: Int, val average: Double)

/**
 * A darts or tennis tournament, or a fight night: one tile on the Live TV page, with everything in it. [words] are
 * what guides call it, folded; [credit] names the source where its licence asks for that and [updated] when that was
 * last changed. [bracket] has the last eight of a darts tournament in the order of the draw: four quarter-finals, two
 * semi-finals and the final. [highest] is how often a player finished a leg from 170, the most there is, and [perfect]
 * who threw a leg in nine darts.
 */
data class Tournament(
    val id: String,
    val name: String,
    val kind: SportKind,
    val place: String?,
    val words: List<String>,
    val sessions: List<Session>,
    val credit: String? = null,
    val updated: Long? = null,
    val bracket: List<Bout> = emptyList(),
    val highest: Map<String, Int> = emptyMap(),
    val perfect: Set<String> = emptySet(),
) {
    /** False for a night only the guide knows: channels and a time, no card and no results. */
    val known: Boolean get() = averages.isNotEmpty() || sessions.any { it.bouts.isNotEmpty() }

    /** How far [s] is: one that runs late is over at the latest when the next begins. */
    private fun state(s: Session, now: Long): EventState =
        if (now >= s.end && sessions.any { it.start > s.start && it.start <= now }) EventState.DONE else s.state(now)

    /** The session it is about at [now]: the one that is on, else the next, else the last one. */
    fun session(now: Long): Session? = sessions.firstOrNull { state(it, now) != EventState.DONE } ?: sessions.lastOrNull()

    /**
     * The session the tile is for: one that just ended stays for as long as its result is news, unless the next
     * has begun or is close.
     */
    private fun tile(now: Long): Session? {
        val next = sessions.firstOrNull { state(it, now) != EventState.DONE }
        val last = sessions.lastOrNull { state(it, now) == EventState.DONE }
        return when {
            next == null -> last
            last != null && state(next, now) == EventState.PRE && now - last.end < 2 * HOUR && next.start - now > 2 * HOUR -> last
            else -> next
        }
    }

    fun event(now: Long): SportEvent? {
        val s = tile(now) ?: return null
        return SportEvent(id, Sport.TOURNAMENT, league = id, leagueName = name, start = s.start, end = s.end, state = state(s, now), clock = "", tournament = this)
    }

    /** What is being played, else what comes next: what the tile has room for. */
    fun next(now: Long): List<Bout> {
        val bouts = session(now)?.bouts.orEmpty()
        // Darts has one stage: what comes before a match that has begun is over, also without its result.
        val begun = if (kind == SportKind.DARTS) bouts.indexOfLast { it.state != EventState.PRE } + 1 else 0
        return bouts.filter { it.state == EventState.LIVE } + bouts.drop(begun).filter { it.state == EventState.PRE && it.sides.size == 2 }
    }

    /** The match to name on the tile: a night's main event, else what is played now or next, else the last one of a session that is over. Says nothing about a result. */
    fun featured(now: Long): Bout? {
        val s = tile(now) ?: return null
        return when {
            kind == SportKind.FIGHTING -> s.bouts.lastOrNull()
            state(s, now) == EventState.DONE -> s.bouts.lastOrNull { it.sides.size == 2 }
            else -> next(now).firstOrNull()
        }
    }

    /** What is played right before [b] on the same stage, so that [b] starts when it ends and not at the session's time. Darts has one stage; elsewhere null. */
    fun before(b: Bout): Bout? {
        if (kind != SportKind.DARTS) return null
        val bouts = sessions.firstOrNull { s -> s.bouts.any { it.id == b.id } }?.bouts ?: return null
        return bouts.getOrNull(bouts.indexOfFirst { it.id == b.id } - 1)
    }

    /** Who meets in [featured], by their surnames: "Smith – Bunting". */
    fun pair(now: Long): String? = featured(now)?.let { b -> val one = b.one; val two = b.two; if (one != null && two != null) "${one.last} – ${two.last}" else null }

    /** What [name] played up to and with [until], or everything so far. */
    fun run(name: String, until: Bout? = null): Run {
        val all = sessions.flatMap { it.bouts }.filter { b -> b.state == EventState.DONE && b.sides.size == 2 && b.sides.any { it.name == name } }
            .sortedWith(compareBy({ it.stage }, { it.round }))
            .map { b -> if (b.one!!.name == name) Run.Played(b, b.one, b.two!!) else Run.Played(b, b.two!!, b.one) }
        return Run(name, if (until == null) all else all.filter { p -> compareValuesBy(p.bout, until, { it.stage }, { it.round }) <= 0 })
    }

    /**
     * The match a panel about [s] opens with: what is played now, else what comes next in it, else the last that was
     * played in it. Only then one of another session. Always with both players known.
     */
    fun opening(s: Session?): Bout? {
        val bouts = s?.bouts.orEmpty()
        val begun = bouts.indexOfLast { it.state != EventState.PRE } + 1
        val two = { b: Bout -> b.sides.size == 2 }
        return bouts.firstOrNull { it.state == EventState.LIVE && two(it) }
            ?: bouts.drop(begun).firstOrNull(two)
            ?: bouts.lastOrNull { it.state == EventState.DONE && two(it) }
            ?: sessions.flatMap { it.bouts }.let { all -> all.firstOrNull { it.state == EventState.PRE && it.start > (s?.start ?: 0) && two(it) } ?: all.lastOrNull { it.state == EventState.DONE && two(it) } }
    }

    /** The players by their average, best first: those still in it and those who are out alike. */
    val averages: List<PlayerForm> get() = sessions.flatMap { it.bouts }.filter { it.state == EventState.DONE }.flatMap { it.sides }
        .filter { it.average != null }.groupBy { it.name }
        .map { (name, all) -> PlayerForm(name, all.size, all.count { it.winner }, all.mapNotNull { it.average }.average()) }
        .sortedByDescending { it.average }

    /** The rounds that have matches, first to last, each with its matches in the order they are played. */
    val rounds: List<Pair<Pair<Stage, Int>, List<Bout>>> get() = sessions.flatMap { it.bouts }.groupBy { it.stage to it.round }.toList()
        .sortedWith(compareBy({ it.first.first }, { it.first.second }))

    private companion object { const val HOUR = 3_600_000L }
}
