package nl.boschtv.tv.data.sport

enum class Sport { SOCCER, F1, TOURNAMENT, OTHER }

/** Which sport it is to look at: what a tile's own design goes by ([SportTile]). */
enum class SportKind {
    FOOTBALL, MOTORSPORT, TENNIS, DARTS, SNOOKER, CYCLING, GOLF, BASKETBALL, ICE_HOCKEY, HOCKEY, RUGBY, AMERICAN_FOOTBALL,
    FIGHTING, WINTER, ATHLETICS, OTHER,
}

enum class EventState { PRE, LIVE, DONE }

/** One side of a match. [aliases] are the other names guides use for the club ("Inter" for "Internazionale"). */
data class Team(
    val id: String,
    val name: String,
    val shortName: String,
    val abbreviation: String,
    val aliases: List<String>,
    val logo: String?,
    val score: Int?,
    /** The club's colours as ESPN has them ("e20520"), for its side of a tile; null where it has none. */
    val color: String? = null,
    val alternateColor: String? = null,
    /** Where an American club or a rugby club is from ("Edmonton"), for a guide that says no more than that. */
    val place: String? = null,
) {
    /** The words of each of its names, without FC and the like. Kept: every programme of the guide is held against them. */
    val names: List<List<String>> by lazy {
        aliases.map { a -> Names.fold(a).split(' ').filter { it.isNotEmpty() && it !in Names.clubWords } }.filter { it.isNotEmpty() }
    }

    /** The words of its name that only this club has. */
    val onlyIts: List<String> by lazy {
        listOf(name, shortName).flatMap { Names.fold(it).split(' ') }.filter { it.length >= 4 && it !in Names.clubWords && it !in Names.commonWords }
    }
}

enum class SessionKind { PRACTICE, QUALIFYING, SPRINT_QUALIFYING, SPRINT, RACE }

/** A driver's place in a session: [position] 1 is the fastest or the winner. */
data class Driver(val position: Int, val name: String, val shortName: String, val country: String?)

/**
 * One session of a Grand Prix weekend. [number] tells the practice sessions apart (1 to 3), 0 otherwise.
 * [order] is everyone from first to last, empty before the start; [lap] the one being driven, in a race.
 */
data class F1Session(
    val grandPrix: String,
    val kind: SessionKind,
    val number: Int,
    val name: String,
    val circuit: String?,
    val order: List<Driver>,
    val lap: Int? = null,
) {
    /** The podium, as far as there is one. */
    val top: List<Driver> get() = order.take(3)
}

/**
 * A match or an F1 session. [league] is ESPN's code ("ned.1", "uefa.champions", "f1"). [end] is an
 * estimate: ESPN only gives the start. [clock] is ESPN's own text ("61'", "HT", "FT"); empty before
 * the start. Soccer has [home] and [away], F1 has [f1], a tournament has [tournament].
 */
data class SportEvent(
    val id: String,
    val sport: Sport,
    val league: String,
    val leagueName: String,
    val start: Long,
    val end: Long,
    val state: EventState,
    val clock: String,
    val home: Team? = null,
    val away: Team? = null,
    val f1: F1Session? = null,
    /** A darts or tennis tournament or a fight night: [start] and [end] are then those of the session it is about now. */
    val tournament: Tournament? = null,
    /** Goals and cards so far, from the scoreboard: the minute, not yet the clock time ([Moment.at] is null). */
    val moments: List<Moment> = emptyList(),
) {
    /** Two sides against each other, with a score: football and the other team sports. */
    val teams: Boolean get() = home != null && away != null

    /** The break of a match: half time, or the match is over. */
    val atBreak: Boolean get() = state == EventState.DONE || clock.equals("HT", ignoreCase = true)

    /** In the second half (or at half time): the next break is full time. Read from ESPN's clock ("67'", "HT"), which only football has. */
    val secondHalf: Boolean get() = sport == Sport.SOCCER && (clock.equals("HT", ignoreCase = true) ||
        (Regex("""\d+""").find(clock)?.value?.toIntOrNull() ?: 0).let { it > 45 && !clock.startsWith("45'") })

    val title: String
        get() = f1?.let { "${it.grandPrix} · ${it.name}" } ?: tournament?.name ?: "${home?.name.orEmpty()} - ${away?.name.orEmpty()}"
}

/** Numbers for one side of a match; null where ESPN has none (yet). */
data class SideStats(
    val possession: Double?,
    val shots: Int?,
    val onTarget: Int?,
    val corners: Int?,
    val fouls: Int?,
    val yellowCards: Int?,
    val redCards: Int?,
    val offsides: Int? = null,
    val saves: Int? = null,
    val blocked: Int? = null,
    val passes: Tries? = null,
    val crosses: Tries? = null,
    val longBalls: Tries? = null,
    val tackles: Tries? = null,
    val interceptions: Int? = null,
    val clearances: Int? = null,
)

