package nl.boschtv.tv.core

import java.text.Normalizer

/**
 * What a programme in the TV guide is, from the guide's own category words ("Komedie", "Dramaseries",
 * "Voetbal", "Kids & Family") and, where those say nothing, its title. One bit per kind, so a comedy film
 * is FILM and COMEDY at once and the Live TV page can ask for "films tonight" or "comedy tomorrow".
 */
object GuideGenre {
    const val FILM = 1L shl 0
    const val SERIES = 1L shl 1
    const val NEWS = 1L shl 2
    const val SPORT = 1L shl 3
    const val KIDS = 1L shl 4
    const val DOCUMENTARY = 1L shl 5
    const val COMEDY = 1L shl 6
    const val DRAMA = 1L shl 7
    const val CRIME = 1L shl 8
    const val ACTION = 1L shl 9
    const val ROMANCE = 1L shl 10
    const val HORROR = 1L shl 11
    const val FANTASY = 1L shl 12
    const val REALITY = 1L shl 13
    const val ENTERTAINMENT = 1L shl 14
    const val MUSIC = 1L shl 15
    const val NATURE = 1L shl 16
    const val LIFESTYLE = 1L shl 17
    const val TALK = 1L shl 18
    const val FOOTBALL = 1L shl 19
    const val MOTORSPORT = 1L shl 20
    const val ANIMATION = 1L shl 21
    const val ADULT = 1L shl 22
    const val SOAP = 1L shl 23
    const val HISTORY = 1L shl 24

    // Before [words], which uses it while being made.
    private val marks = Regex("""\p{Mn}+""")

    /** Words in many languages, folded (lower case, no accents), each matched as the start of a word. */
    private val words: List<Pair<String, Long>> = listOf(
        // Films
        "film" to FILM, "movie" to FILM, "speelfilm" to FILM, "spielfilm" to FILM, "pelicula" to FILM, "cinema" to FILM, "sinema" to FILM,
        "telefilm" to FILM, "tv-film" to FILM, "tv film" to FILM,
        // Series
        "serie" to SERIES, "series" to SERIES, "dramaserie" to (SERIES or DRAMA), "sitcom" to (SERIES or COMEDY), "miniserie" to SERIES,
        "dizi" to SERIES, "soap" to (SERIES or SOAP), "telenovela" to (SERIES or SOAP), "anthology" to SERIES, "bloemlezing" to SERIES,
        // News and current affairs
        "nieuws" to NEWS, "news" to NEWS, "nachrichten" to NEWS, "journal" to NEWS, "noticias" to NEWS, "haber" to NEWS, "actualite" to NEWS,
        "weer" to NEWS, "weather" to NEWS, "wetter" to NEWS, "politiek" to NEWS, "politic" to NEWS, "business & financ" to NEWS,
        // Sport
        "sport" to SPORT, "deportes" to SPORT, "spor" to SPORT, "voetbal" to (SPORT or FOOTBALL), "football" to (SPORT or FOOTBALL),
        "soccer" to (SPORT or FOOTBALL), "fussball" to (SPORT or FOOTBALL), "futbol" to (SPORT or FOOTBALL), "futbal" to (SPORT or FOOTBALL),
        "motorsport" to (SPORT or MOTORSPORT), "formule 1" to (SPORT or MOTORSPORT), "formula 1" to (SPORT or MOTORSPORT), "motorsport" to (SPORT or MOTORSPORT),
        "tennis" to SPORT, "golf" to SPORT, "darts" to SPORT, "wielren" to SPORT, "cycling" to SPORT, "schaats" to SPORT, "basketbal" to SPORT,
        "ijshockey" to SPORT, "hockey" to SPORT, "snooker" to SPORT, "rugby" to SPORT, "american football" to SPORT, "paardensport" to SPORT,
        "multisport" to SPORT, "atletiek" to SPORT, "athletics" to SPORT, "boxing" to SPORT, "boksen" to SPORT, "biathlon" to SPORT, "ski" to SPORT,
        // Children
        "kinder" to KIDS, "kids" to KIDS, "children" to KIDS, "kinderen" to KIDS, "jeugd" to KIDS, "enfant" to KIDS, "infantil" to KIDS,
        "cocuk" to KIDS, "familie" to KIDS, "family" to KIDS,
        "animat" to ANIMATION, "cartoon" to (ANIMATION or KIDS), "anime" to ANIMATION, "tekenfilm" to (ANIMATION or KIDS), "zeichentrick" to (ANIMATION or KIDS),
        // Documentary and knowledge
        "documentair" to DOCUMENTARY, "documentar" to DOCUMENTARY, "dokumentar" to DOCUMENTARY, "docu" to DOCUMENTARY, "belgesel" to DOCUMENTARY,
        "wetenschap" to DOCUMENTARY, "science" to DOCUMENTARY, "educatie" to DOCUMENTARY, "education" to DOCUMENTARY, "technolog" to DOCUMENTARY,
        "geschiedenis" to (DOCUMENTARY or HISTORY), "history" to (DOCUMENTARY or HISTORY), "historisch" to HISTORY, "historical" to HISTORY, "biografie" to DOCUMENTARY, "biograph" to DOCUMENTARY,
        "natuur" to (NATURE or DOCUMENTARY), "nature" to (NATURE or DOCUMENTARY), "dieren" to NATURE, "animals" to NATURE, "wildlife" to NATURE, "outdoor" to NATURE,
        // Moods
        "komedie" to COMEDY, "comedy" to COMEDY, "komodie" to COMEDY, "comedie" to COMEDY, "humor" to COMEDY, "comedia" to COMEDY, "romantische komedie" to (COMEDY or ROMANCE),
        "drama" to DRAMA, "docudrama" to (DRAMA or DOCUMENTARY),
        "misdaad" to CRIME, "crime" to CRIME, "krimi" to CRIME, "detective" to CRIME, "policier" to CRIME, "thriller" to CRIME, "mysterie" to CRIME, "mystery" to CRIME, "recht" to CRIME,
        "actie" to ACTION, "action" to ACTION, "avontuur" to ACTION, "adventure" to ACTION, "abenteuer" to ACTION, "western" to ACTION, "oorlog" to ACTION, "war" to ACTION,
        "romantiek" to ROMANCE, "romance" to ROMANCE, "romantic" to ROMANCE, "liefde" to ROMANCE,
        "horror" to HORROR, "griezel" to HORROR, "paranormaal" to HORROR, "paranormal" to HORROR,
        "fantasy" to FANTASY, "sciencefiction" to FANTASY, "science fiction" to FANTASY, "sci-fi" to FANTASY, "scifi" to FANTASY,
        // Shows
        "reality" to REALITY, "docusoap" to REALITY, "realityshow" to REALITY,
        "entertainment" to ENTERTAINMENT, "amusement" to ENTERTAINMENT, "show" to ENTERTAINMENT, "spelshow" to ENTERTAINMENT, "game show" to ENTERTAINMENT,
        "quiz" to ENTERTAINMENT, "variete" to ENTERTAINMENT, "variety" to ENTERTAINMENT, "veiling" to ENTERTAINMENT,
        "talkshow" to TALK, "talk show" to TALK, "interview" to TALK, "sporttalkshow" to (TALK or SPORT),
        "muziek" to MUSIC, "music" to MUSIC, "musik" to MUSIC, "musique" to MUSIC, "musica" to MUSIC, "concert" to MUSIC, "dans" to MUSIC, "dance" to MUSIC,
        "culinair" to LIFESTYLE, "cooking" to LIFESTYLE, "koken" to LIFESTYLE, "food" to LIFESTYLE, "reizen" to LIFESTYLE, "travel" to LIFESTYLE,
        "home & garden" to LIFESTYLE, "wonen" to LIFESTYLE, "tuin" to LIFESTYLE, "doe-het-zelf" to LIFESTYLE, "bouwen" to LIFESTYLE, "mode" to LIFESTYLE,
        "fashion" to LIFESTYLE, "lifestyle" to LIFESTYLE, "gezondheid" to LIFESTYLE, "health" to LIFESTYLE, "auto" to LIFESTYLE, "shoppen" to LIFESTYLE, "shopping" to LIFESTYLE,
        // Not for the rows
        "erotiek" to ADULT, "erotisch" to ADULT, "erotic" to ADULT, "erotik" to ADULT, "adult" to ADULT, "xxx" to ADULT, "porn" to ADULT,
    ).map { (w, bits) -> fold(w) to bits }

