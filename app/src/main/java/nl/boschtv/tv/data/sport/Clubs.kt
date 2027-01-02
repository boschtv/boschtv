package nl.boschtv.tv.data.sport

/** A followed club for the Stats page. [leagues]: where it plays, its own country before Europe. [color]: its own one, dark enough for white text. */
data class Club(val key: String, val kind: SportKind, val id: String, val name: String, val logo: String?, val color: String, val leagues: List<League>) {
    /** Whether it plays in [e]. */
    fun plays(e: SportEvent): Boolean = Follows.clubs(e).any { it.first == key }
}

/** Where a club stands: its line in the table of [league]. */
data class ClubPlace(val league: League, val row: TableRow)

/** Where a football player plays; [Member.role] is null in any other sport. */
enum class Role { KEEPER, DEFENDER, MIDFIELDER, FORWARD }

/** A player of a club. [position] as ESPN says it ("Center"), [goals] those of this season in football. */
data class Member(val id: String, val name: String, val number: String?, val role: Role?, val position: String?, val photo: String?, val goals: Int = 0)

/** What the rows "Today" and "Your clubs" of the Stats page go by. */
object Clubs {
    /** How many names there are under "Top scorers". */
    private const val SCORERS = 5

    /** The clubs in [follows], by what is known without asking ESPN. */
    fun of(follows: List<Follow>): List<Club> = follows.mapNotNull { f ->
        val kind = Follows.sportOf(f)?.takeIf { it in StatsLeagues.SPORTS && !Follows.isLeague(f) && !Follows.isSport(f) } ?: return@mapNotNull null
        Club(f.key, kind, f.key.substringAfter(':'), f.name, f.logo, SportTile.colours(null, null).first, emptyList())
    }

    /**
     * Today's matches with numbers to show: those of a followed club first, then what is being played, what is to come
     * and what is over. Within those the competitions the viewer has something with ([known]) before the others.
     */
    fun today(events: List<SportEvent>, follows: List<Follow>, known: (SportEvent) -> Boolean): List<SportEvent> {
        val mine = follows.mapTo(HashSet()) { it.key }
        return events.filter { it.teams && LiveSport.hasStats(it) }.distinctBy { it.id }.sortedWith(
            compareBy({ e -> if (Follows.clubs(e).any { it.first in mine }) 0 else 1 }, { order(it) }, { if (known(it)) 0 else 1 }, { if (it.state == EventState.DONE) -it.start else it.start }))
    }

    private fun order(e: SportEvent): Int = when (e.state) { EventState.LIVE -> 0; EventState.PRE -> 1; else -> 2 }

    /** The matches as they are now, each where it stood: nothing moves from under the remote. What is new comes last. */
    fun refreshed(shown: List<SportEvent>, now: List<SportEvent>): List<SportEvent> {
        val by = now.associateBy { it.id }
        val had = shown.mapTo(HashSet()) { it.id }
        return shown.map { by[it.id] ?: it } + now.filter { it.id !in had }
    }

    /** What the club played, the latest first; a match under way is the first of them. */
    fun results(season: List<SportEvent>): List<SportEvent> = season.filter { it.state != EventState.PRE }.sortedByDescending { it.start }

    /** What it plays next, the first one first. */
    fun coming(season: List<SportEvent>): List<SportEvent> = season.filter { it.state == EventState.PRE }.sortedBy { it.start }

    /** Its own country's competitions before the European ones: that is the table and the squad a club is known by. */
    fun ownFirst(leagues: List<League>): List<League> = leagues.sortedBy { if (it.code.startsWith("uefa.")) 1 else 0 }

    /** Who scored most, when anyone did. */
    fun scorers(squad: List<Member>): List<Member> = squad.filter { it.goals > 0 }.sortedByDescending { it.goals }.take(SCORERS)
}
