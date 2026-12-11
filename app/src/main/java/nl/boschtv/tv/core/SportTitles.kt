package nl.boschtv.tv.core

/**
 * Sport guides title every match with its competition ("UEFA Europa League") and put the match itself in
 * the subtitle ("FC Ararat-Armenia - N.E.C"), or, in a provider's guide without subtitles, only in the
 * description ("Verslag van de wedstrijd AZ - SK Sturm Graz, gespeeld in ..."). A match is stored with the
 * two sides as its title and the competition as its subtitle, so every screen shows which match it is.
 */
object SportTitles {
    // Two sides around a spaced dash or "vs": "AZ - SK Sturm Graz", "Sinner – Alcaraz", "Ajax vs PSV".
    private val sides = Regex("""^\s*(.{2,45}?)\s+(?:-|–|—|vs\.?|v)\s+(.{2,45}?)\s*$""", RegexOption.IGNORE_CASE)
    // "... de wedstrijd X - Y, gespeeld ...": the match named in a description, up to a comma, a sentence end or "(".
    private val inText = Regex("""\b(?:wedstrijd|duel|match|spiel|partido|partita|partida|maçı?|kamp)\s+(?:tussen\s+|between\s+|zwischen\s+)?(.{2,45}?\s+(?:-|–|—|vs\.?|tegen|against|gegen)\s+.{2,45}?)(?=,\s|\.\s|[.,]?$|\s\(|\s+(?:gespeeld|played|gespielt|in de|in het|uit de|in the|op |on |am |im ))""", RegexOption.IGNORE_CASE)
    private val against = Regex("""\s+(?:tegen|against|gegen)\s+""", RegexOption.IGNORE_CASE)

    // Sports played by two sides, by the title or the guide's categories. A biathlon or a cross race has a
    // dash under its title too ("Ruddervoorde - Mannen"), but that is a place and a race, not two sides.
    private val twoSides = Regex("""\b(voetbal|football|soccer|fussball|futbol|league|liga|divisie|eredivisie|serie a|ligue|bundesliga|premiership|championship|cup|beker|pokal|coppa|copa|nfl|nba|nhl|mlb|ncaa|wsl|mls|basketbal|basketball|ijshockey|ice hockey|hockey|handbal|handball|rugby|volleybal|volleyball|tennis|atp|wta|darts|snooker|wk|ek|world cup)\b""")

    private val notAMatch = Regex("""\b(specials?|show|magazine?|docu\w*|documentaire|documentary|dokumentation|stories|verhalen|podcast|talkshow|sporttalkshow|quiz)\b""")

    /** [title] and [subtitle] to store: the match and its competition for a match, as they were for anything else. */
    fun of(title: String, subtitle: String?, genres: Long, description: String? = null, categories: String? = null): Pair<String, String?> {
        if ((genres and GuideGenre.SPORT) == 0L) return title to subtitle
        if (!twoSides.containsMatchIn(fold("$title ${categories.orEmpty()}"))) return title to subtitle
        // A magazine or a documentary series has episode titles with a dash ("Bayern Unleashed - Records In Red").
        if (notAMatch.containsMatchIn(fold("$title ${categories.orEmpty()}"))) return title to subtitle
        if (!subtitle.isNullOrBlank()) {
            if (subtitle.trim().equals(title.trim(), ignoreCase = true)) return title to subtitle
            return if (isMatch(subtitle)) subtitle.trim() to title.trim() else title to subtitle
        }
        // No subtitle: the match as the description names it. Not when the title already is a match.
        if (description.isNullOrBlank() || isMatch(title)) return title to subtitle
        val named = inText.find(description)?.groupValues?.get(1)?.trim()?.trimEnd('.')?.replace(against, " - ") ?: return title to subtitle
        return if (isMatch(named)) named to title.trim() else title to subtitle
    }

    private fun isMatch(s: String): Boolean {
        val m = sides.matchEntire(s) ?: return false
        // Both sides a name, not a round or a part ("Ronde 3 - deel 2", "1 - 0"), a race ("Davos - Mannen") or a
        // series of its own ("All Access - World Cup Glory!").
        return m.groupValues.drop(1).none { side ->
            val words = fold(side).split(' ').filter { it.isNotEmpty() }
            side.none(Char::isLetter) || words.firstOrNull() in notNames || words.any { it in raceWords } || fold(side).startsWith("all access")
        }
    }

    private fun fold(s: String) = java.text.Normalizer.normalize(s.lowercase(), java.text.Normalizer.Form.NFD).replace(Regex("""\p{M}+"""), "")

    private val notNames = setOf("deel", "part", "teil", "partie", "parte", "ronde", "round", "runde", "dag", "day", "etappe", "stage", "game", "set", "leg")
    private val raceWords = setOf("mannen", "vrouwen", "heren", "dames", "men", "women", "herren", "damen", "hommes", "femmes", "jongens", "meisjes", "junioren", "sprint", "teamsprint", "afdaling", "slalom", "achtervolging", "pursuit")
}
