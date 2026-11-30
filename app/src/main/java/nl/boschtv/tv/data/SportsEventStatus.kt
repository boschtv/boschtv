package nl.boschtv.tv.data

import nl.boschtv.tv.core.Titles
import nl.boschtv.tv.data.db.ProgrammeEntity

enum class SportsEventStatus { LIVE, UPCOMING }

private val studioWords = Regex("\\b(?:race ?cafe|grand prix insights|insights|greatest|legends|documentary|documentaire|docuseries|docuserie|studio|talk ?show|interview|voorbeschouwing|nabeschouwing|napraten|napraat|analyse|analysis|post race|pre race|post match|pre match|na de (?:gp|race|wedstrijd)|voor de (?:gp|race|wedstrijd)|behind the scenes)\\b")
private val nonEventCategories = Regex("\\b(?:documentary|documentaire|docu|reality|talk ?show|magazine|history|historisch)\\b")
private val descriptionLead = Regex("^(?:(?:een|a|the) )?(?:documentary|documentaire|docuserie|docuseries|terugblik|interview|voorbeschouwing|nabeschouwing|analyse|analysis)\\b")
private val liveWords = Regex("\\b(?:live|rechtstreeks|liveverslag|direct verslag)\\b")
private val fixtureSeparator = Regex("\\s+(?:[-–—]|vs\\.?|v\\.?|tegen|versus)\\s+", RegexOption.IGNORE_CASE)
private val fixturePrefix = Regex("^(?:(?:live|rechtstreeks)\\s*:?\\s*)?(?:(?:verslag|registratie)(?:\\s+van\\s+(?:de\\s+)?(?:wedstrijd|het duel))?\\s*:?\\s*)?", RegexOption.IGNORE_CASE)
private val fixtureContext = Regex("\\s+(?:uit de|in de|in het|van het|from the|in the|speelronde|round)\\b", RegexOption.IGNORE_CASE)
private val sportingContext = Regex("\\b(?:voetbal|football|soccer|eredivisie|premier league|champions league|europa league|conference league|uefa|fifa|bundesliga|la liga|laliga|serie a|ligue 1|knvb|tennis|nba|nfl|basketball|basketbal|rugby|cricket|darts|boxing|boksen|ufc)\\b")
private val cancelledEvent = Regex("\\b(?:cancelled|canceled|postponed|abandoned|afgelast|uitgesteld)\\b", RegexOption.IGNORE_CASE)

internal fun isSportsStudioFolded(text: String): Boolean = studioWords.containsMatchIn(text)

/** An airing about a sport is not evidence that its competition is happening live. */
fun isSportsEventExcluded(programme: ProgrammeEntity): Boolean {
    val title = Titles.fold(programme.title)
    val description = Titles.fold(programme.description.orEmpty())
    return isSportsRecapFolded(title) || isSportsRecapFolded(description) || isSportsStudioFolded(title) ||
        descriptionLead.containsMatchIn(description) || nonEventCategories.containsMatchIn(Titles.fold(programme.categories.orEmpty()))
}

private fun fixture(text: String): Boolean {
    val candidate = text.replace(fixturePrefix, "").substringAfterLast(':').split(fixtureContext, limit = 2).first().trim().trimEnd('.', '!', '?')
    val teams = candidate.split(fixtureSeparator)
    return teams.size == 2 && teams.all { team ->
        team.length in 2..60 && team.count(Char::isLetter) >= 2 && team.split(' ').size <= 7 && team.none { it in ";!?\n" }
    }
}

private fun explicitLiveFixture(programme: ProgrammeEntity): Boolean {
    val text = Titles.fold("${programme.title} ${programme.description.orEmpty()} ${programme.categories.orEmpty()}")
    if (!liveWords.containsMatchIn(text)) return false
    if (f1Session(text) != null) return true
    return sportingContext.containsMatchIn(text) && (fixture(programme.title) || fixture(programme.description.orEmpty()))
}

/** A strict match is required before trusting remote status; fresh 'in' means live, never merely on air. */
fun sportsEventStatus(programme: ProgrammeEntity, score: SportScore?, now: Long): SportsEventStatus? {
    if (programme.stop <= now || programme.start > now + 24 * 3600_000L || isSportsEventExcluded(programme)) return null
    val matching = score?.takeIf {
        matchesScore(it, programme.title, programme.start, programme.stop) ||
            matchesScore(it, "${programme.title} ${programme.description.orEmpty()}", programme.start, programme.stop)
    }
    if (matching != null) {
        if (matching.state == "post" || cancelledEvent.containsMatchIn(matching.detail)) return null
        val fresh = now - matching.fetchedAt in 0..120_000L
        if (fresh && matching.state == "in" && programme.start <= now && matching.starts <= now && now - matching.starts <= 8 * 3600_000L) return SportsEventStatus.LIVE
        if (matching.state == "pre" && matching.starts > now && matching.starts <= now + 24 * 3600_000L) return SportsEventStatus.UPCOMING
        // Stale active scores and pre-match coverage must not turn into a live event from the clock alone.
        if (matching.state == "in" || matching.state == "pre") return null
    }
    if (!explicitLiveFixture(programme)) return null
    return if (programme.start <= now) SportsEventStatus.LIVE else SportsEventStatus.UPCOMING
}

fun confirmedLiveSport(programme: ProgrammeEntity, score: SportScore?, now: Long): Boolean =
    sportsEventStatus(programme, score, now) == SportsEventStatus.LIVE
