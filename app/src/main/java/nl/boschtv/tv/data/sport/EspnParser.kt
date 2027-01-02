package nl.boschtv.tv.data.sport

import nl.boschtv.tv.core.JsonObj
import nl.boschtv.tv.core.asObj
import java.time.OffsetDateTime

/**
 * Reads ESPN's JSON into our model. Kept apart from the network so tests can feed it recorded answers.
 * ESPN's API is unofficial: anything missing or odd is skipped rather than thrown.
 */
object EspnParser {
    private const val MIN = 60_000L

    /** A soccer scoreboard: one event per match. Postponed and cancelled matches are left out. */
    fun soccer(root: JsonObj, league: League? = null): List<SportEvent> = matches(root, league, Sport.SOCCER, 120)

    /** The scoreboard of another team sport ([Leagues.other]): the same, without goals and cards. */
    fun other(root: JsonObj, league: League): List<SportEvent> = matches(root, league, Sport.OTHER, league.minutes)

    /** The players of a club, as ESPN lists them: in one list, or by line (American football, ice hockey). */
    fun squad(root: JsonObj): List<Member> = root.list("athletes").mapNotNull { it.asObj() }
        .flatMap { a -> a.list("items").mapNotNull { it.asObj() }.ifEmpty { listOf(a) } }
        .mapNotNull { p ->
            val position = p.obj("position")?.let { it.str("displayName") ?: it.str("name") }
            val stats = p.obj("statistics")?.obj("splits")?.list("categories").orEmpty().mapNotNull { it.asObj() }.flatMap { it.list("stats") }.mapNotNull { it.asObj() }
            Member(
                id = p.str("id") ?: return@mapNotNull null,
                name = p.str("displayName") ?: return@mapNotNull null,
                number = p.str("jersey"),
                role = when (position) { "Goalkeeper" -> Role.KEEPER; "Defender" -> Role.DEFENDER; "Midfielder" -> Role.MIDFIELDER; "Forward" -> Role.FORWARD; else -> null },
                position = position,
                photo = p.obj("headshot")?.str("href"),
                goals = stats.firstOrNull { it.str("name") == "totalGoals" }?.int("value") ?: 0,
            )
        }.distinctBy { it.id }

    private fun matches(root: JsonObj, league: League?, sport: Sport, minutes: Int): List<SportEvent> {
        val lg = root.list("leagues").firstOrNull().asObj()
        return root.list("events").mapNotNull { it.asObj() }.mapNotNull { e ->
            // The season of a club has every match with its own competition.
            val own = e.obj("league")
            val code = league?.code ?: own?.str("slug") ?: lg?.str("slug") ?: return@mapNotNull null
            val name = league?.name ?: Leagues.of(code)?.name.takeIf { own != null } ?: own?.str("name") ?: lg?.str("name") ?: code
            val c = e.list("competitions").firstOrNull().asObj() ?: return@mapNotNull null
            val status = e.obj("status") ?: c.obj("status") ?: return@mapNotNull null
            val state = state(status.obj("type")) ?: return@mapNotNull null
            val start = time(c.str("date") ?: e.str("date")) ?: return@mapNotNull null
            val sides = c.list("competitors").mapNotNull { it.asObj() }
            val home = sides.firstOrNull { it.str("homeAway") == "home" } ?: sides.getOrNull(0)
            val away = sides.firstOrNull { it.str("homeAway") == "away" } ?: sides.getOrNull(1)
            SportEvent(
                id = e.str("id") ?: return@mapNotNull null,
                sport = sport, league = code, leagueName = name,
                start = start, end = start + minutes * MIN, state = state,
                clock = if (state == EventState.PRE) "" else status.obj("type")?.str("shortDetail").orEmpty(),
                home = home?.let { team(it, state, sport) } ?: return@mapNotNull null,
                away = away?.let { team(it, state, sport) } ?: return@mapNotNull null,
                moments = if (sport == Sport.SOCCER) details(c, home?.obj("team")?.str("id") ?: home?.str("id")) else emptyList(),
            )
        }
    }

