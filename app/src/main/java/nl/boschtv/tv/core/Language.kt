package nl.boschtv.tv.core

/**
 * Every content language the app recognises in provider names, by code ("┃DE┃", "FR:", "[PL]") or by
 * word ("German Movies", "Turkse series", "Irani Classic"). The [selectable] ones can be chosen in
 * Settings; the others are only recognised so they can be filtered out.
 *
 * To support a new language: add an entry here (codes as providers write them, words in that language
 * and in Dutch/English), and a line in CoreTest. A name that carries words of two languages gets the
 * first of them in this order. TV channels go by [Country], not by language.
 */
enum class Language(
    val label: String,
    val codes: Set<String>,
    words: String,
    val selectable: Boolean = false,
    /** TMDB locale and watch region for trending lists and descriptions. */
    val locale: String = "en-US",
) {
    DUTCH("Dutch", setOf("NL", "NED", "NLD", "HOLLAND", "DUTCH", "NL-SUB", "NL-AUDIO"), """dutch|nederlands\w*|netherlands|holland\w*""", true, "nl-NL"),
    FLEMISH("Flemish (Belgium)", setOf("BE", "VL", "BEL"), """vlaams\w*|flemish|belgi\w*""", true, "nl-BE"),
    ENGLISH("English", setOf("EN", "UK", "US", "USA", "USS", "GB", "CA", "CA EN", "AU", "IE", "NZ", "ENG"), """english|engelse?|british|american|united kingdom|united states""", true, "en-US"),
    GERMAN("German", setOf("DE", "GER", "AT", "CH", "DEU"), """german|germany|deutsch\w*|duitse?|duitsland""", true, "de-DE"),
    FRENCH("French", setOf("FR", "FRA", "CA FR"), """french|france|fran[cç]ais\w*|franse?|frankrijk""", true, "fr-FR"),
    SPANISH("Spanish", setOf("ES", "ESP", "LAT", "MX"), """spanish|spain|espa[nñ]\w*|spaanse?|spanje|latino|latin""", true, "es-ES"),
    ITALIAN("Italian", setOf("IT", "ITA"), """italian\w*|italia|italy|italiaanse?|itali[eë]""", true, "it-IT"),
    PORTUGUESE("Portuguese", setOf("PT", "BR", "POR"), """portug\w+|brazil\w*|brasil\w*""", true, "pt-PT"),
    POLISH("Polish", setOf("PL", "POL"), """polish|polski\w*|poolse?|poland|polska""", true, "pl-PL"),
    TURKISH("Turkish", setOf("TR", "TUR"), """turk\w*|t[uü]rk[cç]e""", true, "tr-TR"),
    PERSIAN("Persian (Farsi)", setOf("IR", "IRN", "FA", "AF", "AFG"), """persian|farsi|iran\w*|irooni|afghan\w*""", true, "fa-IR"),
    KURDISH("Kurdish", setOf("KU", "KURD"), """kurd\w*|koerdisch\w*""", true, "ku-TR"),
    ARABIC("Arabic", setOf("AR", "ARA"), """arab\w*""", true, "ar-AE"),
    TAMIL("Tamil", setOf("TAMIL"), """tamil""", true, "ta-IN"),
    TELUGU("Telugu", setOf("TELUGU"), """telugu""", true, "te-IN"),
    MALAYALAM("Malayalam", setOf("MALAYALAM"), """malayalam""", true, "ml-IN"),
    KANNADA("Kannada", setOf("KANNADA"), """kannada""", true, "kn-IN"),
    MARATHI("Marathi", setOf("MARATHI"), """marathi""", true, "mr-IN"),
    GUJARATI("Gujarati", setOf("GUJARATI"), """gujarati""", true, "gu-IN"),
    PUNJABI("Punjabi", setOf("IN-PB", "PUNJABI"), """punjabi""", true, "pa-IN"),
    BENGALI("Bengali", setOf("BD", "IN-BD"), """bengali|bangla\w*""", true, "bn-BD"),
    URDU("Urdu", setOf("PK", "PAK", "URDU"), """urdu|pakistan\w*""", true, "ur-PK"),
    HINDI("Hindi", setOf("IN", "HINDI"), """hindi|indian?|indiase?|bollywood""", true, "hi-IN"),
    GREEK("Greek", setOf("GR", "GRE"), """greek|greece|griekse?|griekenland""", true, "el-GR"),
    ALBANIAN("Albanian", setOf("AL", "ALB"), """albania\w*|shqip\w*|albane\w*""", true, "sq-AL"),
    ROMANIAN("Romanian", setOf("RO", "ROM"), """romania\w*|rom[aâ]nesc\w*|roemeense?""", true, "ro-RO"),
    UKRAINIAN("Ukrainian", setOf("UA", "UKR"), """ukrain\w*|oekra[iï]\w*""", true, "uk-UA"),
    RUSSIAN("Russian", setOf("RU", "RUS"), """russian?|russische?|rusland""", true, "ru-RU"),
    SWEDISH("Swedish", setOf("SE", "SWE"), """swedish|sweden|svensk\w*|zweedse?""", true, "sv-SE"),
    NORWEGIAN("Norwegian", setOf("NO", "NOR"), """norwegian|norway|norsk\w*|noorse?""", true, "nb-NO"),
    DANISH("Danish", setOf("DK", "DAN"), """danish|denmark|dansk\w*|deense?""", true, "da-DK"),
    FINNISH("Finnish", setOf("FI"), """finnish|finland|suomi\w*|finse?""", true, "fi-FI"),
    BALKAN("Serbian, Croatian, Bosnian", setOf("EXYU", "EX-YU", "HR", "RS", "BA", "SRB", "BIH", "CRO"), """balkan\w*|ex-?yu\w*|serbian?|croatian?|bosnian?|srpsk\w*|hrvatsk\w*|servisch\w*|kroatisch\w*""", true, "sr-RS"),
    BULGARIAN("Bulgarian", setOf("BG", "BUL"), """bulgarian?|bulgaarse?""", true, "bg-BG"),
    MACEDONIAN("Macedonian", setOf("MK", "MKD"), """macedonian?""", true, "mk-MK"),
    SLOVENIAN("Slovenian", setOf("SI", "SLO"), """slovenian?|slovenij\w*|sloveense?""", true, "sl-SI"),
    HUNGARIAN("Hungarian", setOf("HU", "HUN"), """hungarian?|hungary|magyar\w*|hongaarse?""", true, "hu-HU"),
    CZECH("Czech", setOf("CZ", "CZE"), """czech\w*|[cč]esk\w*|tsjechische?""", true, "cs-CZ"),
    SLOVAK("Slovak", setOf("SK", "SVK"), """slovak\w*|slovensk\w*|slowaakse?""", true, "sk-SK"),
    HEBREW("Hebrew", setOf("IL", "ISR", "HEB"), """hebrew|israel\w*|hebreeuwse?""", true, "he-IL"),
    ARMENIAN("Armenian", setOf("ARM"), """armenian?|armeense?""", true, "hy-AM"),
    AZERBAIJANI("Azerbaijani", setOf("AZ", "AZE"), """azerbai\w*|azeri""", true, "az-AZ"),
    GEORGIAN("Georgian", setOf("GEO"), """georgian""", true, "ka-GE"),
    KOREAN("Korean", setOf("KR", "KOR"), """korea\w*""", true, "ko-KR"),
    JAPANESE("Japanese", setOf("JP", "JAP", "JPN"), """japan\w*""", true, "ja-JP"),
    CHINESE("Chinese", setOf("CN", "CHN", "HK", "TW"), """chinese|chin[ae]\w*|mandarin|cantonese|taiwan\w*""", true, "zh-CN"),
    THAI("Thai", setOf("TH", "THA"), """thai\w*""", true, "th-TH"),
    VIETNAMESE("Vietnamese", setOf("VN"), """vietnam\w*""", true, "vi-VN"),
    FILIPINO("Filipino", setOf("PH"), """filipin\w*|philippin\w*|pinoy|tagalog""", true, "tl-PH"),
    INDONESIAN("Indonesian", setOf("ID", "IDN"), """indonesia\w*""", true, "id-ID"),
    MALAY("Malay", setOf("MY", "MYS"), """malay|malaysia\w*""", true, "ms-MY"),
    SOMALI("Somali", setOf("SOM"), """somali\w*""", true, "so-SO"),
    // Recognised only, to keep them out: too broad to be one language.
    NORDIC("Nordic", setOf("IS"), """nordic|scandinavi\w*"""),
    EAST_ASIAN("East Asian", setOf("ASIA"), """asian?|aziatische?"""),
    AFRICAN("African", setOf("AFR", "NG", "ZA"), """african?|afrikaanse?|nollywood|nigeria\w*"""),
    /** A code between explicit tag markers ("┃XY┃") that is no language we know: a foreign one. */
    OTHER("Other", emptySet(), """\b\B""");

    private val words = Regex("""\b($words)\b""", RegexOption.IGNORE_CASE)
    val region: String get() = locale.substringAfter('-')
    /** "fa", "nl": the language without its country. */
    val iso: String get() = locale.substringBefore('-')
    /** What names it in a title's versions ([ofToken]). */
    val token: String get() = if (this == FLEMISH) "vl" else iso

    /** What is spoken: Flemish is Dutch, so both make one step in the viewer's order. */
    val spoken: Language get() = if (this == FLEMISH) DUTCH else this

    /**
     * Where films keep the sound they were made with and get subtitles. A provider's Dutch and English copy of a film
     * then sound the same, while its German one is usually dubbed without saying so.
     */
    val keepsSound: Boolean get() = this in SUBTITLED

    companion object {
        private val SUBTITLED by lazy { setOf(DUTCH, FLEMISH, ENGLISH, SWEDISH, NORWEGIAN, DANISH, FINNISH, GREEK, ROMANIAN, BALKAN, SLOVENIAN) }
        private val byCode: Map<String, Language> = entries.flatMap { l -> l.codes.map { it to l } }.toMap()
        val allCodes: Set<String> get() = byCode.keys
        val choices: List<Language> = entries.filter { it.selectable }

        fun ofCode(code: String?): Language? = code?.let { byCode[it.uppercase()] }

        /** First language named in words, or null. */
        fun ofWords(text: String): Language? = entries.firstOrNull { it != OTHER && it.words.containsMatchIn(text) }

        fun ofToken(token: String): Language? = choices.firstOrNull { it.token == token }

        fun named(name: String?): Language = chosen(name) ?: DUTCH

        /** A stored choice, or null when it is none (any more). */
        fun chosen(name: String?): Language? = entries.firstOrNull { it.name == name && it.selectable }

        /** The TV's own language, as a starting point for new installs (Dutch on a Belgian TV is Flemish). */
        fun ofDevice(locale: java.util.Locale = java.util.Locale.getDefault()): Language = when (val l = locale.language) {
            "nl" -> if (locale.country == "BE") FLEMISH else DUTCH
            "no", "nn" -> NORWEGIAN
            "hr", "bs" -> BALKAN
            "iw" -> HEBREW
            "in" -> INDONESIAN
            "fil" -> FILIPINO
            "ckb" -> KURDISH
            else -> choices.firstOrNull { it.iso == l } ?: ENGLISH
        }
    }
}