    private fun fold(s: String) = marks.replace(Normalizer.normalize(s.lowercase(), Normalizer.Form.NFD), "")

    /** The bits for a programme with these category words ("Komedie|Film") and this title. */
    fun of(categories: List<String>, title: String? = null, subtitle: String? = null): Long {
        var bits = 0L
        for (c in categories) {
            val f = " " + fold(c) + " "
            for ((w, b) in words) if (f.contains(" $w") || f.contains("-$w") || f.contains("/$w")) bits = bits or b
        }
        // A guide without categories (most providers): the title itself sometimes says it.
        if (bits == 0L && title != null) {
            val t = " " + fold(title) + " "
            if (newsTitle.containsMatchIn(t)) bits = bits or NEWS
            if (sportTitle.containsMatchIn(t)) bits = bits or SPORT
        }
        // "UEFA Champions League" with "Arsenal - Real Madrid" under it: a football match.
        if (bits and SPORT != 0L && subtitle != null && matchUp.containsMatchIn(subtitle)) bits = bits or FOOTBALL
        return bits
    }

    private val newsTitle = Regex("""\b(journaal|nieuws|news|nachrichten|tagesschau|haberler|telediario)\b""")
    private val sportTitle = Regex("""\b(voetbal|football|fussball|futbol|champions league|europa league|conference league|nations league|eredivisie|eerste divisie|keuken kampioen|knvb beker|jupiler|pro league|premier league|championship|fa cup|carabao cup|efl|bundesliga|dfb pokal|la ?liga|copa del rey|serie a|coppa italia|ligue 1|super lig|world cup|wk voetbal|ek voetbal|formule 1|formula 1|grand prix|motogp|darts|tennis|atp|wta|nba|nfl|nhl)\b""")
    private val matchUp = Regex("""\S\s+[-–]\s+\S""")

    /** Whether any of [mask] is in [bits]. */
    fun any(bits: Long, mask: Long) = bits and mask != 0L
}
