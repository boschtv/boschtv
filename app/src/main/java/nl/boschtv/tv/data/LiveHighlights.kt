package nl.boschtv.tv.data

import nl.boschtv.tv.core.Titles
import nl.boschtv.tv.data.db.ChannelEntity
import nl.boschtv.tv.data.db.ChannelGroupEntity
import nl.boschtv.tv.data.db.ProgrammeEntity

private val recapWords = Regex("\\b(?:replay|herhaling|highlights?|hoogtepunten|samenvatting(?:en)?|classic|magazine|magazin|recap|review|resume|rediffusion|retrospective|rerun|rewind|terugblik)\\b")
fun isSportsRecap(title: String): Boolean = isSportsRecapFolded(Titles.fold(title))
internal fun isSportsRecapFolded(folded: String): Boolean = recapWords.containsMatchIn(folded)
private val majorEvent = Regex("\\b(?:formula 1|formule 1|f1|champions league|world cup|wereldkampioenschap|ek voetbal|wk voetbal)\\b")
private val leagueEvent = Regex("\\b(?:eredivisie|premier league|europa league|conference league|grand prix)\\b")
private val otherEvent = Regex("\\b(?:voetbal|football|soccer|tennis|motogp|basketbal.*|nba|nfl|rugby|cricket|darts|ufc|boxing|boksen|wimbledon|tour de france|olympi.*|finale|final)\\b")

/** Editorial importance, not audience measurements. No generic 'live' substring boost. */
fun eventPriority(title: String): Int = eventPriorityFolded(Titles.fold(title))
internal fun eventPriorityFolded(s: String): Int = when {
    isSportsRecapFolded(s) || isSportsStudioFolded(s) -> 0
    majorEvent.containsMatchIn(s) -> 100
    leagueEvent.containsMatchIn(s) -> 90
    otherEvent.containsMatchIn(s) -> 70
    else -> 0
}

data class LiveHighlight(val channel: ChannelEntity, val programme: ProgrammeEntity, val priority: Int) {
    val id get() = "${channel.id}:${programme.start}"
}

/** Providers often call a match simply 'Eredivisie' and put both teams in its description. */
fun matchedScore(scores: List<SportScore>, programme: ProgrammeEntity): SportScore? =
    sportsScoreMatcher(scores).match(programme)

private val raceVenue = Regex("\\b(?:grand prix|circuit|gp)\\b")
private val matchPrefix = Regex("""(?i)^(?:(?:live|rechtstreeks)\s*:?\s*)?(?:(?:verslag|registratie)(?:\s+van\s+(?:de\s+)?(?:wedstrijd|het duel))?\s*:?\s*)?""")
private val matchContext = Regex("""(?i)\s+(?:uit de|in de|in het|van het|from the|in the|speelronde|round)\b""")
private val matchSeparator = Regex("""(?i)\s+(?:[-–—]|vs\.?|v\.?|tegen|versus)\s+""")

private val genericEventTitle = Regex("(?:live )?(?:vriendenloterij )?(?:eredivisie|premier league|uefa champions league|champions league|europa league|conference league|formula 1|formule 1|f1|football|voetbal|soccer|tennis|nba|nfl)(?: live)?")
internal fun isGenericSportsTitle(title: String): Boolean = genericEventTitle.matches(Titles.fold(title))

/** Only an explicit pair of opponents is a fixture; a league name alone tells us very little. */
private fun describedMatch(programme: ProgrammeEntity): String? {
    val description = programme.description?.trim()?.takeIf { it.isNotBlank() } ?: return null
    val withoutPrefix = description.replace(matchPrefix, "")
    val fixture = withoutPrefix.split(matchContext, limit = 2).first().trim().trimEnd('.', '!', '?')
    val teams = fixture.split(matchSeparator)
    if (teams.size != 2 || teams.any { team -> team.length !in 2..60 || team.count(Char::isLetter) < 2 || team.split(' ').size > 7 || team.any { it in ":;!?\n" } }) return null
    return teams.joinToString(" – ") { it.trim() }
}

/** Human-readable fixture names come from a matched feed or explicit EPG opponents, never a guess. */
fun displayEventTitle(programme: ProgrammeEntity, scores: List<SportScore> = emptyList()): String {
    matchedScore(scores, programme)?.let { score ->
        if (score.title.isNotBlank()) return score.title + (score.session?.let { " · $it" } ?: "")
    }
    return if (genericEventTitle.matches(Titles.fold(programme.title))) describedMatch(programme) ?: programme.title else programme.title
}

private fun describesUpcomingEvent(programme: ProgrammeEntity): Boolean {
    if (describedMatch(programme) != null) return true
    val text = "${programme.title} ${programme.description.orEmpty()}"
    return f1Session(text) != null && raceVenue.containsMatchIn(Titles.fold(text))
}

