package nl.boschtv.tv.data.sport

import java.time.Instant
import java.time.ZoneOffset

/**
 * One programme of the TV guide. [channelKey] identifies a merged channel (its HD / 4K copies are one);
 * [country] is the code of the channel's group ("NL", "BE", "UK"), null when the group doesn't say.
 */
data class GuideItem(
    val channelKey: String,
    val channelName: String,
    val country: String?,
    val start: Long,
    val stop: Long,
    val title: String,
    val subtitle: String?,
    val description: String?,
    val category: String?,
    /** Not from the guide but from the name of a pay-per-view channel ([EventChannels]). */
    val eventChannel: Boolean = false,
    /** The programme's picture in the guide. */
    val image: String? = null,
)

/** A channel that shows the event: one of the "versions" of its tile. [language] is a code like "nl", "nl-BE", "en". */
data class EventVersion(
    val channelKey: String,
    val channelName: String,
    val country: String?,
    val language: String?,
    val start: Long,
    val stop: Long,
    /** Only the league is named: the match may be on this channel, or on another of the round's. */
    val guess: Boolean = false,
    /** A show that switches between all the matches of the round. */
    val switching: Boolean = false,
    /** The picture the guide has of it on this channel. */
    val image: String? = null,
)

/**
 * Finds the channels that show a match or an F1 session, from the guide's titles. Guides write a match
 * in many ways: "UEFA Champions League" with "Arsenal - Real Madrid" below it, "Fudbal - Liga šampiona:
 * Borussia Dortmund - Inter", "PSV x Atlético de Madrid - Ao Vivo". Both clubs have to be named and the
 * programme has to be on at kick-off; highlights, studio shows and radio commentary never count.
 */
object MatchFinder {
    private const val MIN = 60_000L

    /** Shows about matches rather than the match: looked for inside words ("ZDFsportstudio", "Radiocronaca"). */
    private val notTheMatchStems = listOf(
        "highlight", "hoogtepunt", "samenvatting", "studio", "radio", "magazin", "zusammenfassung", "resumen", "sintesi",
        "terugblik", "voorbeschouwing", "nabeschouwing", "praat", "analys", "analis", "talkshow", "wiederholung", "herhaling",
        "resumo", "jaaroverzicht",
    )

    /** The same, as whole words or phrases. */
    private val notTheMatchWords = listOf(
        "matchday", "goals show", "goal show", "preview", "review", "recap", "replay", "reprise", "konferenz", "multi",
        "melhores momentos", "compacto", "best of", "classic", "classics", "legends", "documentary", "doc", "docu",
        "academy", "f2", "f3", "formula 2", "formula 3", "formule 2", "formule 3", "formula e", "formel e", "formule e", "formel 2", "formel 3",
        "faster food", "slipstream", "confidential", "esports", "virtual", "kids", "hlts", "resume", "extraits", "ozet", "ozeti", "ozetler", "tekrar",
        "redzone", "red zone",
    )

    /** What guides write with a match shown again. */
    private val againWords = listOf("rerun", "repeat", "rediffusion", "redifusion", "repeticion", "wdh", "as live", "delayed", "relive", "throwback")

    /** Shows about football, by their title: what their description names is talked about, not shown. */
    private val talkTitles = listOf(
        "show", "news", "nieuws", "journaal", "tonight", "today", "this week", "weekly", "debate", "podcast", "countdown", "build up",
        "press conference", "persconferentie", "pressekonferenz", "conference de presse", "rueda de prensa", "special", "story",
        "match of the day", "soccer saturday", "super sunday matchday",
    )

    /** A description with one of these is of a summary, a talk show or another team of the same clubs. */
    private val notLiveWords = listOf(
        "highlights", "hoogtepunten", "samenvatting", "samenvattingen", "zusammenfassung", "resumen", "resume", "temps forts", "sintesi",
        "ozet", "ozeti", "look ahead", "looks ahead", "looking ahead", "look back", "looks back", "looking back", "preview", "previews",
        "vooruitblik", "blikt vooruit", "terugblik", "blikt terug", "voorbeschouwing", "nabeschouwing", "reaction to", "reacts to",
        "discuss", "discusses", "women", "womens", "vrouwen", "frauen", "feminin", "feminine", "femenino", "femminile", "kadin",
        "kadinlar", "u17", "u18", "u19", "u21", "u23",
    )

    /** How many channels that may show a match are offered next to the ones that do. */
    private const val MAYBE = 8