    /** A scoreboard match's goals and cards, in the order they happened. */
    private fun details(c: JsonObj, homeId: String?): List<Moment> = c.list("details").mapNotNull { it.asObj() }.mapNotNull { d ->
        if (d.bool("shootout")) return@mapNotNull null
        val kind = when {
            d.bool("scoringPlay") -> MomentKind.GOAL
            d.bool("redCard") -> MomentKind.RED
            d.bool("yellowCard") -> MomentKind.YELLOW
            else -> return@mapNotNull null
        }
        val player = d.list("athletesInvolved").firstOrNull().asObj()?.str("displayName").orEmpty()
        Moment(kind, d.obj("clock")?.str("displayValue").orEmpty(), player, d.obj("team")?.str("id") == homeId, null,
            penalty = kind == MomentKind.GOAL && d.bool("penaltyKick"), ownGoal = kind == MomentKind.GOAL && d.bool("ownGoal"))
    }

    /** An F1 scoreboard: every session of the Grand Prix weekend becomes its own event. */
    fun f1(root: JsonObj): List<SportEvent> = root.list("events").mapNotNull { it.asObj() }.flatMap { e ->
        val circuit = e.obj("circuit")
        val gp = grandPrix(e.str("name").orEmpty(), circuit?.obj("address"))
        e.list("competitions").mapNotNull { it.asObj() }.mapNotNull { c ->
            val type = c.obj("type")
            val (kind, number) = session(type?.str("abbreviation"), type?.str("id")) ?: return@mapNotNull null
            val state = state(c.obj("status")?.obj("type") ?: c.obj("status")) ?: return@mapNotNull null
            val start = time(c.str("date")) ?: return@mapNotNull null
            val status = c.obj("status")?.obj("type") ?: c.obj("status")
            val order = if (state == EventState.PRE) emptyList() else c.list("competitors").mapNotNull { it.asObj() }
                .mapNotNull { d ->
                    val a = d.obj("athlete") ?: return@mapNotNull null
                    Driver(d.int("order") ?: return@mapNotNull null, a.str("displayName") ?: return@mapNotNull null,
                        a.str("shortName") ?: a.str("displayName")!!, a.obj("flag")?.str("alt"))
                }.sortedBy { it.position }
            SportEvent(
                id = c.str("id") ?: return@mapNotNull null,
                sport = Sport.F1, league = Leagues.f1.code, leagueName = Leagues.f1.name,
                start = start, end = start + length(kind), state = state,
                clock = if (state == EventState.PRE) "" else status?.str("shortDetail").orEmpty(),
                f1 = F1Session(gp, kind, number, sessionName(kind, number), circuit?.str("fullName"), order,
                    lap = c.obj("status")?.int("period")?.takeIf { state == EventState.LIVE && it > 0 && (kind == SessionKind.RACE || kind == SessionKind.SPRINT) }),
            )
        }
    }

    /**
     * The tennis tournaments of a scoreboard, singles only. A day's play is a session: it starts after a gap of
     * hours in the order of play, so that the days of a tournament on the other side of the world stay whole.
     */
    fun tennis(root: JsonObj): List<Tournament> = root.list("events").mapNotNull { it.asObj() }.mapNotNull { e ->
        val name = e.str("name") ?: return@mapNotNull null
        val bouts = e.list("groupings").mapNotNull { it.asObj() }.flatMap { g ->
            val draw = g.obj("grouping")?.str("displayName").orEmpty()
            if (!draw.endsWith("Singles")) emptyList() else g.list("competitions").mapNotNull { it.asObj() }.mapNotNull { c ->
                val (stage, round) = stage(c.obj("round")?.str("displayName").orEmpty())
                bout(c, stage, round, draw)
            }
        }.sortedBy { it.start }
        if (bouts.isEmpty()) return@mapNotNull null
        val days = ArrayList<MutableList<Bout>>()
        for (b in bouts) if (days.isEmpty() || b.start - days.last().last().start > 5 * 60 * MIN) days.add(mutableListOf(b)) else days.last().add(b)
        val place = e.obj("venue")?.str("displayName")
        Tournament("tennis.${e.str("id") ?: return@mapNotNull null}", name, SportKind.TENNIS, place, tennisWords(name, place),
            days.map { Session(it.first().start, it.last().start + 180 * MIN, it) })
    }

    private val tennisGeneric = setOf("open", "masters", "international", "internationals", "internazionali", "championship", "championships", "cup",
        "tennis", "grand", "prix", "presented", "classic", "european", "world", "tour", "finals", "women", "ladies")

