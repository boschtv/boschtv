package nl.boschtv.tv.core

/**
 * Where a TV channel comes from. Providers sort their channels by country ("┃NL┃ SPORT", "Iran | GEM",
 * "Dz| Canal Algérie"), so that is what a viewer chooses for live TV; films and series go by [Language].
 *
 * A few entries are no country but a group providers use for channels without one of their own: the
 * Arab world, Africa, Latin America. [INTERNATIONAL] is a channel nothing says anything about.
 *
 * To support a new country: add an entry here and a line in CountryTest.
 */
enum class Country(
    /** The ISO code, which names the country in the viewer's own language; null for a group of countries. */
    val iso: String?,
    /** English name, for the groups and for a TV that cannot name countries itself. */
    val label: String,
    /** How providers write it as a label, in capitals. */
    codes: String,
    words: String,
    val language: Language,
    /** Other languages at home here: a category that names one of them is still this country's. */
    val others: Set<Language> = emptySet(),
    /** The free TV guide for this country ([nl.boschtv.tv.data.ExtraGuide]), when there is one. */
    val guide: String? = null,
) {
    NETHERLANDS("NL", "Netherlands", "NL NED NLD HOLLAND DUTCH NL-SUB NL-AUDIO", """dutch|nederland\w*|netherlands|holland\w*""", Language.DUTCH, guide = "NL1"),
    BELGIUM("BE", "Belgium", "BE VL BEL", """belgi\w*|vlaams\w*|vlaanderen|flemish""", Language.FLEMISH, guide = "BE2"),
    UK("GB", "United Kingdom", "UK GB EN ENG", """uk|united kingdom|british|britain|england|english|engelse?""", Language.ENGLISH, guide = "UK1"),
    IRELAND("IE", "Ireland", "IE IRL", """ireland|irish|ierland""", Language.ENGLISH, guide = "IE1"),
    USA("US", "United States", "US USA USS", """usa|united states|americ?an?""", Language.ENGLISH, setOf(Language.SPANISH), "US2"),
    CANADA("CA", "Canada", "CA CAN", """canad\w*""", Language.ENGLISH, setOf(Language.FRENCH), "CA2"),
    AUSTRALIA("AU", "Australia", "AU AUS", """australia\w*""", Language.ENGLISH, guide = "AU1"),
    NEW_ZEALAND("NZ", "New Zealand", "NZ", """new zealand""", Language.ENGLISH, guide = "NZ1"),
    GERMANY("DE", "Germany", "DE GER DEU", """german\w*|deutsch\w*|duitse?|duitsland|alemania""", Language.GERMAN, guide = "DE1"),
    AUSTRIA("AT", "Austria", "AT AUT", """austria\w*|[oö]sterreich\w*|oostenrijk\w*""", Language.GERMAN, guide = "AT1"),
    SWITZERLAND("CH", "Switzerland", "CH SW SUI", """switzerland|swiss|schweiz\w*|suisse|zwitser\w*""", Language.GERMAN, setOf(Language.FRENCH, Language.ITALIAN), "CH1"),
    FRANCE("FR", "France", "FR FRA", """french|france|fran[cç]ais\w*|franse?|frankrijk""", Language.FRENCH, guide = "FR1"),
    SPAIN("ES", "Spain", "ES ESP", """spain|spanish|espa[nñ]\w*|spaanse?|spanje""", Language.SPANISH, guide = "ES1"),
    ITALY("IT", "Italy", "IT ITA", """ital(?:y|ia\w*|i[eë])""", Language.ITALIAN, guide = "IT1"),
    PORTUGAL("PT", "Portugal", "PT POR", """portug\w+""", Language.PORTUGUESE, guide = "PT1"),
    BRAZIL("BR", "Brazil", "BR BRA", """bra[zs]il\w*|brazili[eë]""", Language.PORTUGUESE, guide = "BR1"),
    MEXICO("MX", "Mexico", "MX MEX", """m[eé]xic\w*""", Language.SPANISH, guide = "MX1"),
    ARGENTINA("AR", "Argentina", "ARG", """argentin\w*""", Language.SPANISH, guide = "AR1"),
    CHILE("CL", "Chile", "CL CHI CHL", """chile\w*""", Language.SPANISH, guide = "CL1"),
    COLOMBIA("CO", "Colombia", "COL", """colombia\w*""", Language.SPANISH, guide = "CO1"),
    PERU("PE", "Peru", "PE", """per[uú]|peruvian""", Language.SPANISH, guide = "PE1"),
    ECUADOR("EC", "Ecuador", "EC ECU", """ecuador\w*""", Language.SPANISH, guide = "EC1"),
    BOLIVIA("BO", "Bolivia", "BOL", """bolivia\w*""", Language.SPANISH),
    URUGUAY("UY", "Uruguay", "UY URU", """uruguay\w*""", Language.SPANISH, guide = "UY1"),
    VENEZUELA("VE", "Venezuela", "VE VEN", """venezuela\w*""", Language.SPANISH),
    LATIN_AMERICA(null, "Latin America", "LAT LATAM LATIN", """latin america|am[eé]rica latina|latino\w*|latin""", Language.SPANISH),
    CARIBBEAN(null, "Caribbean", "CAR CARIB", """caribb?ean|caribisch\w*|caraib\w*|suriname|jamaica\w*|curacao|antillen""", Language.ENGLISH),
    POLAND("PL", "Poland", "PL POL", """polish|poland|polska|polski\w*|poolse?|polen""", Language.POLISH, guide = "PL1"),
    TURKEY("TR", "Turkey", "TR TUR", """turk\w*|t[uü]rk\w*""", Language.TURKISH, guide = "TR3"),
    GREECE("GR", "Greece", "GR GRE", """greek|greece|griekse?|griekenland|hellas""", Language.GREEK, guide = "GR1"),
    CYPRUS("CY", "Cyprus", "CY CYP", """cyprus|cypriot""", Language.GREEK, guide = "CY1"),
    ALBANIA("AL", "Albania", "AL ALB", """albania\w*|shqip\w*|albane\w*|kosov\w*""", Language.ALBANIAN, guide = "AL1"),
    ROMANIA("RO", "Romania", "RO ROM ROU", """romania\w*|rom[aâ]nesc\w*|roemeni[eë]|roemeense?""", Language.ROMANIAN, guide = "RO1"),
    BULGARIA("BG", "Bulgaria", "BG BU BUL", """bulgaria\w*|bulgarije|bulgaarse?""", Language.BULGARIAN, guide = "BG1"),
    HUNGARY("HU", "Hungary", "HU HUN", """hungar\w*|magyar\w*|hongarije|hongaarse?""", Language.HUNGARIAN, guide = "HU1"),
    CZECHIA("CZ", "Czechia", "CZ CZE", """czech\w*|[cč]esk\w*|tsjechi\w*""", Language.CZECH, setOf(Language.SLOVAK), "CZ1"),
    SLOVAKIA("SK", "Slovakia", "SK SVK", """slova[ck]\w*|slovensk\w*|slowakije""", Language.SLOVAK, guide = "SK1"),
    SLOVENIA("SI", "Slovenia", "SI SLO", """sloveni\w*""", Language.SLOVENIAN),
    CROATIA("HR", "Croatia", "HR CRO", """croati\w*|hrvatsk\w*|kroati\w*""", Language.BALKAN, guide = "HR1"),
    SERBIA("RS", "Serbia", "RS SRB SER", """serbi\w*|srbij\w*|srpsk\w*|servi[eë]""", Language.BALKAN, guide = "RS1"),
    BOSNIA("BA", "Bosnia and Herzegovina", "BA BIH BOS", """bosni\w*""", Language.BALKAN, guide = "BA1"),
    MACEDONIA("MK", "North Macedonia", "MK MKD", """macedoni\w*""", Language.MACEDONIAN),
    MONTENEGRO("ME", "Montenegro", "MNE", """montenegr\w*|crna gora""", Language.BALKAN),
    BALKANS(null, "Balkans", "EXYU EX-YU YU", """balkan\w*|ex-?yu\w*|yugoslavi\w*""", Language.BALKAN),
    RUSSIA("RU", "Russia", "RU RUS", """russia\w*|russische?|rusland""", Language.RUSSIAN),
    UKRAINE("UA", "Ukraine", "UA UKR", """ukrain\w*|oekra[iï]\w*""", Language.UKRAINIAN, setOf(Language.RUSSIAN), "UA1"),
    LITHUANIA("LT", "Lithuania", "LT LTU", """lithuania\w*|lietuv\w*|litouw\w*""", Language.OTHER, guide = "LT1"),
    LATVIA("LV", "Latvia", "LV LVA", """latvia\w*|letland""", Language.OTHER, guide = "LV1"),
    ESTONIA("EE", "Estonia", "EE EST", """estonia\w*|estland""", Language.OTHER),
    SWEDEN("SE", "Sweden", "SE SWE", """swed\w*|sverige|svensk\w*|zweden|zweedse?""", Language.SWEDISH, guide = "SE1"),
    NORWAY("NO", "Norway", "NO NOR", """norw\w*|norge|norsk\w*|noorwegen|noorse?""", Language.NORWEGIAN, guide = "NO1"),
    DENMARK("DK", "Denmark", "DK DAN DNK", """denmark|danish|danmark|dansk\w*|denemarken|deense?""", Language.DANISH, guide = "DK1"),
    FINLAND("FI", "Finland", "FI FIN", """fin(?:land|nish)|suomi\w*|finse?""", Language.FINNISH, guide = "FI1"),
    ICELAND("IS", "Iceland", "ISL", """iceland\w*|ijsland\w*""", Language.OTHER),
    IRAN("IR", "Iran", "IR IRN IRAN FA", """iran\w*|persian?|farsi""", Language.PERSIAN),
    AFGHANISTAN("AF", "Afghanistan", "AFG", """afghan\w*|afgan\w*""", Language.PERSIAN),
    TAJIKISTAN("TJ", "Tajikistan", "TJ TJK", """tajik\w*""", Language.PERSIAN),
    KURDISTAN(null, "Kurdish channels", "KU KURD KRD", """kurd\w*|koerdisch\w*""", Language.KURDISH),
    ARAB_WORLD(null, "Arab world", "AR ARA ARAB", """arab\w*""", Language.ARABIC),
    EMIRATES("AE", "United Arab Emirates", "AE UAE", """united arab emirates|uae|emirates|emirati|abu dhabi|dubai""", Language.ARABIC, guide = "AE1"),
    SAUDI_ARABIA("SA", "Saudi Arabia", "SA KSA SAU", """saudi\w*""", Language.ARABIC, guide = "SA2"),
    QATAR("QA", "Qatar", "QA QAT", """qatar\w*""", Language.ARABIC),
    KUWAIT("KW", "Kuwait", "KW KWT KUW", """kuwait\w*""", Language.ARABIC),
    BAHRAIN("BH", "Bahrain", "BH BHR", """bahrain\w*""", Language.ARABIC),
    OMAN("OM", "Oman", "OM OMN", """omani?""", Language.ARABIC),
    YEMEN("YE", "Yemen", "YE YEM", """yem[ae]n\w*""", Language.ARABIC),
    IRAQ("IQ", "Iraq", "IQ IRQ", """iraq\w*|irak\w*""", Language.ARABIC, setOf(Language.KURDISH)),
    SYRIA("SY", "Syria", "SY SYR", """syria\w*|syri[eë]""", Language.ARABIC),
    LEBANON("LB", "Lebanon", "LB LBN LEB", """leban\w*|libanon|liban""", Language.ARABIC),
    JORDAN("JO", "Jordan", "JO JOR", """jordan(?:ia\w*)?""", Language.ARABIC),
    PALESTINE("PS", "Palestine", "PS PSE PAL", """palestin\w*""", Language.ARABIC),
    EGYPT("EG", "Egypt", "EG EGY", """egypt\w*|egypte""", Language.ARABIC),
    LIBYA("LY", "Libya", "LY LBY", """li[bv]ya\w*|libi[eë]""", Language.ARABIC),
    TUNISIA("TN", "Tunisia", "TN TUN", """tunis\w*|tunesi\w*""", Language.ARABIC, setOf(Language.FRENCH)),
    ALGERIA("DZ", "Algeria", "DZ ALG DZA", """algeri\w*|alg[eé]rie\w*|algerije""", Language.ARABIC, setOf(Language.FRENCH)),
    MOROCCO("MA", "Morocco", "MA MAR MOR", """moroc\w*|maroc\w*|marok\w*""", Language.ARABIC, setOf(Language.FRENCH)),
    // Not "SD": on a channel that is its picture quality.
    SUDAN("SD", "Sudan", "SDN SUD", """sudan\w*|soedan\w*""", Language.ARABIC),
    SOMALIA("SO", "Somalia", "SO SOM", """somali\w*""", Language.SOMALI),
    ISRAEL("IL", "Israel", "IL ISR IS HEB", """israel\w*|hebrew""", Language.HEBREW, guide = "IL1"),
    ARMENIA("AM", "Armenia", "AM ARM", """armeni\w*|armeense?""", Language.ARMENIAN),
    AZERBAIJAN("AZ", "Azerbaijan", "AZ AZE", """azerb\w*|azeri""", Language.AZERBAIJANI),
    GEORGIA("GE", "Georgia", "GE GEO", """georgian?""", Language.GEORGIAN),
    KAZAKHSTAN("KZ", "Kazakhstan", "KZ KAZ", """ka[sz]akh\w*""", Language.OTHER, setOf(Language.RUSSIAN), "KZ1"),
    UZBEKISTAN("UZ", "Uzbekistan", "UZ UZB", """uzbek\w*""", Language.OTHER),
    INDIA("IN", "India", "IN IND HINDI TAMIL TELUGU MALAYALAM KANNADA MARATHI GUJARATI PUNJABI", """indian?|indiase?|hindi|bollywood|tamil|telugu|malayalam|kannada|marathi|gujarati|punjabi""", Language.HINDI,
        setOf(Language.TAMIL, Language.TELUGU, Language.MALAYALAM, Language.KANNADA, Language.MARATHI, Language.GUJARATI, Language.PUNJABI, Language.BENGALI, Language.ENGLISH), "IN1"),
    PAKISTAN("PK", "Pakistan", "PK PAK URDU", """pakistan\w*|urdu""", Language.URDU),
    BANGLADESH("BD", "Bangladesh", "BD BAN", """bangla\w*|bengali""", Language.BENGALI),
    SRI_LANKA("LK", "Sri Lanka", "LK SRI", """sri ?lanka\w*""", Language.OTHER, setOf(Language.TAMIL)),
    CHINA("CN", "China", "CN CHN", """china|chine(?:se|es)""", Language.CHINESE),
    HONG_KONG("HK", "Hong Kong", "HK HKG", """hong ?kong""", Language.CHINESE, guide = "HK1"),
    TAIWAN("TW", "Taiwan", "TW TWN", """taiwan\w*""", Language.CHINESE),
    JAPAN("JP", "Japan", "JP JAP JPN", """japan\w*""", Language.JAPANESE, guide = "JP1"),
    KOREA("KR", "South Korea", "KR KOR", """korea\w*""", Language.KOREAN, guide = "KR1"),
    THAILAND("TH", "Thailand", "TH THA", """thai\w*""", Language.THAI),
    VIETNAM("VN", "Vietnam", "VN VNM", """viet ?nam\w*""", Language.VIETNAMESE, guide = "VN1"),
    PHILIPPINES("PH", "Philippines", "PH PHL", """filipin\w*|philip\w*|pinoy""", Language.FILIPINO, guide = "PH2"),
    INDONESIA("ID", "Indonesia", "ID IDN", """indones\w*""", Language.INDONESIAN, guide = "ID1"),
    MALAYSIA("MY", "Malaysia", "MY MYS", """malays\w*""", Language.MALAY, guide = "MY1"),
    SINGAPORE("SG", "Singapore", "SG SGP", """singapor\w*""", Language.ENGLISH, guide = "SG1"),
    ASIA(null, "Asia", "ASIA", """asian?|aziatische?""", Language.EAST_ASIAN),
    SOUTH_AFRICA("ZA", "South Africa", "ZA", """south african?|zuid-?afrika\w*""", Language.ENGLISH, guide = "ZA1"),
    NIGERIA("NG", "Nigeria", "NG NGA", """nigeria\w*|nollywood""", Language.AFRICAN, guide = "NG1"),
    KENYA("KE", "Kenya", "KE KEN", """kenya\w*""", Language.AFRICAN, guide = "KE1"),
    GHANA("GH", "Ghana", "GH GHA", """ghana\w*""", Language.AFRICAN),
    ETHIOPIA("ET", "Ethiopia", "ETH", """ethiopia\w*|ethiopi[eë]""", Language.AFRICAN),
    // "AF" is Afghanistan's own code, but on channels it is what providers write for Africa ("Af | DSTV: …").
    AFRICA(null, "Africa", "AF AFR AFRICA DSTV", """african?|afrika\w*|afrique|dstv""", Language.AFRICAN),
    /** A channel whose country nothing gives away: "HBO Live", "4K Channels". */
    INTERNATIONAL(null, "International", "INT INTL", """international""", Language.OTHER);

    val codes: Set<String> = codes.split(' ').toSet()
    /** Short and lasting: what is stored, and the start of a channel's family ("IR/gem tv"). */
    val code: String get() = if (this == UK) "UK" else iso ?: name
    private val words = Regex("""\b(?:$words)(?![\p{L}\p{N}])""", RegexOption.IGNORE_CASE)

    /** Whether [l] is at home here: "┃CA┃ FRENCH" is Canada, "┃NL┃ TURKS" is not the Netherlands. */
    fun speaks(l: Language) = l.spoken == language.spoken || l in others

    companion object {
        private val byCode: Map<String, Country> = entries.flatMap { c -> c.codes.map { it to c } }.toMap()
        private val byKey: Map<String, Country> = entries.associateBy { it.code }
        /** The first look at a name whose category says nothing: channels only the Arab world has. */
        private val arabBrands = Regex("""\b(?:bein|osn|mbc|rotana|alwan|shahid|wayyak|thmanyah|starzplay|al ?jazeera)\b""", RegexOption.IGNORE_CASE)

        fun ofCode(code: String): Country? = byCode[code.trim().uppercase()]
        /** By [Country.code], as stored in the settings. */
        fun stored(code: String): Country? = byKey[code]

        /** The country named first in a text, and the longer name when two start there ("Latin America"). */
        fun ofWords(text: String): Country? = naming(text)?.first

        private fun naming(text: String): Pair<Country, IntRange>? = entries
            .mapNotNull { c -> c.words.find(text)?.let { c to it.range } }
            .minWithOrNull(compareBy({ it.second.first }, { -it.second.last }))

        /** What follows a country that only names a competition: "Saudi PRO LEAGUE", "Spanish LA LIGA". */
        private val competition = Regex("""^[^A-Za-z0-9]*(?:[A-Za-z0-9]+[^A-Za-z0-9]+){0,2}?(?:league|liga|ligue|lig|cup|championship|premiership|bundesliga|eredivisie|serie [ab])(?![A-Za-z0-9])""", RegexOption.IGNORE_CASE)

        /** The country a language comes from first. */
        fun of(l: Language): Country? = entries.firstOrNull { it.language == l } ?: entries.firstOrNull { l in it.others }

        /** The TV's own country, else the one its language comes from. */
        fun ofDevice(locale: java.util.Locale = java.util.Locale.getDefault()): Country =
            entries.firstOrNull { it.iso != null && it.iso == locale.country } ?: of(Language.ofDevice(locale)) ?: UK

        /** The country a label stands for, however it is written: "IR", "FR-4K", "PAKISTAN"; null for "PPV". */
        fun ofTag(tag: String?): Country? {
            val language = Tags.language(tag) ?: return tag?.let(::ofCode)
            return ofCode(tag!!) ?: ofCode(tag.substringBefore('-').substringBefore(' ')) ?: ofWords(tag) ?: of(language) ?: INTERNATIONAL
        }

        /**
         * The country of a group of channels, or null when its name does not say. Its label counts first,
         * but a country named behind it wins when they do not speak the same: "┃NL┃ TURKS NU TE ZIEN" and
         * "UK India" are Turkish and Indian channels, "┃NL┃ ENGLISH PREMIER LEAGUE" and
         * "NL┃ KIJK SAUDI PRO LEAGUE" stay Dutch.
         */
        fun ofCategory(name: String): Country? {
            val label = ChannelLabel.of(Tags.strip(name))
            val home = ofTag(Tags.of(name)) ?: label.country
            val text = if (label.country != null) label.rest else Tags.strip(name)
            val (named, at) = naming(text) ?: return home
            if (home == null) return named
            if (named == INTERNATIONAL || named.language == Language.ENGLISH || home.speaks(named.language)) return home
            return if (competition.containsMatchIn(text.substring(at.last + 1))) home else named
        }

        /** The country only its channels' names give away: "beIN Sports 1", "MBC Drama". */
        fun ofBrand(name: String): Country? = ARAB_WORLD.takeIf { arabBrands.containsMatchIn(name) }
    }
}