fun selectHighlights(
    channels: List<ChannelEntity>,
    programmes: List<ProgrammeEntity>,
    favorites: Set<Long>,
    now: Long,
    scores: List<SportScore> = emptyList(),
    groups: List<ChannelGroupEntity> = emptyList(),
): List<LiveHighlight> {
    val lookup = channels.associateBy { it.id }
    val languages = LiveChannelLanguage(groups)
    val languageRanks = channels.associate { it.id to languages.rank(it) }
    val familiarIds = HashSet<Long>()
    val stationIds = HashMap<Long, Long>(channels.size)
    for (copies in LiveChannels.bundles(channels)) {
        val familiar = copies.any { it.id in favorites }
        for (channel in copies) {
            stationIds[channel.id] = copies.first().id
            if (familiar) familiarIds.add(channel.id)
        }
    }
    val focusedSports = channels.filter { languageRanks.getValue(it.id) <= 1 && LiveChannels.hasSportsIdentity(it) }.mapTo(HashSet()) { it.id }
    val matcher = sportsScoreMatcher(scores)
    val titleAnalysis = HashMap<String, Pair<String, Int>>()
    val matched = HashMap<ProgrammeEntity, SportScore?>()
    val candidates = programmes.mapNotNull { p ->
        val ch = lookup[p.channelId] ?: return@mapNotNull null
        if (languageRanks.getValue(ch.id) == 3 || p.stop <= now || p.start > now + 24 * 3600_000L) return@mapNotNull null
        // A sports keyword or score match identifies an event, not an anonymous feed's language.
        // Keep unlabelled coverage only when this profile already chose that station.
        if (languageRanks.getValue(ch.id) == 2 && ch.id !in familiarIds) return@mapNotNull null
        val (title, importance) = titleAnalysis.getOrPut(p.title) {
            val folded = Titles.fold(p.title)
            folded to eventPriorityFolded(folded)
        }
        if (isSportsRecapFolded(title) || importance > 0 && isSportsRecap(p.description.orEmpty())) return@mapNotNull null
        val score = matcher.match(p)
        val status = sportsEventStatus(p, score, now)
        if ((importance > 0 || score != null) && status == null) return@mapNotNull null
        val priority = (if (status != null) maxOf(importance, 100) else 0) + if (ch.id in familiarIds) 40 else 0
        if (priority == 0) return@mapNotNull null
        matched[p] = score
        LiveHighlight(ch, p, priority)
    }
    val byEvent = candidates.groupBy { event ->
        matched[event.programme]?.let { "sport:${it.id}" }
            ?: run {
                val title = titleAnalysis.getValue(event.programme.title).first
                // A bare league title cannot identify two matches on different channels. Only combine
                // overlapping updates for the same station; ESPN's event identity can combine others.
                if (genericEventTitle.matches(title)) {
                    val identity = "station:${LiveChannels.key(event.channel)}:${LiveChannels.guideKey(event.channel.epgId.orEmpty())}"
                    "guide:$title:$identity"
                } else "guide:$title"
            }
    }
    val merged = byEvent.flatMap { (key, events) ->
        // Provider EPG updates often overlap with slightly shifted start times. Combine those entries,
        // but preserve a repeat later that evening or a different match with the same generic title.
        val clusters = mutableListOf<MutableList<LiveHighlight>>()
        var clusterStop = Long.MIN_VALUE
        events.sortedBy { it.programme.start }.forEach { event ->
            val last = clusters.lastOrNull()
            if (last != null && (key.startsWith("sport:") || event.programme.start < clusterStop)) {
                last += event
                clusterStop = maxOf(clusterStop, event.programme.stop)
            } else {
                clusters += mutableListOf(event)
                clusterStop = event.programme.stop
            }
        }
        clusters.map { copies ->
            // The score feed never chooses the broadcaster; the provider's actual coverage does.
            val chosen = copies.minWith(compareBy<LiveHighlight> { it.programme.start > now }
                .thenBy { languageRanks.getValue(it.channel.id) }
                .thenByDescending { it.channel.id in familiarIds }
                .thenByDescending { it.channel.id in focusedSports }
                .thenBy { it.channel.sort }.thenBy { it.programme.start })
            val sameStation = copies.filter { stationIds[it.channel.id] == stationIds[chosen.channel.id] }
            chosen.copy(
                priority = copies.maxOf { it.priority },
                programme = chosen.programme.copy(start = sameStation.minOf { it.programme.start }, stop = sameStation.maxOf { it.programme.stop }),
            )
        }
    }
    return merged.sortedWith(compareByDescending<LiveHighlight> { it.priority }.thenBy { languageRanks.getValue(it.channel.id) }.thenBy { it.programme.start }.thenBy { it.channel.sort })
}