    /** What a guide may call it: the whole name, the words only this one has, and its city. */
    private fun tennisWords(name: String, place: String?): List<String> {
        val whole = Names.fold(name)
        return (listOf(whole) + whole.split(' ').filter { it.length >= 4 && it !in tennisGeneric } +
            listOfNotNull(place?.let { Names.fold(it.substringBefore(',')) }) + if (whole == "roland garros") listOf("french open") else emptyList())
            .filter { it.isNotEmpty() }.distinct()
    }

    private fun stage(name: String): Pair<Stage, Int> = when {
        name.startsWith("Qualifying") -> Stage.QUALIFYING to 0
        name.startsWith("Quarter") -> Stage.QUARTER_FINAL to 0
        name.startsWith("Semi") -> Stage.SEMI_FINAL to 0
        name == "Final" -> Stage.FINAL to 0
        else -> Stage.ROUND to (Regex("""^Round (\d+)$""").find(name)?.groupValues?.get(1)?.toInt() ?: 1)
    }

    /** The UFC's nights, each with its fights from the first to the main event. */
    fun ufc(root: JsonObj): List<Tournament> = root.list("events").mapNotNull { it.asObj() }.mapNotNull { e ->
        val name = e.str("name") ?: return@mapNotNull null
        val bouts = e.list("competitions").mapNotNull { it.asObj() }.mapNotNull { bout(it, Stage.CARD, 0, it.obj("type")?.str("abbreviation")) }
        if (bouts.isEmpty()) return@mapNotNull null
        val venue = e.list("venues").firstOrNull().asObj()
        val start = bouts.minOf { it.start }
        // Every part of the card has one starting time: the last part lasts as long as its fights, half an hour each.
        val last = bouts.maxOf { it.start }
        Tournament("ufc.${e.str("id") ?: return@mapNotNull null}", name, SportKind.FIGHTING,
            listOfNotNull(venue?.str("fullName"), venue?.obj("address")?.str("city")).joinToString(", ").ifEmpty { null },
            listOf(Names.fold(name.substringBefore(':')), "ufc").distinct(),
            listOf(Session(start, last + maxOf(3, bouts.count { it.start == last }) * 30 * MIN, bouts)))
    }

    private fun bout(c: JsonObj, stage: Stage, round: Int, group: String?): Bout? {
        val status = c.obj("status")
        val state = state(status?.obj("type")) ?: return null
        val sides = c.list("competitors").mapNotNull { it.asObj() }.sortedBy { it.int("order") ?: 9 }.map { side(it, state, stage == Stage.CARD) }
        return Bout(c.str("id") ?: return null, stage, round, time(c.str("date")) ?: return null, state, sides.getOrNull(0), sides.getOrNull(1),
            group, c.obj("venue")?.str("court"), if (stage == Stage.CARD) card(c) else null)
    }

    /** How long a fight of the UFC is, and what the judges made of it when it went that far. */
    private fun card(c: JsonObj): OnCard {
        val two = c.list("competitors").mapNotNull { it.asObj() }.sortedBy { it.int("order") ?: 9 }
        val (a, b) = (0..1).map { i -> two.getOrNull(i)?.list("linescores")?.firstOrNull().asObj()?.list("linescores").orEmpty().mapNotNull { it.asObj()?.double("value")?.toInt() } }
        return OnCard(c.obj("format")?.obj("regulation")?.int("periods"), if (a.size == b.size) a.zip(b) else emptyList(),
            two.mapNotNull { it.str("id") }.takeIf { it.size == 2 }?.let { it[0] to it[1] })
    }

    /** Null as long as the draw only has a place for them ("TBD"). */
    private fun side(p: JsonObj, state: EventState, fight: Boolean): Side? {
        val a = p.obj("athlete") ?: return null
        val name = a.str("displayName")?.takeIf { it != "TBD" } ?: return null
        // A fight has no sets: these are the judges' there ([card]).
        val sets = if (fight) emptyList() else p.list("linescores").mapNotNull { it.asObj() }.filter { it.double("value") != null }
        val played = state != EventState.PRE && sets.isNotEmpty()
        return Side(name, a.str("shortName") ?: name, a.obj("flag")?.str("alt"), a.obj("flag")?.str("href"),
            record = p.list("records").firstOrNull().asObj()?.str("summary"),
            score = if (played) sets.count { it.bool("winner") } else null,
            parts = if (played) sets.map { it.double("value")!!.toInt() } else emptyList(),
            winner = p.bool("winner"),
            tiebreaks = if (played) sets.map { it.int("tiebreak") } else emptyList())
    }

