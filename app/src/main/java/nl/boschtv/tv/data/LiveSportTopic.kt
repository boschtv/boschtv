package nl.boschtv.tv.data

import nl.boschtv.tv.core.Titles
import nl.boschtv.tv.data.db.ProgrammeEntity

/** Guide evidence and strictly matched fixtures identify a sport, never the broadcaster's name. */
enum class LiveSportTopic {
    FOOTBALL, FORMULA_ONE;

    fun accepts(programme: ProgrammeEntity, score: SportScore? = null): Boolean {
        val text = Titles.fold("${programme.title} ${programme.description.orEmpty()}")
        if (isSportsRecapFolded(text)) return false
        return when (this) {
            FOOTBALL -> when {
                americanFootball.containsMatchIn(text) -> false
                score?.sport == "soccer" -> true
                score?.sport != null -> false
                otherSport.containsMatchIn(text) -> false
                else -> football.containsMatchIn(text)
            }
            FORMULA_ONE -> !otherRacing.containsMatchIn(text) &&
                (formulaOne.containsMatchIn(text) || score?.let { it.sport == "racing" && it.session != null } == true)
        }
    }
}

private val formulaOne = Regex("\\b(?:f1|formula ?1|formule ?1|formula one)\\b")
private val otherRacing = Regex("\\b(?:motogp|moto ?[23]|moto ?e|motorcycle|motorfiets|superbike|wsbk|indycar|nascar|formula ?[234e]|formule ?[234e]|formula e|formule e)\\b")
private val americanFootball = Regex("\\b(?:nfl|ncaa|american football|amerikaans voetbal|college football|super bowl|superbowl|gridiron|cfl|afl)\\b")
private val otherSport = Regex("\\b(?:rugby|cricket|darts|tennis|basketball|basketbal|nba|nhl|hockey|handball|handbal|volleyball|volleybal|badminton|snooker)\\b")
private val football = Regex("\\b(?:voetbal|football|soccer|eredivisie|eerste divisie|keuken kampioen divisie|premier league|champions league|europa league|conference league|uefa|fifa|bundesliga|la liga|laliga|serie a|ligue 1|fa cup|carabao cup|knvb)\\b")

/** Each Home sport rail contains playable broadcasts now and reminders for the coming day. */
data class LiveTopicSchedule(val live: List<LiveHighlight>, val upcoming: List<LiveHighlight>)

fun liveTopicSchedule(
    events: List<LiveHighlight>, scores: List<SportScore>, topic: LiveSportTopic, now: Long,
): LiveTopicSchedule {
    val matcher = sportsScoreMatcher(scores)
    val live = ArrayList<LiveHighlight>()
    val upcoming = ArrayList<LiveHighlight>()
    events.distinctBy { it.id }.forEach { event ->
        val score = matcher.match(event.programme)
        if (!topic.accepts(event.programme, score)) return@forEach
        when (sportsEventStatus(event.programme, score, now)) {
            SportsEventStatus.LIVE -> live.add(event)
            SportsEventStatus.UPCOMING -> upcoming.add(if (score != null && score.starts > event.programme.start)
                event.copy(programme = event.programme.copy(start = score.starts)) else event)
            null -> Unit
        }
    }
    return LiveTopicSchedule(live.sortedByDescending { it.priority }, upcoming.sortedBy { it.programme.start })
}

fun liveTopicEvents(
    events: List<LiveHighlight>,
    scores: List<SportScore>,
    topic: LiveSportTopic,
    now: Long,
): List<LiveHighlight> {
    val schedule = liveTopicSchedule(events, scores, topic, now)
    return schedule.live + schedule.upcoming
}
