package nl.boschtv.tv.core

/**
 * Sport guides title every match with its competition ("UEFA Europa League") and put the match itself in
 * the subtitle ("FC Ararat-Armenia - N.E.C"): a guide full of the same title. A match is stored with the
 * clubs as its title and the competition as its subtitle, so every screen shows which match it is.
 */
object SportTitles {
    // Two sides around a spaced dash or "vs": "AZ - SK Sturm Graz", "Sinner – Alcaraz", "Ajax vs PSV".
    private val sides = Regex("""^\s*(.{2,45}?)\s+(?:-|–|—|vs\.?|v)\s+(.{2,45}?)\s*$""", RegexOption.IGNORE_CASE)

    /** [title] and [subtitle] to store: swapped for a match, as they were for anything else. */
    fun of(title: String, subtitle: String?, genres: Long): Pair<String, String?> {
        if (subtitle.isNullOrBlank() || (genres and GuideGenre.SPORT) == 0L) return title to subtitle
        if (subtitle.trim().equals(title.trim(), ignoreCase = true)) return title to subtitle
        val m = sides.matchEntire(subtitle) ?: return title to subtitle
        // Both sides a name, not a round or a part ("Ronde 3 - deel 2", "1 - 0").
        if (m.groupValues.drop(1).any { side -> side.none(Char::isLetter) || side.trim().lowercase().split(' ').first() in notNames }) return title to subtitle
        return subtitle.trim() to title.trim()
    }

    private val notNames = setOf("deel", "part", "teil", "partie", "parte", "ronde", "round", "runde", "dag", "day", "etappe", "stage", "game", "set", "leg")
}