    /** A match summary: the numbers per side, the goals and the red cards so far. */
    fun summary(root: JsonObj): MatchStats? {
        val teams = root.obj("boxscore")?.list("teams").orEmpty().mapNotNull { it.asObj() }
        val header = root.obj("header")?.list("competitions")?.firstOrNull().asObj()?.list("competitors").orEmpty().mapNotNull { it.asObj() }
        val homeId = header.firstOrNull { it.str("homeAway") == "home" }?.str("id")
            ?: teams.firstOrNull { it.str("homeAway") == "home" }?.obj("team")?.str("id")
        fun side(where: String): SideStats {
            val stats = teams.firstOrNull { it.str("homeAway") == where }?.list("statistics").orEmpty().mapNotNull { it.asObj() }
                .associate { it.str("name") to it.str("displayValue") }
            fun n(key: String) = stats[key]?.toDoubleOrNull()?.toInt()
            fun tries(good: String, all: String): Tries? = n(all)?.let { Tries(n(good) ?: return null, it) }
            return SideStats(stats["possessionPct"]?.toDoubleOrNull(), n("totalShots"), n("shotsOnTarget"), n("wonCorners"),
                n("foulsCommitted"), n("yellowCards"), n("redCards"), n("offsides"), n("saves"), n("blockedShots"),
                tries("accuratePasses", "totalPasses"), tries("accurateCrosses", "totalCrosses"), tries("accurateLongBalls", "totalLongBalls"),
                tries("effectiveTackles", "totalTackles"), n("interceptions"), n("totalClearance"))
        }
        val events = root.list("keyEvents").mapNotNull { it.asObj() }
        if (teams.isEmpty() && events.isEmpty()) return null
        fun player(e: JsonObj) = e.list("participants").firstOrNull().asObj()?.obj("athlete")?.str("displayName").orEmpty()
        fun isHome(e: JsonObj) = e.obj("team")?.str("id") == homeId
        val goals = events.filter { it.bool("scoringPlay") && !it.bool("shootout") }.map { e ->
            val type = e.obj("type")?.str("type").orEmpty()
            Goal(e.obj("clock")?.str("displayValue").orEmpty(), player(e), isHome(e), "penalty" in type, "own" in type)
        }
        val reds = events.filter { e -> e.obj("type")?.str("type").orEmpty().let { it == "red-card" || it == "yellow-red-card" } }
            .map { RedCard(it.obj("clock")?.str("displayValue").orEmpty(), player(it), isHome(it)) }
        val moments = events.mapNotNull { e ->
            val type = e.obj("type")?.str("type").orEmpty()
            val kind = when {
                e.bool("scoringPlay") && !e.bool("shootout") -> MomentKind.GOAL
                type == "yellow-card" -> MomentKind.YELLOW
                type == "red-card" || type == "yellow-red-card" -> MomentKind.RED
                else -> return@mapNotNull null
            }
            Moment(kind, e.obj("clock")?.str("displayValue").orEmpty(), player(e), isHome(e), time(e.str("wallclock")),
                penalty = kind == MomentKind.GOAL && "penalty" in type, ownGoal = kind == MomentKind.GOAL && "own" in type)
        }
        val form = root.list("lastFiveGames").mapNotNull { it.asObj() }.associate { it.obj("team")?.str("id") to form(it) }
        val awayId = header.firstOrNull { it.str("homeAway") == "away" }?.str("id")
        return MatchStats(side("home"), side("away"), goals, reds, moments, lineUp(root, "home", moments), lineUp(root, "away", moments),
            shots(root, header.firstOrNull { it.str("homeAway") == "home" }?.obj("team")?.str("displayName")), form[homeId].orEmpty(), form[awayId].orEmpty())
    }

