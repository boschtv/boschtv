package nl.boschtv.tv.core

/** Real genres. Provider categories are only ever used as a signal to derive these. */
/**
 * Real genres. Provider categories are only ever used as a signal to derive these. Each pattern holds
 * the word in the languages a viewer can choose (Dutch, English, German, French, Spanish, Italian,
 * Portuguese, Polish, Turkish, Arabic transliterations aside), so any provider's naming is understood.
 */
enum class Genre(val label: String, pattern: String) {
    ACTION("Action", """\b(acti(e|on)|acci[oó]n|azione|a[cç][aã]o|akcj[ai]|aksiyon)\b"""),
    ADVENTURE("Adventure", """\b(adventure|avontuur|abenteuer|aventur\w*|avventur\w*|przygod\w*|macera)"""),
    COMEDY("Comedy", """\b(comed(y|ie|ia)|kom[eö]di[ea]?|com[eé]die|commedia|cabaret|humor|komedia)"""),
    DRAMA("Drama", """\b(drama|dramma|drame|dram|soap)"""),
    THRILLER("Thriller", """\b(thriller|gerilim)"""),
    CRIME("Crime", """\b(crime|misdaad|krimi\w*|policier|crimen|policial|poliziesco|krymina\w*|su[cç])\b"""),
    ROMANCE("Romance", """\b(roman(ce|tiek|tisch|tic|tik|tique|tico|tica|tyczn\w*)|romant)"""),
    SCIFI("Science fiction", """\b(sci[- ]?fi|science[- ]?fiction|ciencia ficci[oó]n|fantascienza|fic[cç][aã]o cient\w*|bilim kurgu)"""),
    FANTASY("Fantasy", """\bfantas(y|ie|[ií]a|tique|tico|tyka)"""),
    HORROR("Horror", """\b(horror|griezel|grusel|[eé]pouvante|terror|korku)"""),
    MYSTERY("Mystery", """\b(myster|misterio|mistero|mist[eé]rio|gizem)"""),
    FAMILY("Family", """\b(famil(y|ie|ia|le)|aile)\b"""),
    KIDS("Kids", """\b(kids?|kinderen|kinder|jeugd|baby|peuter|k3|nick\w*|cartoon|sinterklaas|enfants?|jeunesse|ni[nñ]os|infantil|bambini|dzieci|[cç]ocuk)\b"""),
    ANIMATION("Animation", """\b(animati(e|on)|animaci[oó]n|anima[cç][aã]o|animazione|animacj[ai]|animasyon|cartoon|tekenfilm|trickfilm|dessins? anim[eé]s?)"""),
    ANIME("Anime", """\banime\b"""),
    DOCUMENTARY("Documentary", """\b(docu\w*|dokument\w*|belgesel|mostanad|national geographic)"""),
    HISTORY("History", """\b(histor\w+|geschiedenis|geschicht\w*|storic\w*|tarih\w*)"""),
    WAR("War", """\b(war|oorlog|krieg\w*|guerre|guerra|wojn\w*|wojenn\w*|sava[sş])\b"""),
    WESTERN("Western", """\bwestern"""),
    MUSIC("Music", """\b(musi[ck]\w*|muziek|musique|m[uú]sica|muzyk\w*|m[uü]zik|concert\w*|konzert\w*|festivals?)"""),
    REALITY("Reality", """\b(reality|talk|90 day)"""),
    SPORT("Sport", """\b(sports?|deportes?|esportes?|f1|mxgp|motocross|darts|nascar|ufc|wwe|glory|pfl|dazn|feyenoord|vro+m|race cafe|boks|formula1?|espn|fu[sß]ball|f[uú]tbol|futebol|calcio)\b""");

    val bit: Long = 1L shl ordinal
    private val regex = Regex(pattern, RegexOption.IGNORE_CASE)

    companion object {
        /** Bitmask of every genre mentioned in free text ("Action & Adventure / Komedie", "NL ACTIE"). */
        fun mask(text: String?): Long {
            if (text.isNullOrBlank()) return 0
            var m = 0L
            for (g in entries) if (g.regex.containsMatchIn(text)) m = m or g.bit
            return m
        }

        fun of(mask: Long): List<Genre> = entries.filter { mask and it.bit != 0L }
        fun labels(mask: Long, max: Int = 3): String = of(mask).take(max).joinToString(", ") { it.label }
    }
}

/**
 * Two genres that together make a genre of their own: a romantic comedy is a title that is both a
 * comedy and a romance. Nothing extra is stored; a mix is simply both genres at once.
 */