    private val sides = Regex("""\s(-|–|vs\.?|v)\s""")
    private val races = Regex("""(?i)\b(race|grand prix|gp)\b""")
    private val years = Regex("""\b((?:19|20)\d\d)\b""")

    private val notTheMatchCategories = listOf("talk", "documenta", "doku", "nieuws", "news", "radio", "portrat")

    private val f1Names = listOf(
        "f1", "formule 1", "formula 1", "formel 1", "formula one", "formula uno", "formula um", "formule un",
    )

    /** What other sports have as well: on its own it says Formula 1 only with the place of this one. */
    private val grandPrixWords = listOf(
        "grand prix", "gp", "gran premio", "grande premio", "grote prijs", "grosser preis", "grosse preis", "grossen preis", "buyuk odulu",
    )

    /** Races and Grands Prix that are not Formula 1: motorbikes, sailing, horses. */
    private val otherRaces = listOf(
        "motogp", "moto gp", "moto2", "moto 2", "moto3", "moto 3", "motoe", "worldsbk", "superbike", "superbikes", "supersport", "supercup",
        "porsche", "indycar", "nascar", "motocross", "sidecarcross", "mxgp", "enduro", "trial", "supermoto", "speedway", "truck", "trucks",
        "karting", "f4", "formula 4", "formel 4", "formule 4", "historique", "historic", "sailgp", "sail", "sailing", "zeilen", "segeln", "voile",
        "vela", "h2o", "f1h2o", "powerboat", "aquabike", "fei", "jumping",
    )

    /** Shows about Formula 1 rather than a session. */
    private val aboutF1 = listOf(
        "show", "on board", "mag", "lundi grand prix", "l annee", "story", "front row", "onboards", "podcast", "special", "motonautisme", "best race", "melhores", "vamos falar", "codigo f1", "em 30", "paddock",
        "build up", "pre race", "post race", "warm up", "press conference", "persconferentie", "pressekonferenz", "conferenza stampa",
        "conference de presse", "rueda de prensa", "conferencia de prensa",
    )

    private val raceWords = listOf(
        "race", "rennen", "gara", "carrera", "course", "corrida", "yaris", "yarisi",
    )
    private val qualiWords = listOf(
        "qualifying", "kwalificatie", "qualifikation", "qualifiche", "qualifica", "qualificacao", "qualificacoes", "clasificacion", "qualifications",
        "qualificatifs", "quali", "shootout", "siralama",
    )
    private val practiceWords = listOf(
        "practice", "training", "trainingen", "libres", "libere", "entrenamientos", "treino", "treinos", "antrenman", "fp1", "fp2", "fp3",
    )
    private val practiceNumber = Regex("""\b(?:fp|practice|training|libres|libere|livres?|antrenman)\s?([1-3])\b""")

    private val year = Regex("""\b(?:19|20)\d\d\b""")

    /** "1. Training", once the 1 of "Formel 1" is gone. */
    private val numberFirst = Regex("""\b([1-3]) (?:freies )?(?:training|antrenman|vrije training)\b""")

    /** A title that says who plays: "Edmonton at Columbus", "Ravens - Browns". */
    private val saysWho = Regex("""\s(?:-|–|—|@|at|v|vs\.?|x|/)\s""", RegexOption.IGNORE_CASE)

    /** The channels showing each event, by event id, in the order to offer them. Events nobody shows are left out. */
    fun find(events: List<SportEvent>, guide: List<GuideItem>, language: String = "nl", then: List<String> = listOf("en")): Map<String, List<EventVersion>> =
        named(events, during(events, guide), language, then)

    /**
     * [find], and [round] for the matches it did not find. A match that was found has after its channels the ones
     * that only name its league, as a guess: one of them may show it too, in another language.
     */
    fun all(events: List<SportEvent>, guide: List<GuideItem>, language: String, then: List<String>): Map<String, List<EventVersion>> {
        val near = during(events, guide)
        val named = named(events, near, language, then)
        val both = events.filter { it.id in named && it.sport == Sport.SOCCER }.associate { e ->
            e.id to named.getValue(e.id) + guesses(e, events, near, named, language, then).filter { !it.switching }.take(MAYBE)
        }
        return named + both + guessed(events, near, named, language, then)
    }

    /** The programmes on at the time of one of [events]: only those are read, the rest of a day's guide is not. */
    private fun during(events: List<SportEvent>, guide: List<GuideItem>): List<Programme> =
        guide.filter { item -> events.any { inTime(it, item) } }.map(::Programme)