    /** The shots in the commentary. It names the side, without its number; a penalty after extra time is no shot. */
    private fun shots(root: JsonObj, home: String?): List<Shot> = root.list("commentary").mapNotNull { it.asObj()?.obj("play") }.mapNotNull { p ->
        val type = p.obj("type")?.str("type").orEmpty()
        val end = when {
            (p.obj("period")?.int("number") ?: 0) > 4 -> return@mapNotNull null
            type.startsWith("goal") || type == "penalty---scored" -> ShotEnd.GOAL
            type == "shot-on-target" || type == "penalty---saved" -> ShotEnd.TARGET
            type == "shot-blocked" -> ShotEnd.BLOCKED
            type == "shot-off-target" || type == "shot-hit-woodwork" || type == "penalty---missed" -> ShotEnd.OFF
            else -> return@mapNotNull null
        }
        Shot(p.obj("clock")?.str("displayValue").orEmpty(), p.list("participants").firstOrNull().asObj()?.obj("athlete")?.str("displayName").orEmpty(),
            p.obj("team")?.str("displayName") == home, end, p.double("fieldPositionX") ?: return@mapNotNull null, p.double("fieldPositionY") ?: return@mapNotNull null)
    }

    private fun form(side: JsonObj): List<Form> = side.list("events").mapNotNull { it.asObj() }.sortedBy { it.str("gameDate").orEmpty() }.mapNotNull {
        when (it.str("gameResult")) { "W" -> Form.WON; "D" -> Form.DRAWN; "L" -> Form.LOST; else -> null }
    }.takeLast(5)

    /** Null as long as ESPN has no eleven for this side. */
    private fun lineUp(root: JsonObj, where: String, moments: List<Moment>): LineUp? {
        val side = root.list("rosters").mapNotNull { it.asObj() }.firstOrNull { it.str("homeAway") == where } ?: return null
        val subs = root.list("keyEvents").mapNotNull { it.asObj() }.filter { it.obj("type")?.str("type") == "substitution" }.mapNotNull { e ->
            // Who comes on is named first, then who goes off.
            val names = e.list("participants").mapNotNull { it.asObj()?.obj("athlete")?.str("displayName") }
            if (names.isEmpty()) null else Triple(names[0], names.getOrNull(1), e.obj("clock")?.str("displayValue").orEmpty())
        }
        val home = where == "home"
        fun player(p: JsonObj): Player? {
            val a = p.obj("athlete") ?: return null
            val name = a.str("displayName") ?: return null
            val mine = moments.filter { it.home == home && it.player == name }
            val on = subs.firstOrNull { it.first == name }
            return Player(name, a.str("shortName") ?: name, p.str("jersey"), off = subs.firstOrNull { it.second == name }?.third, on = on?.third, forName = on?.second,
                goals = mine.count { it.kind == MomentKind.GOAL && !it.ownGoal }, yellow = mine.any { it.kind == MomentKind.YELLOW }, red = mine.any { it.kind == MomentKind.RED },
                photo = a.obj("headshot")?.str("href"))
        }
        val all = side.list("roster").mapNotNull { it.asObj() }
        val eleven = all.filter { it.bool("starter") }.mapNotNull { p -> player(p)?.let { p.obj("position")?.str("abbreviation").orEmpty() to it } }
        if (eleven.size != 11) return null
        val formation = side.str("formation")
        return LineUp(formation, Formation.rows(formation, eleven), all.filter { !it.bool("starter") }.mapNotNull { player(it) }, side.obj("uniform")?.str("color") ?: side.obj("team")?.str("color"),
            side.obj("uniform")?.str("alternateColor"), side.obj("uniform")?.str("type") == "home", side.obj("team")?.str("id").orEmpty())
    }

    /** Every club of a competition, by name. */
    fun teams(root: JsonObj): List<Team> =
        root.list("sports").firstOrNull().asObj()?.list("leagues")?.firstOrNull().asObj()?.list("teams").orEmpty()
            .mapNotNull { it.asObj()?.let { t -> team(t, EventState.PRE, Sport.SOCCER) } }.filter { it.id.isNotBlank() }.sortedBy { it.name }

    /** The tables of a competition, in ESPN's order; empty for a cup without one. */
    fun tables(root: JsonObj): List<TableGroup> = root.list("children").mapNotNull { it.asObj() }.ifEmpty { listOf(root) }
        .map { g ->
            val s = g.obj("standings")
            val name = g.str("name").orEmpty()
            TableGroup(name, g.str("abbreviation") ?: name, s?.int("season"), s?.str("seasonDisplayName")?.let { YEARS.find(it) }?.value?.replace('-', '–'), rows(g))
        }.filter { it.rows.isNotEmpty() }