/** Something tried [all] times that worked [good] times: passes that arrived, tackles that were won. */
data class Tries(val good: Int, val all: Int) {
    /** What part worked, 0 to 100; null when nothing was tried. */
    val percent: Int? get() = if (all <= 0) null else Math.round(100.0 * good / all).toInt()
}

enum class ShotEnd { GOAL, TARGET, OFF, BLOCKED }

/**
 * A shot and where it was taken: [x] 0 to 100 towards the goal that is attacked, [y] 0 to 100 from the right of the side
 * that attacks to its left. [minute] as ESPN writes it ("45'+3'").
 */
data class Shot(val minute: String, val player: String, val home: Boolean, val end: ShotEnd, val x: Double, val y: Double)

enum class Form { WON, DRAWN, LOST }

/** [minute] as ESPN writes it ("45'+3'"). */
data class Goal(val minute: String, val scorer: String, val home: Boolean, val penalty: Boolean, val ownGoal: Boolean)

data class RedCard(val minute: String, val player: String, val home: Boolean)

enum class MomentKind { GOAL, YELLOW, RED }

/**
 * A goal or a card, with the clock time it happened ([at], from ESPN's "wallclock"): what a replay
 * jumps back to on a channel with catch-up. [at] is null where ESPN gives no time.
 */
data class Moment(val kind: MomentKind, val minute: String, val player: String, val home: Boolean, val at: Long?,
                  val penalty: Boolean = false, val ownGoal: Boolean = false)

data class MatchStats(val home: SideStats, val away: SideStats, val goals: List<Goal>, val redCards: List<RedCard>,
                      /** Goals and cards in the order they happened. */ val moments: List<Moment> = emptyList(),
                      /** From about an hour before the start; null until then. */ val homeLineUp: LineUp? = null, val awayLineUp: LineUp? = null,
                      /** Every shot in the order they came; empty where ESPN has no positions. */ val shots: List<Shot> = emptyList(),
                      /** Each side's matches before this one, at most five, the last one last. */ val homeForm: List<Form> = emptyList(), val awayForm: List<Form> = emptyList())

/** Who plays for one side: [rows] from the goalkeeper forward, each from left to right as the side itself sees it. */
data class LineUp(val formation: String?, val rows: List<List<Player>>, val bench: List<Player>, /** The shirt, "ffffff". */ val color: String?,
                  /** The second colour of the shirt. */ val trim: String? = null, /** Plays in the home shirt, the one everybody knows. */ val homeKit: Boolean = false, val teamId: String = "") {
    /** Whether nearly everyone has a photo. A few photos between shirts would look broken: then it is shirts for all. */
    val photos: Boolean get() = rows.flatten().let { all -> all.isNotEmpty() && all.count { it.photo != null } >= all.size - 2 }
}

/** [off] and [on]: the minute he was replaced or came on. [forName]: whom he came on for. */
data class Player(val name: String, val shortName: String, val number: String?, val off: String? = null, val on: String? = null, val forName: String? = null,
                  val goals: Int = 0, val yellow: Boolean = false, val red: Boolean = false, val photo: String? = null)

/** A line of a league table. [note] is what the place leads to ("Champions League", "Relegation"). */
data class TableRow(
    val rank: Int,
    val team: String,
    val shortName: String,
    val abbreviation: String,
    val logo: String?,
    val played: Int,
    val won: Int,
    val drawn: Int,
    val lost: Int,
    val goalsFor: Int,
    val goalsAgainst: Int,
    val points: Int,
    val note: String?,
    val teamId: String = "",
    /** Lost after extra time, which ice hockey counts apart. */
    val lostLate: Int = 0,
) {
    val goalDifference: Int get() = goalsFor - goalsAgainst
}

/**
 * One table of a competition: most have one, American leagues one for each half of the country ([short]: "East").
 * [season] is ESPN's year for it, [seasonName] how it is written ("2026–27").
 */
data class TableGroup(val name: String, val short: String, val season: Int?, val seasonName: String?, val rows: List<TableRow>)

/** A driver or a team in the championship. [abbreviation] is the three-letter code ("VER"), when ESPN has one. */
data class Standing(val rank: Int, val name: String, val abbreviation: String?, val points: Int)

data class F1Standings(val drivers: List<Standing>, val constructors: List<Standing>)

/**
 * A competition worth showing to a Dutch viewer. [path] is where ESPN keeps it ("rugby/180659"), for the sports that are
 * not football. [art] is where its logo is, with % for the version; null for one without a logo that can be read.
 */
data class League(val code: String, val name: String, val path: String = "", val kind: SportKind = SportKind.FOOTBALL, val minutes: Int = 120, val art: String? = null) {
    /** Plays nearly every day: a month of it is too much to ask for at once. */
    val daily: Boolean get() = kind == SportKind.BASKETBALL || kind == SportKind.ICE_HOCKEY

