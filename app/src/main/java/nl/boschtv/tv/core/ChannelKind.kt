package nl.boschtv.tv.core

import java.text.Normalizer

/**
 * What a channel is, for the app's own channel categories: the provider's lists ("Nederland", "Nederland
 * Ultra", "Basis TV+") are packages and qualities, not something to browse by. [GENERAL] is a channel of
 * everything (NPO 1, RTL 4); the rest say what it mostly shows.
 */
enum class ChannelKind { GENERAL, SPORT, FILMS, SERIES, KIDS, DOCS, NEWS, MUSIC, EVENTS }

object ChannelKinds {
    private val marks = Regex("""\p{Mn}+""")
    private fun fold(s: String) = " " + marks.replace(Normalizer.normalize(s.lowercase(), Normalizer.Form.NFD), "")
        .replace(Regex("""[^a-z0-9+]+"""), " ") + " "

    // Checked in this order: a "Disney Movies" channel is for kids, "Sky Sports News" is sport.
    private val byName = listOf(
        ChannelKind.EVENTS to Regex(""" (ppv|pay per view|events?|event \d+|live event) """),
        ChannelKind.KIDS to Regex(""" (kids?|nick\w*|disney\w*|cartoon\w*|boomerang|baby ?tv|baby|duck ?tv|jim ?jam|junior|pebble|zappelin|kindernet|cbeebies|cbbc|kika|ketnet|jeugd|toon\w*|pbs kids|minimax|super ?rtl) """),
        ChannelKind.SPORT to Regex(""" (\w*sports?|espn\w*|eurosport\w*|dazn\w*|f1|golf\w*|motorsport\w*|motors?|ufc|nba|nfl|nhl|tennis|bein|ziggo ?sport\w*|arena ?sport\w*|sportdigital|fight\w*|racing|darts|voetbal|football|calcio|futbol|extreme) """),
        ChannelKind.NEWS to Regex(""" (news|nieuws|nos|cnn|al ?jazeera|euronews|bloomberg|cnbc|bnr|journaal|nachrichten|n ?tv|welt|france ?24|rtl ?z|sky ?tg24|haber\w*|noticias|infos?|lci|bfm\w*) """),
        ChannelKind.DOCS to Regex(""" (discovery\w*|nat ?geo\w*|national geographic\w*|history\w*|animal ?planet|investigation|id|docu\w*|love nature|nature|science|curiosity\w*|bbc earth|travel\w*|crime|planet|wild\w*|natuur) """),
        ChannelKind.MUSIC to Regex(""" (mtv ?(hits|live|music|classic|rocks|dance|base|club|[0-9]0s)|music|muziek|musik|xite|vh1|stingray|slam|538|tmf|qmusic|radio\w*|fm|100 ?nl|top ?40|hits?) """),
        ChannelKind.FILMS to Regex(""" (films?|movies?|cinema\w*|cine\w*|hbo\w*|tcm|amc|film ?1|paramount|mgm|kino\w*|filmbox|sundance|true movies) """),
        ChannelKind.SERIES to Regex(""" (series?|comedy ?central|comedy|fox|tlc|e ?entertainment|entertainment|amusement|serien|dizi) """),
    )

    /** From the channel's own name ("Ziggo Sport 2", "Nick Jr", "Discovery"). Null: the name does not say. */
    fun fromName(name: String): ChannelKind? {
        val f = fold(name)
        return byName.firstOrNull { it.second.containsMatchIn(f) }?.first
    }

    /** From the name of a provider list it is in ("Jeugd", "Movies", "Natuur", "Sport TV+"). Null: a package or country. */
    fun fromGroup(group: String): ChannelKind? = fromName(group)

    /**
     * From what the guide says it shows over the next day: [programmes] are the GuideGenre bits of each
     * programme. A clear majority decides; a mix (news, then a film, then a quiz) is [ChannelKind.GENERAL].
     * Null: too little in the guide to tell.
     */
    fun fromGuide(programmes: List<Long>): ChannelKind? {
        val known = programmes.filter { it != 0L }
        if (known.size < 4) return null
        fun share(mask: Long) = known.count { it and mask != 0L }.toFloat() / known.size
        return when {
            share(GuideGenre.SPORT) >= 0.6f -> ChannelKind.SPORT
            share(GuideGenre.KIDS or GuideGenre.ANIMATION) >= 0.6f -> ChannelKind.KIDS
            share(GuideGenre.NEWS or GuideGenre.TALK) >= 0.6f -> ChannelKind.NEWS
            share(GuideGenre.FILM) >= 0.5f -> ChannelKind.FILMS
            share(GuideGenre.DOCUMENTARY or GuideGenre.NATURE or GuideGenre.HISTORY) >= 0.6f -> ChannelKind.DOCS
            share(GuideGenre.MUSIC) >= 0.6f -> ChannelKind.MUSIC
            share(GuideGenre.SERIES or GuideGenre.SOAP or GuideGenre.COMEDY or GuideGenre.REALITY) >= 0.7f -> ChannelKind.SERIES
            else -> ChannelKind.GENERAL
        }
    }

    /**
     * The one kind of a channel: its name first (it rarely lies), then the guide, then the provider's lists
     * it is in; a channel that says nothing is [ChannelKind.GENERAL]. An event channel stays one even when
     * its list is called "Sport".
     */
    fun of(name: String, groups: List<String>, guide: List<Long>): ChannelKind {
        // The channels every TV box lists first (NPO 1, RTL 4 ...) are the ordinary TV channels, whatever
        // their guide is full of today (NPO 1: mostly news, NPO 2: mostly documentaries).
        if (isMain(name)) return ChannelKind.GENERAL
        fromName(name)?.let { return it }
        val fromLists = groups.mapNotNull(::fromGroup)
        if (ChannelKind.EVENTS in fromLists) return ChannelKind.EVENTS
        fromGuide(guide)?.let { if (it != ChannelKind.GENERAL) return it }
        return fromLists.groupingBy { it }.eachCount().maxByOrNull { it.value }?.key ?: ChannelKind.GENERAL
    }

    /** The big Dutch channels in the order every Dutch TV numbers them. */
    private val dutch = listOf("npo1", "npo2", "npo3", "rtl4", "rtl5", "sbs6", "rtl7", "veronica", "net5", "rtl8", "sbs9")

    /** One of the main Dutch channels (NPO 1 ... SBS9). */
    fun isMain(name: String): Boolean = ChannelCopies.key(bare(name)) in dutch

    /** "NL: NPO 1 HD", "BE | Eén": the name without the provider's country mark in front. */
    private val countryMark = Regex("""^\s*[A-Za-z]{2,3}\s*[:|\-]\s*""")
    private fun bare(name: String) = countryMark.replace(name, "")

    /** 1 for NPO 1, 4 for RTL 4 ... null for any other channel. */
    fun dutchNumber(name: String): Int? = dutch.indexOf(ChannelCopies.key(bare(name))).takeIf { it >= 0 }?.plus(1)
}