    private val YEARS = Regex("^\\d{4}(-\\d{2})?")

    /** Every sport has its own words for the same columns, and American leagues a seed for a place. */
    private fun rows(group: JsonObj): List<TableRow> =
        group.obj("standings")?.list("entries").orEmpty().mapNotNull { it.asObj() }.mapNotNull { e ->
            val t = e.obj("team") ?: return@mapNotNull null
            val stats = stats(e)
            fun n(vararg keys: String) = keys.firstNotNullOfOrNull { stats[it] } ?: 0
            val won = n("wins", "gamesWon")
            val drawn = n("ties", "gamesDrawn")
            val lost = n("losses", "gamesLost")
            val late = n("otLosses")
            TableRow(
                rank = stats["rank"] ?: stats["playoffSeed"] ?: return@mapNotNull null,
                team = t.str("displayName") ?: return@mapNotNull null,
                shortName = t.str("shortDisplayName") ?: t.str("displayName")!!,
                abbreviation = t.str("abbreviation").orEmpty(),
                logo = t.list("logos").firstOrNull().asObj()?.str("href")?.let(::onDark),
                played = stats["gamesPlayed"] ?: (won + drawn + lost + late), won = won, drawn = drawn, lost = lost,
                goalsFor = n("pointsFor"), goalsAgainst = n("pointsAgainst"), points = n("points"),
                note = e.obj("note")?.str("description"),
                teamId = t.str("id").orEmpty(), lostLate = late,
            )
        }.sortedBy { it.rank }

    fun f1Standings(root: JsonObj): F1Standings {
        val groups = root.list("children").mapNotNull { it.asObj() }
        fun rows(g: JsonObj?) = g?.obj("standings")?.list("entries").orEmpty().mapNotNull { it.asObj() }.mapNotNull { e ->
            val who = e.obj("athlete") ?: e.obj("team") ?: return@mapNotNull null
            val stats = stats(e)
            Standing(stats["rank"] ?: return@mapNotNull null, who.str("displayName") ?: return@mapNotNull null,
                e.obj("athlete")?.str("abbreviation"), stats["championshipPts"] ?: stats["points"] ?: 0)
        }.sortedBy { it.rank }
        return F1Standings(
            drivers = rows(groups.firstOrNull { it.str("name").orEmpty().contains("driver", true) } ?: groups.getOrNull(0)),
            constructors = rows(groups.firstOrNull { it.str("name").orEmpty().contains("constructor", true) } ?: groups.getOrNull(1)),
        )
    }

    private fun stats(e: JsonObj): Map<String?, Int?> =
        e.list("stats").mapNotNull { it.asObj() }.associate { it.str("name") to (it.double("value")?.toInt() ?: it.int("displayValue")) }

    /** Rugby's countries by ESPN's number for them, as their flags are called. */
    private val RUGBY_FLAGS = mapOf(
        "1" to "eng", "2" to "sco", "3" to "irl", "4" to "wal", "5" to "rsa", "6" to "aus", "8" to "nzl", "9" to "fra",
        "10" to "arg", "11" to "usa", "12" to "rou", "14" to "fij", "15" to "sam", "16" to "tga", "20" to "ita", "23" to "jpn",
        "25" to "can", "27" to "por", "29" to "uru", "33" to "bra", "57" to "rus", "81" to "geo", "82" to "nam", "289243" to "chi",
    )
    private val RUGBY_TEAM = Regex("/teamlogos/rugby/teams/500/(\\d+)\\.png")

    /**
     * The American clubs have a logo for a dark ground too; the usual one of some is dark itself. So are the crests of
     * many rugby countries, without one for a dark ground: they get their flag, as ESPN gives the countries in football.
     */
    internal fun onDark(logo: String): String {
        val flag = RUGBY_TEAM.find(logo)?.let { RUGBY_FLAGS[it.groupValues[1]] }
        if (flag != null) return logo.replace(RUGBY_TEAM, "/teamlogos/countries/500/$flag.png")
        return logo.replace(Regex("(/teamlogos/(?:nba|nfl|nhl))/500/"), "$1/500-dark/")
    }