    /** Its logo, small; [dark]: the version for a dark background. */
    fun logo(dark: Boolean): String? = art?.let { "https://a.espncdn.com/combiner/i?img=/${it.replace("%", if (dark) "500-dark" else "500")}&w=96&h=96&transparent=true" }
}

object Leagues {
    /** Dutch first, then the European cups, the big five, and the national-team tournaments (empty when not on). */
    val soccer = listOf(
        League("ned.1", "Eredivisie", art = "i/leaguelogos/soccer/%/11.png"),
        League("ned.2", "Keuken Kampioen Divisie", art = "i/leaguelogos/soccer/%/105.png"),
        League("ned.cup", "KNVB Beker", art = "i/leaguelogos/soccer/%/2196.png"),
        League("uefa.champions", "Champions League", art = "i/leaguelogos/soccer/%/2.png"),
        League("uefa.europa", "Europa League", art = "i/leaguelogos/soccer/%/2310.png"),
        League("uefa.europa.conf", "Conference League", art = "i/leaguelogos/soccer/%/20296.png"),
        League("eng.1", "Premier League", art = "i/leaguelogos/soccer/%/23.png"),
        League("esp.1", "LaLiga", art = "i/leaguelogos/soccer/%/15.png"),
        League("ger.1", "Bundesliga", art = "i/leaguelogos/soccer/%/10.png"),
        League("ita.1", "Serie A", art = "i/leaguelogos/soccer/%/12.png"),
        League("fra.1", "Ligue 1", art = "i/leaguelogos/soccer/%/9.png"),
        League("fifa.world", "World Cup", art = "i/leaguelogos/soccer/%/4.png"),
        League("uefa.euro", "European Championship", art = "i/leaguelogos/soccer/%/74.png"),
        League("uefa.nations", "Nations League", art = "i/leaguelogos/soccer/%/2395.png"),
        League("fifa.worldq.uefa", "World Cup qualifying", art = "i/leaguelogos/soccer/%/67.png"),
        League("uefa.euroq", "Euro qualifying", art = "i/leaguelogos/soccer/%/56.png"),
        League("uefa.super_cup", "UEFA Super Cup", art = "i/leaguelogos/soccer/%/1272.png"),
        League("fifa.friendly", "Friendly", art = "i/leaguelogos/soccer/%/53.png"),
    )

    val f1 = League("f1", "Formula 1", kind = SportKind.MOTORSPORT, art = "i/teamlogos/leagues/%/f1.png")

    /** The other team sports ESPN has with crests, colours and scores. [League.minutes] is about how long one takes on air. */
    val other = listOf(
        League("nba", "NBA", "basketball/nba", SportKind.BASKETBALL, 150, "i/teamlogos/leagues/%/nba.png"),
        League("nfl", "NFL", "football/nfl", SportKind.AMERICAN_FOOTBALL, 200, "i/teamlogos/leagues/%/nfl.png"),
        League("nhl", "NHL", "hockey/nhl", SportKind.ICE_HOCKEY, 160, "i/teamlogos/leagues/%/nhl.png"),
        League("rugby.sixnations", "Six Nations", "rugby/180659", SportKind.RUGBY, art = "guid/3c68c9b2-7e7c-3a78-9f96-cb954d22809d/logos/default-dark.png"),
        League("rugby.worldcup", "Rugby World Cup", "rugby/164205", SportKind.RUGBY),
        League("rugby.championship", "The Rugby Championship", "rugby/244293", SportKind.RUGBY),
        League("rugby.test", "Rugby Test Match", "rugby/289234", SportKind.RUGBY),
        League("rugby.champions", "Rugby Champions Cup", "rugby/271937", SportKind.RUGBY),
        League("rugby.urc", "United Rugby Championship", "rugby/270557", SportKind.RUGBY),
        League("rugby.prem", "Prem Rugby", "rugby/267979", SportKind.RUGBY),
        League("rugby.top14", "Top 14", "rugby/270559", SportKind.RUGBY),
    )

    /** The competition with this [code] ([SportEvent.league]), when it is one of these. */
    fun of(code: String): League? = (soccer + f1 + other).firstOrNull { it.code == code }

    /** What can be followed whole, and where a club to follow is picked from. */
    val toFollow: List<League> = listOf(f1) + soccer.filter { it.code in setOf("ned.1", "ned.2", "eng.1", "esp.1", "ger.1", "ita.1", "fra.1", "ned.cup", "uefa.champions", "uefa.europa", "uefa.europa.conf", "uefa.nations") } +
        other.filter { it.code in setOf("nba", "nfl", "nhl", "rugby.sixnations", "rugby.prem", "rugby.top14") }

    val topFive = setOf("eng.1", "esp.1", "ger.1", "ita.1", "fra.1")
    val tournaments = setOf("fifa.world", "uefa.euro", "uefa.nations", "fifa.worldq.uefa", "uefa.euroq")
}