    private fun named(events: List<SportEvent>, near: List<Programme>, language: String, then: List<String>): Map<String, List<EventVersion>> {
        val tennis = events.mapNotNull { it.tournament?.takeIf { t -> t.kind == SportKind.TENNIS } }
        return events.associate { e ->
            // A guide that says no more than "Tennis" means the only tournament there is.
            val alone = tennis.size == 1 || e.tournament?.kind != SportKind.TENNIS
            e.id to near.filter { matches(e, it, alone) || told(e, it) && events.none { o -> o.id != e.id && told(o, it) } }
                .groupBy { it.item.channelKey }.values.map { on ->
                    val it = on.first()
                    // An evening of darts may be two programmes on one channel: it is on there from the first to the last.
                    val (start, stop) = when {
                        it.item.eventChannel -> e.start to e.end
                        e.sport == Sport.TOURNAMENT -> on.minOf { p -> p.item.start } to on.maxOf { p -> p.item.stop }
                        else -> it.item.start to it.item.stop
                    }
                    EventVersion(it.item.channelKey, it.item.channelName, it.item.country, languageOf(it.item.country, it.item.channelName), start, stop, image = on.firstNotNullOfOrNull { p -> p.item.image })
                }
                .sortedBy { order(it.language, language, then) }
                .let { if (e.tournament?.kind == SportKind.DARTS) oneStage(it) else it }
        }.filterValues { it.isNotEmpty() }
    }

    /** Darts has one stage, so a row of event channels adds nothing to an ordinary channel: without one, the first of them. */
    private fun oneStage(list: List<EventVersion>): List<EventVersion> =
        list.filterNot { EventChannels.isNumbered(it.channelName) }.ifEmpty { list.take(1) }

    fun matches(event: SportEvent, item: GuideItem): Boolean = Programme(item).let { matches(event, it) || told(event, it) }

    /**
     * Matches the guide names only by their league: on a Friday night ten Keuken Kampioen Divisie matches are
     * played, and the guide has "Keuken Kampioen Divisie" on ESPN 2, 3 and 4 without the clubs. For each match
     * no programme names, the league's programmes on at kick-off that no named match took: the channels it may
     * be on. Not sure, so they are marked [EventVersion.guess] and offered together.
     */
    fun round(events: List<SportEvent>, guide: List<GuideItem>, found: Map<String, List<EventVersion>>, language: String = "nl", then: List<String> = listOf("en")): Map<String, List<EventVersion>> =
        guessed(events, during(events, guide), found, language, then)

    private fun guessed(events: List<SportEvent>, programmes: List<Programme>, found: Map<String, List<EventVersion>>, language: String, then: List<String>): Map<String, List<EventVersion>> {
        val open = events.filter { it.sport == Sport.SOCCER && it.id !in found && it.home != null && it.away != null }
        return open.associate { it.id to guesses(it, events, programmes, found, language, then) }.filterValues { it.isNotEmpty() }
    }

    /** The channels [e] may be on (see [round]); empty when there is no more than a show that switches. */
    private fun guesses(e: SportEvent, events: List<SportEvent>, programmes: List<Programme>, found: Map<String, List<EventVersion>>, language: String, then: List<String>): List<EventVersion> {
        val league = Names.fold(e.leagueName).split(' ').filter { it.isNotEmpty() }
        val taken = events.filter { it.league == e.league && it.id in found && kotlin.math.abs(it.start - e.start) < 3 * 60 * MIN }
            .flatMap { found[it.id].orEmpty() }.mapTo(HashSet()) { it.channelKey }
        return programmes.filter { p ->
            league.isNotEmpty() && onTime(e, p.item) && (p.item.stop - p.item.start) / MIN >= 40 && p.aboutTheMatch &&
                p.words.containsAll(league) && p.item.channelKey !in taken
        }.map { EventVersion(it.item.channelKey, it.item.channelName, it.item.country, languageOf(it.item.country, it.item.channelName), it.item.start, it.item.stop, guess = true) }
            .distinctBy { it.channelKey }
            .sortedBy { order(it.language, language, then) }
            // Last: a show that switches between all the round's matches ("ESPN Schakelen"): its goals, not all of it.
            .plus(programmes.filter { p -> onTime(e, p.item) && switchWords.any(p::has) && p.item.channelKey !in taken }
                .map { EventVersion(it.item.channelKey, it.item.channelName, it.item.country, languageOf(it.item.country, it.item.channelName), it.item.start, it.item.stop, guess = true, switching = true) })
            .distinctBy { it.channelKey }
            .takeIf { l -> l.any { !it.switching } }.orEmpty()
    }