/**
 * The label in front of a channel's own name, in the many ways providers write it: "Nl: NPO 1",
 * "Dz| Canal Algérie", "Af | DSTV: Novela", "Sport | Ar: beIN 1", "Spt-VIP | UK: Sky". Only taken for
 * one when every part of it is a country code or a word like "Sport", so "Cops: Reloaded" stays whole.
 */
data class ChannelLabel(val country: Country?, val rest: String) {
    companion object {
        private val part = Regex("""^\s*([^\s:|┃][^:|┃]{0,12}?)\s*([:|┃])\s*(?=\S)""")
        private val topics = setOf(
            "SPORT", "SPORTS", "SPT", "SPT-VIP", "VIP", "KIDS", "MUSIC", "NEWS", "MOVIES", "CINEMA", "QURAN", "ISLAM", "ISLAMIC", "CHRIST", "CHRISTIAN", "DSTV", "24/7", "PPV",
        )

        fun of(name: String): ChannelLabel {
            var rest = name
            var country: Country? = null
            // How far the label surely goes: up to its last country, or its last word before a colon.
            var sure = name
            while (true) {
                val m = part.find(rest) ?: break
                val code = m.groupValues[1].uppercase()
                val here = Country.ofCode(code) ?: Country.ofCode(code.substringBefore('-')).takeIf { '-' in code }
                if (here == null && code !in topics) break
                rest = rest.substring(m.range.last + 1)
                if (here != null) country = here
                if (here != null || m.groupValues[2] == ":") sure = rest
            }
            return ChannelLabel(country, sure)
        }
    }
}
