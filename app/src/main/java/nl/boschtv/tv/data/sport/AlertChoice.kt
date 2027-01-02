package nl.boschtv.tv.data.sport

import nl.boschtv.tv.data.sport.MatchAlerts.Change

/** What an alert can be about. [BEFORE]: a quarter of an hour before the start. */
enum class AlertKind(val code: Char) { BEFORE('b'), START('s'), GOALS('g'), RED_CARDS('r'), HALF_TIME('h'), END('e') }

/** How an alert shows: a card with OK, a small line at the top, or only in the list of notifications. */
enum class AlertLook { CARD, LINE, LIST }

/**
 * What you want to be told of a match (or of a club you follow) and how: which moments, how it shows, and whether
 * the score is in it. Everything that happens, as a card with the score, until you choose otherwise; the reminder
 * before the start only when asked for.
 */
data class AlertChoice(val kinds: Set<AlertKind> = HAPPENS, val look: AlertLook = AlertLook.CARD, val score: Boolean = true) {

    /** The second half of a match you left is not asked for here, so it always comes. */
    fun tells(c: Change): Boolean = kindOf(c)?.let { it in kinds } ?: true

    fun with(kind: AlertKind, on: Boolean) = copy(kinds = if (on) kinds + kind else kinds - kind)

    /** This choice for a [sport] that may not have what it is about: with nothing left to tell, all of it. */
    fun fitting(sport: SportKind?): AlertChoice = if (offered(sport).any { it in kinds }) this else copy(kinds = HAPPENS)

    fun code(): String = listOf(kinds.sortedBy { it.ordinal }.joinToString("") { "${it.code}" }, look.name, if (score) "1" else "0").joinToString(":")

    companion object {
        /** All that happens in a match. */
        private val HAPPENS: Set<AlertKind> = AlertKind.entries.toSet() - AlertKind.BEFORE

        fun kindOf(c: Change): AlertKind? = when (c) {
            Change.Soon -> AlertKind.BEFORE
            Change.KickOff -> AlertKind.START
            is Change.Scored -> AlertKind.GOALS
            is Change.SentOff -> AlertKind.RED_CARDS
            Change.HalfTime -> AlertKind.HALF_TIME
            Change.FullTime, is Change.Finished -> AlertKind.END
            Change.Resumed -> null
        }

        /** What there is to tell in a sport. A basket every half minute is no news: of those only the start and the end. */
        fun offered(sport: SportKind?): List<AlertKind> =
            if (sport == null || sport == SportKind.FOOTBALL) AlertKind.entries else listOf(AlertKind.BEFORE, AlertKind.START, AlertKind.END)

        /**
         * What [choices] together make of [c]: null when none of them wants it. Asked for twice (both clubs of a match):
         * the clearest look, and no score when one of them leaves it out.
         */
        fun together(choices: List<AlertChoice>, c: Change): AlertChoice? {
            val telling = choices.filter { it.tells(c) }
            if (telling.isEmpty()) return null
            return AlertChoice(telling.flatMapTo(HashSet()) { it.kinds }, telling.minOf { it.look }, telling.all { it.score })
        }

        fun parse(code: String): AlertChoice? {
            val p = code.split(':')
            if (p.size != 3) return null
            return AlertChoice(AlertKind.entries.filterTo(HashSet()) { it.code in p[0] }, AlertLook.entries.firstOrNull { it.name == p[1] } ?: return null, p[2] != "0")
        }

        /** The saved lines, one for each alert: its key and its choice. */
        fun parseAll(saved: String): Map<String, AlertChoice> = saved.lines().mapNotNull { line ->
            val p = line.split('\t', limit = 2)
            if (p.size < 2 || p[0].isBlank()) null else parse(p[1])?.let { p[0] to it }
        }.toMap()

        fun lines(all: Map<String, AlertChoice>): String = all.entries.joinToString("\n") { "${it.key}\t${it.value.code()}" }
    }
}