enum class Mix(val a: Genre, val b: Genre) {
    ROMCOM(Genre.COMEDY, Genre.ROMANCE),
    ACTION_COMEDY(Genre.ACTION, Genre.COMEDY),
    CRIME_THRILLER(Genre.CRIME, Genre.THRILLER),
    SCIFI_ACTION(Genre.SCIFI, Genre.ACTION),
    ROMANTIC_DRAMA(Genre.ROMANCE, Genre.DRAMA),
    HORROR_COMEDY(Genre.HORROR, Genre.COMEDY),
    CRIME_DRAMA(Genre.CRIME, Genre.DRAMA),
    WAR_DRAMA(Genre.WAR, Genre.DRAMA),
    FANTASY_ADVENTURE(Genre.FANTASY, Genre.ADVENTURE),
    FAMILY_ANIMATION(Genre.ANIMATION, Genre.FAMILY),
    MYSTERY_THRILLER(Genre.MYSTERY, Genre.THRILLER);

    val bits: Long get() = a.bit or b.bit

    companion object {
        /** The mix that is exactly these genres, if any. */
        fun of(mask: Long): Mix? = entries.firstOrNull { it.bits == mask }
    }
}

/** Streaming services, recognised from provider category names. Order = display priority. */
enum class Service(val label: String, pattern: String, val color: Long) {
    NETFLIX("Netflix", "netflix", 0xFFE50914),
    PRIME("Prime Video", "prime|amazon", 0xFF1399FF),
    DISNEY("Disney+", "disney", 0xFF0E47BA),
    VIDEOLAND("Videoland", "videoland", 0xFFE4003A),
    HBO("HBO Max", """hbo|\bmax\b""", 0xFF7B2FF7),
    APPLE("Apple TV+", "apple", 0xFF8E8E93),
    SKYSHOWTIME("SkyShowtime", "skyshowtime", 0xFF6E3CE6),
    VIAPLAY("Viaplay", "viaplay", 0xFFE4126B),
    NPO("NPO Start", """\bnpo\b""", 0xFFFF6D00),
    NLZIET("NLZIET", "nlziet", 0xFF00B3A1),
    PARAMOUNT("Paramount+", "paramount", 0xFF0064FF),
    DISCOVERY("Discovery+", "discovery", 0xFF2175D9),
    PATHE("Pathé Thuis", """path[eé]""", 0xFFF5B400),
    HULU("Hulu", "hulu", 0xFF1CE783),
    PEACOCK("Peacock", "peacock", 0xFF5B5B5B),
    STREAMZ("Streamz", "streamz", 0xFF00C2B2),
    VTM("VTM GO", "vtm", 0xFFE3004F),
    VRT("VRT MAX", "vrt", 0xFF5541F0),
    BBC("BBC", """\bbbc\b""", 0xFFB80000),
    CANAL("Canal+", "canal", 0xFF2B2B2B),
    KIJK("KIJK", """\bkijk\b""", 0xFF00A9E0),
    MGM("MGM+", """\bmgm""", 0xFFB5892F),
    CRUNCHYROLL("Crunchyroll", "crunchyroll", 0xFFF47521),
    NATGEO("National Geographic", "national geographic", 0xFFFFCC00);

    val bit: Long = 1L shl ordinal
    private val regex = Regex(pattern, RegexOption.IGNORE_CASE)

    companion object {
        fun mask(text: String): Long {
            var m = 0L
            for (s in entries) if (s.regex.containsMatchIn(text)) m = m or s.bit
            return m
        }

        fun of(mask: Long): List<Service> = entries.filter { mask and it.bit != 0L }
    }
}

/** Editorial signals that provider categories carry besides genre and service. */
object Flags {
    const val TOP = 1
    const val CINEMA = 2
    const val CHRISTMAS = 4
    const val SINTERKLAAS = 8

    private val top = Regex("""\b(top ?\d{2,3}|trending|populair\w*|popular\w*|beliebt\w*|tendances?|tendencias?|pi[uù] vist\w*|pop[uü]ler)\b""", RegexOption.IGNORE_CASE)
    /**
     * "Now in cinemas", as providers name it in different languages: bioscoop, cinema, kino, ciné,
     * cine, en salles, in theaters, box office. Old-film collections ("Cinema Classics") also match;
     * the cinema row only shows recent years, so those never surface there.
     */
    private val cinema = Regex("""\b(bioscoop\w*|cinemas?|kino|cin[eé]|cin[eé]ma|en salles|in theat(er|re)s?|box ?office)\b""", RegexOption.IGNORE_CASE)
    private val christmas = Regex("""\b(kerst\w*|christmas|xmas|weihnacht\w*|no[eë]l|navidad\w*|natal\w*|[sś]wi[aą]t\w*|yılbaşı|yilbasi)\b""", RegexOption.IGNORE_CASE)
    private val sint = Regex("""\bsinterklaas\b""", RegexOption.IGNORE_CASE)