    private val switchWords = listOf("schakelen", "konferenz", "goal rush", "multiplex")

    /** On at the start: begins at most twenty minutes after it, and is not over by then. */
    private fun onTime(e: SportEvent, item: GuideItem) =
        item.start <= e.start + 20 * MIN && item.stop > e.start

    /** The same for a tournament's session, which is hours long, so a channel may join halfway: on for a good part of it. */
    private fun inTime(e: SportEvent, item: GuideItem) =
        if (e.tournament == null) onTime(e, item)
        else minOf(item.stop, e.end) - maxOf(item.start, e.start) >= 30 * MIN && item.start >= e.start - 90 * MIN

    /** Whether a title names the two sides of a match ("Ajax - PSV"). */
    fun twoSides(title: String): Boolean = sides.containsMatchIn(title)

    /**
     * Whether a sport programme can be the match or race itself, live: it names two sides or a race, lasts long
     * enough, and is no summary, talk show, match shown again or match of years ago. What alerts can be had for.
     */
    fun mayBeLive(title: String, subtitle: String?, categories: String?, start: Long, stop: Long): Boolean {
        val match = twoSides(title)
        if (!match && !races.containsMatchIn(title) || (stop - start) / MIN < if (match) 40 else 30) return false
        val p = Programme(GuideItem("", "", null, start, stop, title, subtitle, null, categories?.replace('|', ' ')))
        val year = java.time.Instant.ofEpochMilli(start).atZone(java.time.ZoneId.systemDefault()).year
        val named = years.findAll(title).maxOfOrNull { it.value.toInt() }
        return p.aboutTheMatch && againWords.none(p::has) && (named == null || named >= year - 1)
    }

    /**
     * Played matches that the guide shows again later: each programme with the match it is, when it began at
     * least an hour after kick-off (a match that starts late on air is still live). Guides that keep the clubs
     * out of the title and subtitle name them in the description ("Verslag van de wedstrijd AZ - SK Sturm Graz").
     */
    fun repeats(played: List<SportEvent>, guide: List<GuideItem>): List<Pair<GuideItem, SportEvent>> {
        val matches = played.filter { it.sport == Sport.SOCCER && it.home != null && it.away != null }
        if (matches.isEmpty()) return emptyList()
        // Every word of every club: a programme without one of them is skipped before the full check.
        val clubWords = matches.flatMap { e -> listOf(e.home!!, e.away!!) }
            .flatMap { t -> (t.aliases + t.name + t.shortName).flatMap { Names.fold(it).split(' ') } }
            .filter { it.length >= 2 && it !in Names.clubWords }.toHashSet()
        return guide.mapNotNull { item ->
            if ((item.stop - item.start) / MIN < 40) return@mapNotNull null
            val p = Programme(if (item.subtitle.isNullOrBlank()) item.copy(subtitle = item.description?.take(160)) else item)
            if (p.words.none { it in clubWords } || !p.aboutTheMatch) return@mapNotNull null
            matches.firstOrNull { e -> item.start >= e.start + 60 * MIN && named(e.home!!, p) && named(e.away!!, p) }?.let { item to it }
        }
    }

    /** The language a channel speaks, from its country: "NL" -> "nl", "BE" -> "nl-BE" (or "fr" for a French one), "UK" -> "en". */
    fun languageOf(country: String?, channelName: String = ""): String? {
        val c = country?.trim()?.uppercase()?.takeIf { it.isNotEmpty() } ?: return null
        val name = Names.fold(channelName)
        fun tagged(code: String) = Regex("""(^|\s)$code($|\s)""").containsMatchIn(name)
        return when (c) {
            "NL" -> "nl"
            "BE" -> if (tagged("fr") || listOf("rtbf", "la une", "tipik", "la trois", "rtl tvi", "club rtl", "plug rtl", "ln24").any { it in name }) "fr" else "nl-BE"
            "UK", "GB", "IE", "US", "CA", "AU", "NZ", "EN" -> "en"
            "DE", "AT" -> "de"
            "CH" -> when {
                tagged("fr") || "rts" in name.split(' ') -> "fr"
                tagged("it") || "rsi" in name.split(' ') -> "it"
                else -> "de"
            }
            "FR" -> "fr"
            "ES", "MX", "AR" -> "es"
            "IT" -> "it"
            "PT", "BR" -> "pt"
            else -> nl.boschtv.tv.core.Country.ofCode(c)?.language?.iso ?: c.lowercase()
        }
    }