    private fun team(c: JsonObj, state: EventState, sport: Sport): Team? {
        val t = c.obj("team") ?: return null
        val name = t.str("displayName") ?: t.str("name") ?: return null
        return Team(
            id = t.str("id") ?: c.str("id").orEmpty(),
            name = name,
            shortName = t.str("shortDisplayName") ?: name,
            abbreviation = t.str("abbreviation").orEmpty(),
            // A city alone says which football club it is, not which American one: New York has teams in every league.
            aliases = Names.aliases(name, t.str("shortDisplayName"), t.str("location").takeIf { sport == Sport.SOCCER }, t.str("name")),
            logo = (t.str("logo") ?: t.list("logos").firstOrNull().asObj()?.str("href"))?.let(::onDark),
            // A number on a scoreboard, an object in the season of a club.
            score = if (state == EventState.PRE) null else c.int("score") ?: c.obj("score")?.int("value"),
            color = t.str("color"), alternateColor = t.str("alternateColor"),
            place = t.str("location").takeIf { sport != Sport.SOCCER },
        )
    }

    /** ESPN's pre / in / post. A match that was called off is not worth a tile: null. */
    private fun state(type: JsonObj?): EventState? {
        val name = type?.str("name").orEmpty()
        if (listOf("POSTPONED", "CANCELED", "CANCELLED", "ABANDONED", "FORFEIT").any { it in name }) return null
        return when (type?.str("state")) {
            "pre" -> EventState.PRE
            "in" -> EventState.LIVE
            "post" -> EventState.DONE
            else -> null
        }
    }

    /** ESPN writes times without seconds ("2026-12-09T20:00Z"), which [java.time.Instant.parse] refuses. */
    private fun time(s: String?): Long? = s?.let { runCatching { OffsetDateTime.parse(it).toInstant().toEpochMilli() }.getOrNull() }

    private fun session(abbreviation: String?, typeId: String?): Pair<SessionKind, Int>? {
        val a = abbreviation.orEmpty().uppercase()
        Regex("""FP(\d)""").find(a)?.let { return SessionKind.PRACTICE to it.groupValues[1].toInt() }
        return when {
            a == "QUAL" -> SessionKind.QUALIFYING to 0
            a == "SS" || a == "SQ" -> SessionKind.SPRINT_QUALIFYING to 0
            a == "SR" || a == "SPRINT" -> SessionKind.SPRINT to 0
            a == "RACE" -> SessionKind.RACE to 0
            typeId == "1" -> SessionKind.PRACTICE to 0
            typeId == "2" -> SessionKind.QUALIFYING to 0
            typeId == "3" -> SessionKind.RACE to 0
            typeId == "5" -> SessionKind.SPRINT_QUALIFYING to 0
            typeId == "6" -> SessionKind.SPRINT to 0
            else -> null
        }
    }

    private fun sessionName(kind: SessionKind, number: Int) = when (kind) {
        SessionKind.PRACTICE -> if (number > 0) "Practice $number" else "Practice"
        SessionKind.QUALIFYING -> "Qualifying"
        SessionKind.SPRINT_QUALIFYING -> "Sprint Qualifying"
        SessionKind.SPRINT -> "Sprint"
        SessionKind.RACE -> "Race"
    }

    private fun length(kind: SessionKind) = when (kind) {
        SessionKind.RACE -> 120 * MIN
        SessionKind.SPRINT, SessionKind.SPRINT_QUALIFYING -> 45 * MIN
        else -> 60 * MIN
    }

    /**
     * ESPN names the Grand Prix with its sponsor ("Etihad Airways Abu Dhabi Grand Prix"). The name is cut
     * to start at the first word of the circuit's city or country ("Abu Dhabi Grand Prix"); kept whole when
     * neither appears ("Heineken Dutch Grand Prix").
     */
    private fun grandPrix(name: String, address: JsonObj?): String {
        val place = listOfNotNull(address?.str("city"), address?.str("country")).flatMap { Names.fold(it).split(' ') }.toSet()
        val words = name.split(' ')
        val from = words.indexOfFirst { w -> Names.fold(w).let { it.length > 2 && it in place } }
        return if (from > 0) words.drop(from).joinToString(" ") else name
    }
}