    fun of(text: String): Int {
        var f = 0
        if (top.containsMatchIn(text)) f = f or TOP
        if (cinema.containsMatchIn(text)) f = f or CINEMA
        if (christmas.containsMatchIn(text)) f = f or CHRISTMAS
        if (sint.containsMatchIn(text)) f = f or SINTERKLAAS
        return f
    }
}

/** A country whose TV channels the viewer wants, all of them or only those for sport. */
data class TvCountry(val country: Country, val sportOnly: Boolean = false)

/**
 * What the viewer wants to see. Films and series: their [languages] in order, the first one leading and
 * each next one filling in for what is missing. TV channels: their countries ([tv]), in their own order.
 */
data class ContentPrefs(
    val languages: List<Language> = listOf(Language.DUTCH, Language.FLEMISH, Language.ENGLISH),
    val tv: List<TvCountry> = listOf(TvCountry(Country.NETHERLANDS), TvCountry(Country.BELGIUM), TvCountry(Country.UK, sportOnly = true)),
    /** The one language chosen before there was a list: favourites from then point at channels numbered by it. */
    val legacyHome: Language = Language.DUTCH,
) {
    val home: Language get() = languages.firstOrNull() ?: Language.ENGLISH

    /** The languages as steps in the viewer's order; Dutch and Flemish are one. */
    val steps: List<Language> = languages.map { it.spoken }.distinct()

    /** The step of a language: 0 for the viewer's own, null when it is not wanted. */
    fun rank(l: Language): Int? = steps.indexOf(l.spoken).takeIf { it >= 0 && (l in languages || l == Language.DUTCH) }

    /** Exactly the viewer's first language. Flemish titles stay behind for a Dutch viewer; Dutch ones are a Fleming's own. */
    fun own(l: Language): Boolean = l == home || (home == Language.FLEMISH && l == Language.DUTCH)

    val country: Country get() = tv.firstOrNull()?.country ?: Country.INTERNATIONAL

    fun tv(c: Country): TvCountry? = tv.firstOrNull { it.country == c }

    /**
     * What a country's channels start with in [ChannelCopies.family]. The first three keep the numbers they
     * had when the app knew only "own, regional, English", so favourites and what was last watched stay.
     */
    fun prefix(c: Country): String = when (c) {
        Country.of(legacyHome) -> "0"
        Country.BELGIUM -> if (legacyHome == Language.DUTCH) "1" else c.code
        Country.UK -> "2"
        else -> c.code
    }

    fun countryOf(family: String): Country? = when (val p = family.substringBefore('/')) {
        "0" -> Country.of(legacyHome)
        "1" -> Country.BELGIUM
        "2" -> Country.UK
        else -> Country.stored(p)
    }

    /** A favourite or a recent channel from when all [c]'s channels were numbered with the first language's or as English. */
    fun moved(prefix: String, c: Country): Boolean = when (prefix) {
        "0" -> c.speaks(legacyHome)
        "2" -> c.speaks(Language.ENGLISH) || c == Country.INTERNATIONAL
        else -> false
    }

    val storedLanguages: String get() = languages.joinToString(",") { it.name }
    val storedTv: String get() = tv.joinToString(",") { it.country.code + if (it.sportOnly) ":sport" else "" }

    /** These choices with the stored lists ([storedLanguages], [storedTv]) in their place, where there are any. */
    fun with(languages: String?, tv: String?): ContentPrefs = copy(
        languages = languages?.split(',')?.mapNotNull(Language::chosen)?.distinct()?.ifEmpty { null } ?: this.languages,
        tv = tv?.split(',')?.mapNotNull { part -> Country.stored(part.substringBefore(':'))?.let { TvCountry(it, part.endsWith(":sport")) } }
            ?.distinctBy { it.country }?.ifEmpty { null } ?: this.tv,
    )

    companion object {
        /** For someone new: their TV's language and country, with English films and British sport beside them. */
        fun start(language: Language, country: Country) = ContentPrefs(
            languages = (listOf(language) + listOfNotNull(Language.FLEMISH.takeIf { language == Language.DUTCH }, Language.DUTCH.takeIf { language == Language.FLEMISH }) + Language.ENGLISH).distinct(),
            tv = listOf(TvCountry(country)) + listOfNotNull(TvCountry(Country.UK, sportOnly = true).takeIf { country != Country.UK }),
        )

        /** The settings from before there were lists: one language, with Flemish, English and English TV on or off. */
        fun legacy(home: Language, belgian: Boolean, english: Boolean, englishLive: Boolean): ContentPrefs {
            val languages = buildList {
                add(home)
                if (home == Language.DUTCH && belgian) add(Language.FLEMISH)
                if (home == Language.FLEMISH) add(Language.DUTCH)
                if (english && home != Language.ENGLISH) add(Language.ENGLISH)
            }
            val englishTv = listOf(Country.UK, Country.USA, Country.CANADA, Country.AUSTRALIA, Country.IRELAND, Country.NEW_ZEALAND)
            val own = when (home) {
                Language.DUTCH -> listOfNotNull(Country.NETHERLANDS, Country.BELGIUM.takeIf { belgian })
                Language.FLEMISH -> listOf(Country.BELGIUM, Country.NETHERLANDS)
                Language.ENGLISH -> englishTv + Country.INTERNATIONAL
                Language.GERMAN -> listOf(Country.GERMANY, Country.AUSTRIA, Country.SWITZERLAND)
                Language.SPANISH -> listOf(Country.SPAIN, Country.LATIN_AMERICA, Country.MEXICO)
                Language.PORTUGUESE -> listOf(Country.PORTUGAL, Country.BRAZIL)
                else -> listOfNotNull(Country.of(home))
            }
            val extra = when {
                home == Language.ENGLISH -> emptyList()
                englishLive -> (englishTv + Country.INTERNATIONAL).map { TvCountry(it) }
                english -> listOf(TvCountry(Country.UK, sportOnly = true))
                else -> emptyList()
            }
            return ContentPrefs(languages, own.map { TvCountry(it) } + extra, home)
        }
    }
}