    /** The viewer's own language first, then a regional form of it (Flemish for Dutch), then their next ones ([then]), English and the rest. */
    private fun order(lang: String?, viewer: String, then: List<String>): Int {
        val next = (then + "en").distinct()
        val l = lang?.lowercase() ?: return next.size + 3
        val v = viewer.lowercase()
        return when {
            l == v -> 0
            l.substringBefore('-') == v.substringBefore('-') -> 1
            else -> 2 + next.indexOf(l.substringBefore('-')).let { if (it < 0) next.size else it }
        }
    }

    /** A guide item with its title and subtitle folded once ("Bodø/Glimt" -> "bodo glimt"). */
    private class Programme(val item: GuideItem) {
        val text = " " + Names.fold(listOfNotNull(item.title, item.subtitle).joinToString(" ")) + " "
        val words = text.split(' ').filter { it.isNotEmpty() }.toSet()
        fun has(phrase: String) = " $phrase " in text

        /** Which sport it says it is, if it does. */
        val kind: SportKind? by lazy { SportTile.kindOf(listOfNotNull(item.category), item.title, item.subtitle) }

        val aboutTheMatch: Boolean by lazy {
            val category = Names.fold(item.category.orEmpty())
            notTheMatchStems.none { it in text } && notTheMatchWords.none(::has) && notTheMatchCategories.none { it in category }
        }

        private val description: String by lazy { " " + Names.fold(item.description.orEmpty().take(200)) + " " }
        val told: Set<String> by lazy { description.split(' ').filter { it.isNotEmpty() }.toSet() }

        /**
         * Whether its description may say which football match this is: long enough, no show about matches or another
         * sport by its title, and a title that does not say itself who plays.
         */
        val leavesItToTheDescription: Boolean by lazy {
            !item.description.isNullOrBlank() && (item.stop - item.start) / MIN >= 40 && aboutTheMatch && kind.let { it == null || it == SportKind.FOOTBALL } &&
                !saysWho.containsMatchIn(listOfNotNull(item.title, item.subtitle).joinToString(" ")) &&
                (talkTitles + againWords + switchWords).none(::has) && (notLiveWords + againWords).none { " $it " in description }
        }
    }

    /** Other darts than the World Championship: the only one there is a schedule of ([DartsParser]). */
    private val otherDarts = listOf("premier league", "matchplay", "grand slam", "players championship", "uk open", "european championship", "world cup",
        "masters", "wdf", "lakeside", "world series", "grand prix", "seniors", "youth", "modus", "helden")

    /** Whether the programme shows (a part of) this session: the same sport, and not naming another tournament. */
    private fun isTournament(t: Tournament, p: Programme, alone: Boolean): Boolean = when (t.kind) {
        SportKind.DARTS -> p.kind == SportKind.DARTS && otherDarts.none(p::has)
        SportKind.TENNIS -> p.kind == SportKind.TENNIS && (alone || t.words.any(p::has)) || t.words.first().let { ' ' in it && p.has(it) }
        SportKind.FIGHTING -> FightNight.shows(t, p.item.title + " " + p.item.subtitle.orEmpty())
        else -> false
    }

    private fun matches(e: SportEvent, p: Programme, alone: Boolean = true): Boolean {
        val item = p.item
        val minutes = (item.stop - item.start) / MIN
        if (!inTime(e, item)) return false
        e.tournament?.let { return minutes >= 40 && p.aboutTheMatch && isTournament(it, p, alone) }
        return when (e.sport) {
            Sport.F1 -> minutes >= 30 && p.aboutTheMatch && isSession(e.f1 ?: return false, e.start, p)
            else -> {
                val home = e.home ?: return false
                val away = e.away ?: return false
                // A match takes two hours on air; anything much shorter is a news item or a summary.
                // Leagues share names ("Rangers", "Panthers"), so for the other sports the whole name has to be there,
                // and a programme that says it is another sport is not it.
                val strict = e.sport == Sport.OTHER
                minutes >= 40 && p.aboutTheMatch && (!strict || SportTile.fits(p.kind, e)) &&
                    (named(home, p, strict) && named(away, p, strict) || strict && p.kind != null && saidShort(home, away, p))
            }
        }
    }

