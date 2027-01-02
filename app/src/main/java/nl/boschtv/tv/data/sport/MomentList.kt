package nl.boschtv.tv.data.sport

/** How the replays of today's matches are laid out. Pure rules, the same in both apps. */
object MomentList {
    /** [here]: the match on this channel, its moments oldest first. [others]: every other match with something to see. */
    data class Laid(val here: List<LiveSport.MatchMoment>, val others: List<List<LiveSport.MatchMoment>>)

    /** Your own clubs first, then the matches being played, then the finished ones; of equals the order they came in. */
    fun <T> sorted(list: List<T>, follows: List<Follow>, event: (T) -> SportEvent): List<T> = list.sortedBy {
        val e = event(it)
        when {
            Follows.clubs(e).any { (k, _) -> follows.any { f -> f.key == k } } -> 0
            e.state != EventState.DONE -> 1
            else -> 2
        }
    }

    fun laid(moments: List<LiveSport.MatchMoment>, current: String?): Laid {
        val groups = moments.groupBy { it.match.event.id }.values.toList()
        fun isHere(g: List<LiveSport.MatchMoment>) = current != null && (g[0].channel.family == current || g[0].match.versions.any { it.channel.family == current })
        // Two matches after each other on one channel: the one being played.
        val here = groups.filter(::isHere).let { l -> l.firstOrNull { it[0].match.event.state != EventState.DONE } ?: l.firstOrNull() }
        return Laid(here.orEmpty(), groups.filter { it !== here })
    }

    /** What to see to be up to date: the goals and red cards, in the order they happened. */
    fun missed(moments: List<LiveSport.MatchMoment>): List<LiveSport.MatchMoment> = moments.filter { it.moment.kind != MomentKind.YELLOW }
}