/**
 * What a provider's group of films or series means for us. [lang] is the step in the viewer's languages;
 * null drops the group. [labelled] tells whether the language came from the group itself; when it did
 * not, the title's own label ("NL: Dune") decides per title.
 */
data class CategoryInfo(
    val lang: Int?,
    val genres: Long,
    val services: Long,
    val flags: Int,
    val label: String,
    val labelled: Boolean = true,
    val language: Language? = null,
    /** What the provider did to these copies, in [language]. */
    val mark: Mark? = null,
    /** Its name carries no label of its own, so what its titles say about themselves counts, also when [lang] is null. */
    val open: Boolean = false,
    /** A list in order, where titles have their place in front ("12. The Matrix"). */
    val ranked: Boolean = false,
    /** The language of its copies as the provider sorts them, whoever is watching: what Settings counts. */
    val spoken: Language? = null,
    /** A group of copies with several languages in them ("MULTI┃ NETFLIX"). */
    val multi: Boolean = false,
    /** Never shown and never found. */
    val adult: Boolean = false,
)

/** What a provider's group of channels means for us; [country] is null when only its channels can tell. */
data class ChannelGroup(
    val country: Country?, val label: String, val adult: Boolean,
    /** Radio stations of no country in particular: a TV has nothing to show for them, so they are left out. */
    val radio: Boolean = false,
)

/**
 * How a provider writes its catalog, measured once per sync before anything is classified. Providers
 * that put a language on most categories get strict filtering (unlabelled = odd extras); providers
 * that hardly label anything get everything kept, because there an unlabelled category is the norm.
 */
data class ProviderProfile(
    val labelsLanguages: Boolean,
    /** Whether its channels are sorted by country: one that says nothing is then really from nowhere. */
    val labelsCountries: Boolean = labelsLanguages,
    /** The language of its own catalog, in which "(Sub)" and "(Dub)" are meant; null when it can't be told. */
    val base: Language? = null,
) {
    companion object {
        val LABELLED = ProviderProfile(true)

        /** At least 30% of the groups say it. */
        private fun mostly(names: Collection<String>, says: (String) -> Boolean) = names.isEmpty() || names.count(says) * 10 >= names.size * 3

        fun of(titles: Collection<String>, live: Collection<String> = emptyList()): ProviderProfile {
            val named = titles.mapNotNull { Categories.languageOf(it) }.filter { it.selectable }.groupingBy { it.spoken }.eachCount()
            return ProviderProfile(
                labelsLanguages = mostly(titles + live) { Categories.languageOf(it) != null },
                labelsCountries = mostly(live.ifEmpty { titles }) { Country.ofCategory(it) != null },
                base = named.maxByOrNull { it.value }?.takeIf { it.value >= 2 }?.key,
            )
        }
    }
}

