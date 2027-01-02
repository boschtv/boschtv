package nl.boschtv.tv.data.sport

/**
 * Programmes the guide still has on while what they show is over: an evening of darts planned until 23:00 that was
 * played by 22:15. Only what the scores say is over counts, never the clock, and only when nothing else that the
 * same programme shows still has to be played.
 */
object FinishedEarly {
    private const val HOUR = 3_600_000L
    /** A programme that begins later than this after the start shows it again. */
    private const val LATE = 30 * 60_000L

    /** [event] is over, and [item] is the programme the guide has on now for it. */
    data class Over(val event: SportEvent, val item: GuideItem)

    /** The matches and races that are over, and each session of a tournament of which every match was played. */
    fun events(today: List<SportEvent>, tournaments: List<Tournament>, now: Long): List<SportEvent> {
        fun lately(start: Long) = start <= now && now - start < 12 * HOUR
        return today.filter { it.state == EventState.DONE && lately(it.start) } + tournaments.flatMap { t ->
            t.sessions.filter { s -> lately(s.start) && s.bouts.isNotEmpty() && s.bouts.all { it.state == EventState.DONE } }
                .map { s -> SportEvent("${t.id}#${s.start}", Sport.TOURNAMENT, t.id, t.name, s.start, s.end, EventState.DONE, "", tournament = t) }
        }
    }

    /** What is on now of [over], once per channel. [events] with their [versions]: what is still to be played, and where. */
    fun find(over: List<SportEvent>, events: List<SportEvent>, versions: Map<String, List<EventVersion>>, guide: List<GuideItem>, now: Long): List<Over> {
        if (over.isEmpty()) return emptyList()
        val on = guide.filter { !it.eventChannel && it.start <= now && it.stop > now }
        val open = events.filter { it.state != EventState.DONE }
        // Together with what is still to be played: "Tennis" on its own means nothing while two tournaments are on.
        val own = over.mapNotNullTo(HashSet()) { it.tournament?.id }
        val found = MatchFinder.find(over + open.filter { it.tournament == null || it.tournament.id !in own }, on)
        return over.flatMap { e ->
            found[e.id].orEmpty().mapNotNull { v -> on.firstOrNull { it.channelKey == v.channelKey && it.start == v.start }?.let { Over(e, it) } }
        }.filter { o -> begins(o.item, guide) <= o.event.start + LATE && !goesOn(o, open, versions) }.distinctBy { it.item.channelKey }
    }

    /** Whether more is to come in the same programme: another match on this channel, the next session, the qualifying after the practice. */
    private fun goesOn(o: Over, open: List<SportEvent>, versions: Map<String, List<EventVersion>>): Boolean {
        val i = o.item
        return o.event.tournament?.sessions.orEmpty().any { s -> s.start > o.event.start && s.start < i.stop && (s.bouts.isEmpty() || s.bouts.any { it.state != EventState.DONE }) } ||
            open.any { e ->
                e.start < i.stop && (e.sport == Sport.F1 && o.event.sport == Sport.F1 ||
                    versions[e.id].orEmpty().any { it.channelKey == i.channelKey && it.start < i.stop && it.stop > i.start })
            }
    }

    /** When [item] began, counting the parts before it under the same name: one evening may be cut in two. */
    private fun begins(item: GuideItem, guide: List<GuideItem>): Long {
        val before = guide.filter { it.channelKey == item.channelKey && it.title == item.title && it.start < item.start }.sortedByDescending { it.start }
        return before.fold(item.start) { at, it -> if (it.stop >= at - 60_000L) it.start else at }
    }
}