    /**
     * Whether the programme names [team]: one of its names with all its words (club words like FC left out,
     * so "Arsenal FC" is Arsenal), or a word only that club has ("Dortmund" for Borussia Dortmund).
     */
    private fun named(team: Team, p: Programme, strict: Boolean = false): Boolean = named(team, p.words, strict)

    private fun named(team: Team, words: Set<String>, strict: Boolean): Boolean {
        if (team.names.any { words.containsAll(it) }) return true
        return !strict && team.onlyIts.any { it in words }
    }

    /**
     * A football match only the description names: Sky Sports has "Friday Night Football" with "Leeds United play host to
     * Everton at Elland Road" below it. Both clubs have to be there, and the programme has to be on for a good part of it.
     */
    private fun told(e: SportEvent, p: Programme): Boolean {
        if (e.sport != Sport.SOCCER || !onTime(e, p.item) || p.item.start < e.start - 180 * MIN || p.item.stop < e.start + 60 * MIN) return false
        return p.leavesItToTheDescription && named(e.home ?: return false, p.told, false) && named(e.away ?: return false, p.told, false)
    }

    /**
     * The shorter ways guides write a match of those sports, for a programme that says it is that sport: by a word of
     * each club or where it is from ("Castres / Bordeaux-Bègles", "Edmonton at Columbus"), or "NFL" with the clubs in
     * the description only.
     */
    private fun saidShort(home: Team, away: Team, p: Programme): Boolean {
        if (switchWords.any(p::has)) return false
        val h = ownWords(home)
        val a = ownWords(away)
        if ((h - a).any { it in p.words } && (a - h).any { it in p.words }) return true
        val title = listOfNotNull(p.item.title, p.item.subtitle).joinToString(" ")
        if (saysWho.containsMatchIn(title)) return false
        val said = Names.fold(p.item.description.orEmpty().take(200)).split(' ').toSet()
        return called(home, said) && called(away, said)
    }

    private fun ownWords(team: Team): Set<String> = (team.aliases + listOfNotNull(team.place))
        .flatMap { Names.fold(it).split(' ') }
        .filterTo(HashSet()) { it.length >= 4 && it !in Names.clubWords && it !in Names.commonWords }

    private fun called(team: Team, words: Set<String>): Boolean = (team.aliases + listOfNotNull(team.place))
        .map { a -> Names.fold(a).split(' ').filter { it.isNotEmpty() && it !in Names.clubWords } }
        .any { it.isNotEmpty() && words.containsAll(it) }

    /**
     * An F1 programme ("Formule 1", "F1", "Grand Prix") for this session. When the title names a session
     * ("GP van Abu Dhabi: Race", "Vrije training 2") it has to be this one.
     */
    private fun isSession(s: F1Session, start: Long, p: Programme): Boolean {
        val f1 = f1Names.any(p::has)
        if (!f1 && (grandPrixWords.none(p::has) || p.kind.let { it != null && it != SportKind.MOTORSPORT })) return false
        if (otherRaces.any(p::has) || aboutF1.any(p::has)) return false
        // The replays of a season run all weekend: one that names another Grand Prix is not this one.
        val here = GrandPrix.isIn(s.grandPrix, p.text)
        if (here == false || !f1 && here != true) return false
        // Nor is one of another year, and a race takes more than an hour: shorter is its summary.
        val years = year.findAll(p.text).map { it.value.toInt() }.toList()
        if (years.isNotEmpty() && Instant.ofEpochMilli(start).atZone(ZoneOffset.UTC).year !in years) return false
        val minutes = (p.item.stop - p.item.start) / MIN
        val sprint = p.has("sprint")
        val quali = qualiWords.any(p::has)
        val named = buildSet {
            when {
                sprint && quali -> add(SessionKind.SPRINT_QUALIFYING)
                sprint -> add(SessionKind.SPRINT)
                quali -> add(SessionKind.QUALIFYING)
            }
            if (practiceWords.any(p::has)) add(SessionKind.PRACTICE)
            if (!sprint && raceWords.any(p::has)) add(SessionKind.RACE)
        }
        if (if (named.isEmpty()) minutes < 45 else s.kind !in named) return false
        if (s.kind == SessionKind.RACE && minutes < 65) return false
        val number = (practiceNumber.find(p.text) ?: numberFirst.find(f1Names.fold(p.text) { t, n -> t.replace(" $n ", " ") }))?.groupValues?.get(1)?.toInt()
        return s.kind != SessionKind.PRACTICE || number == null || s.number == 0 || number == s.number
    }
}