object Categories {
    /** Never shown, whatever the language. */
    private val adult = Regex("""\b(adults?|xxx|18\+|porn\w*)\b""", RegexOption.IGNORE_CASE)
    private val radio = Regex("""\bradio\b""", RegexOption.IGNORE_CASE)
    private val titleCase = Regex("""\b([A-Z])([A-Z]+)\b""")
    private val ranked = Regex("""\b(imdb|top ?\d{2,3}|must watch|franchise)\b""", RegexOption.IGNORE_CASE)

    /** The language a group's name gives, by its label or in words. */
    fun languageOf(name: String): Language? = Tags.language(Tags.of(name)) ?: Language.ofWords(Tags.strip(name))

    fun classify(name: String, prefs: ContentPrefs, profile: ProviderProfile = ProviderProfile.LABELLED): CategoryInfo {
        val body = Tags.strip(name)
        val tagged = Tags.language(Tags.of(name))
        val named = Language.ofWords(body)
        // Another language named inside a labelled group wins: "┃NL┃ TURKS NU TE ZIEN", "┃NL┃ BOLLYWOOD". Not
        // English, and not the viewer's own: "┃EN┃ NEDERLANDS ONDERTITELD" is English.
        val own = if (tagged == null || (named != null && named.spoken != tagged.spoken && named != Language.ENGLISH && named.spoken != prefs.home.spoken)) named ?: tagged else tagged
        val adult = adult.containsMatchIn(body)
        val open = !adult && tagged == null
        // "2026 Movies (Sub)" on a Persian list: whatever they were made in, they are watched in Persian.
        val mark = Mark.of(name).takeIf { open }
        val use = use(own, mark, prefs, profile).takeIf { !adult }
        return CategoryInfo(
            lang = use?.lang,
            genres = Genre.mask(body),
            services = Service.mask(body),
            flags = Flags.of(body),
            label = pretty(Mark.strip(body)),
            labelled = use?.language != null || (use == null && own != null),
            language = use?.language ?: own,
            mark = use?.mark,
            open = open,
            ranked = ranked.containsMatchIn(body),
            spoken = (if (open && Mark.of(name) != null && profile.base != null) profile.base else tagged ?: named).takeIf { !adult },
            multi = Tags.of(name) == Tags.MULTI,
            adult = adult,
        )
    }

    /** What a copy is to the viewer: the step in their languages, the language it is watched in (null: not said), and how. */
    data class Use(val lang: Int, val language: Language?, val mark: Mark?)

    /**
     * A copy [made] in a language (null: not said), as it is or with the provider's own subtitles or sound
     * ([mark]). Null when it is of no use to the viewer.
     */
    fun use(made: Language?, mark: Mark?, prefs: ContentPrefs, profile: ProviderProfile): Use? {
        val base = profile.base
        if (mark != null && base != null) prefs.rank(base)?.let { return Use(it, base, mark) }
        return when {
            // Dubbed into a language the viewer does not follow: that is all there is to hear. Its subtitles are in
            // the picture for good: only when the film itself is in a language they do follow.
            mark != null && base != null && (mark == Mark.DUB || made == null) -> null
            made == null -> Use(0, null, null)
            else -> prefs.rank(made)?.let { Use(it, made, null) }
        }
    }

    /** A group of TV channels. */
    fun live(name: String): ChannelGroup {
        val body = Tags.strip(name)
        val country = Country.ofCategory(name)
        return ChannelGroup(country, pretty(body), adult.containsMatchIn(body), radio = country == null && radio.containsMatchIn(body))
    }

    /** Where one channel comes from: its group says it, else its own label, else its brand. */
    fun countryOf(group: ChannelGroup?, raw: String, prefs: ContentPrefs, profile: ProviderProfile): Country =
        group?.country
            ?: ChannelLabel.of(raw).country
            ?: Country.ofTag(Tags.of(raw))
            // A provider that does not sort by country: what it leaves open is simply its main content.
            ?: prefs.country.takeIf { !profile.labelsCountries }
            ?: Country.ofBrand("${group?.label.orEmpty()} $raw")
            ?: Country.INTERNATIONAL

    /** Editorial flags of a category name, whatever its language. */
    fun flagsOf(name: String): Int = Flags.of(Tags.strip(name))

    /** "NEDERLAND HD | TERUGKIJKEN ⏺" -> "Nederland HD". */
    private fun pretty(body: String): String {
        val first = body.split('|', '┃').first().replace(Regex("""[\p{So}\p{Sk}]"""), "").trim()
        return titleCase.replace(first) { m ->
            val w = m.value
            if (w.length <= 3 || w.any(Char::isDigit)) w else m.groupValues[1] + m.groupValues[2].lowercase()
        }.ifBlank { body }
    }
}
