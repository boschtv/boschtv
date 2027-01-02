package nl.boschtv.tv

import nl.boschtv.tv.core.*
import org.junit.Test
import java.io.File
import java.util.Random

/**
 * Writes the shared test vectors: for each file of core/, a list of { fn, args, result } made by calling the
 * real Kotlin functions on a broad set of inputs. The TypeScript port (smarttv/src/core/vectors.test.ts)
 * must give the same result for every entry. Does nothing unless VECTORS_OUT names a folder:
 *
 *   VECTORS_OUT=$PWD/contracts/vectors ./gradlew :app:testDebugUnitTest --tests 'nl.boschtv.tv.VectorsExport'
 *
 * A change to a rule in core/ means running this again and making the TypeScript pass (contracts/README.md).
 */
class VectorsExport {
    private class Entry(val file: String, val fn: String, val args: List<Any?>, val result: Any?)

    private val entries = ArrayList<Entry>()
    private fun add(file: String, fn: String, args: List<Any?>, result: Any?) { entries += Entry(file, fn, args, result) }

    // ---------------------------------------------------------------- JSON out

    private fun json(v: Any?, indent: String = ""): String = when (v) {
        null -> "null"
        is Boolean -> v.toString()
        is Int, is Long -> v.toString()
        is Float -> json(v.toDouble())
        is Double -> if (v.isNaN()) "\"NaN\"" else if (v.isInfinite()) (if (v > 0) "\"Infinity\"" else "\"-Infinity\"") else v.toString().let { s -> if (s.endsWith(".0")) s.dropLast(2) else s }
        is String -> quote(v)
        is Enum<*> -> quote(v.name)
        is Pair<*, *> -> json(listOf(v.first, v.second), indent)
        is Set<*> -> json(v.map { it }.sortedBy { it.toString() }, indent)
        is Map<*, *> -> if (v.isEmpty()) "{}" else v.entries.sortedBy { it.key.toString() }.joinToString(",\n", "{\n", "\n$indent}") { "$indent  ${quote(it.key.toString())}: ${json(it.value, "$indent  ")}" }
        is List<*> -> if (v.isEmpty()) "[]" else if (v.all { it == null || it is Number || it is Boolean || (it is String && it.length < 60) }) v.joinToString(", ", "[", "]") { json(it) }
        else v.joinToString(",\n", "[\n", "\n$indent]") { "$indent  ${json(it, "$indent  ")}" }
        else -> json(plain(v), indent)
    }

    private fun quote(s: String): String {
        val b = StringBuilder("\"")
        for (c in s) when {
            c == '"' -> b.append("\\\"")
            c == '\\' -> b.append("\\\\")
            c == '\n' -> b.append("\\n")
            c == '\r' -> b.append("\\r")
            c == '\t' -> b.append("\\t")
            c < ' ' || c == '\u2028' || c == '\u2029' -> b.append("\\u%04x".format(c.code))
            else -> b.append(c)
        }
        return b.append('"').toString()
    }

    /** The data classes of core/, as plain maps. */
    private fun plain(v: Any): Any? = when (v) {
        is CleanTitle -> mapOf("name" to v.name, "year" to v.year, "dubbed" to v.dubbed, "quality" to v.quality, "mark" to v.mark)
        is CategoryInfo -> mapOf("lang" to v.lang, "genres" to v.genres, "services" to v.services, "flags" to v.flags, "label" to v.label, "labelled" to v.labelled, "multi" to v.multi, "adult" to v.adult,
            "language" to v.language, "mark" to v.mark, "open" to v.open, "ranked" to v.ranked, "spoken" to v.spoken)
        is ChannelGroup -> mapOf("country" to v.country, "label" to v.label, "adult" to v.adult, "radio" to v.radio)
        is ChannelLabel -> mapOf("country" to v.country, "rest" to v.rest)
        is Categories.Use -> mapOf("lang" to v.lang, "language" to v.language, "mark" to v.mark)
        is ProviderProfile -> mapOf("labelsLanguages" to v.labelsLanguages, "labelsCountries" to v.labelsCountries, "base" to v.base)
        is ContentPrefs -> mapOf("languages" to v.languages.map { it.name }, "tv" to v.tv.map { it.country.name + if (it.sportOnly) ":sport" else "" }, "legacyHome" to v.legacyHome)
        is CopyQuality -> mapOf("tier" to v.tier, "labelled" to v.labelled, "extras" to v.extras, "backup" to v.backup, "score" to v.score)
        is MergedChannel<*> -> mapOf("key" to v.key, "name" to v.name, "copies" to v.copies)
        is FileInfo -> mapOf("width" to v.width, "height" to v.height, "codec" to v.codec, "hdr" to v.hdr, "kbps" to v.kbps, "resolution" to v.resolution, "describe" to v.describe())
        is EpisodeCopy -> mapOf("listing" to v.listing, "id" to v.id, "container" to v.container, "kbps" to v.kbps)
        is TrackInfo -> mapOf("language" to v.language, "name" to v.name, "forced" to v.forced, "hearingImpaired" to v.hearingImpaired)
        is SubCue -> mapOf("startMs" to v.startMs, "endMs" to v.endMs, "text" to v.text)
        is SubCandidate -> mapOf("fileId" to v.fileId, "language" to v.language, "release" to v.release, "fps" to v.fps, "downloads" to v.downloads, "trusted" to v.trusted,
            "hearingImpaired" to v.hearingImpaired, "machine" to v.machine, "foreignOnly" to v.foreignOnly)
        is XmlTvProgramme -> mapOf("channel" to v.channel, "start" to v.start, "stop" to v.stop, "title" to v.title, "description" to v.description, "subtitle" to v.subtitle,
            "categories" to v.categories, "episode" to v.episode, "image" to v.image, "year" to v.year)
        is Language -> v.name
        else -> v.toString()
    }

    // ---------------------------------------------------------------- a small JSON reader, for the inputs of JsonObj and FileInfo

    private class Reader(val s: String) {
        var i = 0
        fun ws() { while (i < s.length && s[i].isWhitespace()) i++ }
        fun value(): Any? {
            ws()
            return when (val c = s[i]) {
                '{' -> { i++; val m = LinkedHashMap<String, Any?>(); ws(); if (s[i] == '}') { i++; return m }
                    while (true) { ws(); val k = str(); ws(); i++; m[k] = value(); ws(); if (s[i++] == '}') break }; m }
                '[' -> { i++; val l = ArrayList<Any?>(); ws(); if (s[i] == ']') { i++; return l }
                    while (true) { l += value(); ws(); if (s[i++] == ']') break }; l }
                '"' -> str()
                't' -> { i += 4; true }
                'f' -> { i += 5; false }
                'n' -> { i += 4; null }
                else -> { val st = i; while (i < s.length && (s[i].isDigit() || s[i] in "+-.eE")) i++; s.substring(st, i).toDouble() }
            }
        }
        fun str(): String { i++; val b = StringBuilder(); while (s[i] != '"') { if (s[i] == '\\') { i++; b.append(when (s[i]) { 'n' -> '\n'; 't' -> '\t'; else -> s[i] }) } else b.append(s[i]); i++ }; i++; return b.toString() }
    }

    @Suppress("UNCHECKED_CAST")
    private fun parse(text: String): Any? = Reader(text).value()

    // ---------------------------------------------------------------- the corpus

    /** Names as every test of core/ wrote them: the fingerprint list of CatalogFormatTest and every literal of CoreTest. */
    private val testNames = listOf(
        "(NL) Kids", "4K", "Action", "Action & Adventure / Animation", "Animación", "Bilim Kurgu", "CA EN┃ CBC", "CA FR┃ TVA", "Comedy", "Comédie",
        "DE KAMPIOENEN", "DE Landman", "DE Landman (2024)", "DE: Kino", "DE┃ HULU", "DE┃ Landman", "De Luizenmoeder", "Documentaries", "Drama [EN]",
        "Dutch Movies", "EN The Rings of Power", "EN: In Theaters", "EN┃ APPLE TV+", "EN┃ FOX", "Enfants", "FBI: Most Wanted", "FOR ADULTS", "FR: Films",
        "FR┃ Landman (2024)", "FR┃HORROR | HORREUR", "German Cinema", "Horror", "IT Chapter Two", "KOMÖDIE", "Kids", "Komedie, Romantiek", "Krimi",
        "Landman [NL]", "MULTI Landman", "MULTI NL Landman", "MULTI The Lord of the Rings: The Rings of Power", "MULTI┃ NETFLIX",
        "MULTI┃ The Lord of the Rings: The Rings of Power (2022)", "Movies 2024", "Movies | NL", "NL", "NL Landman", "NL | Nu in de bioscoop",
        "NL: Most Wanted", "NL: Movies 2024", "NL┃ DE HOPI SNELLE SHOW! (2026)", "NL┃ HULU", "NL┃ Landman", "NL┃ Landman [NL]", "NL┃ NPO 1", "NL┃ UFC ┃ WWE", "VO|STFR┃ Sirāt (2025)",
        "NL┃ [NL] Landman", "NL┃ [REC]", "NL┃ ┃NL┃ Cooper & Fry (2025)", "Nederlandse films", "Netflix Series", "News", "PAKISTAN┃ URDU TV SHOWS",
        "Sci-Fi & Fantasy", "Sports", "Star Wars saga", "TELUGU┃ The Lord of the Rings: The Rings of Power (2022)", "TOP 100", "TR-3D┃ Venom: Zehirli Öfke",
        "TV-Series", "Turkse series", "UFO Sightings", "US Marshals", "Warner Bros", "[DE] Landman", "[DE] SERIES", "[EN] Box Office", "[MULTI] Landman",
        "[NL] Landman", "[NL] Landman (2024)", "[NL] NL┃ Landman", "[NL] SERIES", "[NL] ┃NL┃ Landman", "|NL| Films", "Épouvante", "┃BE┃ VLAAMS",
        "┃BE┃ VLAAMSE FILMS", "┃DE┃ KINO", "┃EN┃ ACTION", "┃EN┃ All Hallows' Eve 2 (2015)", "┃EN┃ CINEMA", "┃EN┃ DRAMA", "┃EN┃ NEW RELEASED",
        "┃EN┃ THRILLER┃MYSTERY", "┃FR┃ CINÉ", "┃HINDI┃ MOVIES", "┃MULTI┃ Landman", "┃NL┃ BIOSCOOP", "┃NL┃ BOLLYWOOD", "┃NL┃ DRAMA ┃ ROMANTIEK",
        "┃NL┃ FILMS", "┃NL┃ Guarding Stars - 2026", "┃NL┃ JEUGD | BABY", "┃NL┃ KERSTFILMS", "┃NL┃ Little House on the Prairie (Het kleine huis op de prairie)",
        "┃NL┃ Marvel's The Punisher HEVC", "┃NL┃ My Youth [마이 유스]", "┃NL┃ NEDERLAND HD | TERUGKIJKEN ⏺", "┃NL┃ NETFLIX", "┃NL┃ NETFLIX KIDS",
        "┃NL┃ NPO 1 HD  ⏺ʳᵉᶜ", "┃NL┃ RTL 4 HD", "┃NL┃ Rumble (NL GESPROKEN)", "┃NL┃ SINTERKLAAS", "┃NL┃ TURKS NU TE ZIEN", "┃NL┃ The Gorge 4K - 2025",
        "┃PPV┃ UFC PPV", "┃TR┃ DIZI", "┃UK┃ SKY CINEMA", "┃USA┃ HBO", "☰☰☰☰ ┃NL┃ JEUGD PAKKET HD ☰☰☰☰",
        // CoreTest and the other tests
        "┃NL┃ The Altruists (2026) - S01E01 - Aflevering 1", "┃NL┃ Show - S01E03", "┃USA┃ HBO", "NL: Movies 2024", "NL | News", "Movies [EN]",
        "NL: Movies", "┃NL┃ DRAMA ┃ ROMANTIEK", "┃NL┃ SKY CINEMA", "┃EN┃ CINEMATIC UNIVERSE", "[EN] Trending Now", "EN: Trending Now", "┃DE┃ WEIHNACHTSFILME",
        "┃FR┃ NOËL", "┃NL┃ TOP 100", "Warner Bros", "Nederlandse films", "┃NL┃ NEDERLAND HD | TERUGKIJKEN ⏺", "Netflix Series", "4K",
        "Avengers: Endgame Encore", "Frozen 2", "Fast & Furious", "Spiderman: No Way Home", "Episodio 3", "Aflevering 12", "Episode 1", "E03", "7", "Épisode 2", "",
        "Dreamers and Losers", "Part of the Family", "1984", "Episode 3: The Crumbs",
    )

    private val titles = listOf(
        "Landman", "The Gorge", "Rumble", "Guarding Stars", "Dune: Part Two", "Dune Deel 2", "Amélie", "Le Fabuleux Destin d'Amélie Poulain", "Léon", "Crème brûlée",
        "İstanbul Kırmızısı", "ISPARTA", "Işık", "Iğdır", "Kış Uykusu", "Çocuk", "Öfke", "ığ", "Привет мир", "Война и мир", "Москва слезам не верит",
        "مسلسل الحارة", "فيلم الأسد", "كلاكيت", "愛と誠", "마이 유스", "Ελληνικά", "Übermensch", "Straße", "Fußball Bundesliga", "Ñandú", "Señor de los Anillos",
        "🔥 Hot Show", "🎬 Cinema Club 🎬", "Show 😀 Time", "Zażółć gęślą jaźń", "Łódź", "ᴴᴰ Special", "Marvel's Agents of S.H.I.E.L.D.", "S.W.A.T.", "FBI",
        "NCIS: Los Angeles", "Mission: Impossible - Dead Reckoning", "Star Wars: Episode IV", "Frozen II", "Spider-Man", "Spiderman", "IT", "Us", "No Time to Die",
        "The Office US", "Wie is de Mol?", "Boer zoekt Vrouw", "De Luizenmoeder", "Het Klokhuis", "Pauw & De Wit", "Sinterklaasjournaal", "Kerstfilm Special",
        "Top Gear", "Planet Earth III", "Breaking Bad", "House of the Dragon", "Rick and Morty", "1917", "300", "2012", "Se7en", "Up", "Her", "E.T.", "Léa",
    )

    private val prefixes = listOf(
        "", "", "", "┃NL┃ ", "┃EN┃ ", "┃DE┃ ", "┃FR┃ ", "┃TR┃ ", "┃AR┃ ", "┃RU┃ ", "┃BE┃ ", "┃UK┃ ", "┃MULTI┃ ", "┃XX┃ ", "┃ NL ┃ ", "|NL| ", "| EN | ",
        "[NL] ", "[DE] ", "[MULTI] ", "(NL) ", "(EN) ", "NL: ", "EN: ", "DE: ", "FR - ", "TR | ", "NL ", "DE ", "EN ", "MULTI ", "MULTI NL ", "NL┃ ", "FR┃ ", "CA FR┃ ",
        "TR-3D┃ ", "NL┃ ┃NL┃ ", "NL┃ [NL] ", "[NL] ┃NL┃ ", "UK ", "US: ", "☰☰ ┃NL┃ ", "  ┃NL┃  ", "\u00a0┃NL┃ ", "\t┃NL┃ ",
    )

    private val suffixes = listOf(
        "", "", "", " (2024)", " (2026)", " - 2025", " [NL]", " [EN]", " 4K", " UHD", " FHD", " HD", " HEVC", " x265", " 2160p", " (NL GESPROKEN)", " (Nl Gesproken)",
        " NL Gesproken", " - S01E02", " S02E10", " (2019-2021)", " (2019-)", " [2020]", " Dolby Vision", " DOLBY", " ⏺", " ʳᵉᶜ", " ᴴᴰ", "  ", "\n", " (B)", " [REC]",
        " (4K)", " (UHD)", " | NL", " ┃NL", " (CAM)", "\u00a0HD", "\u200b", " 🔥",
    )

    private val categoryWords = listOf(
        "NETFLIX", "NETFLIX KIDS", "DISNEY+", "AMAZON PRIME", "HBO MAX", "MAX", "APPLE TV+", "VIDEOLAND", "NPO", "NPO Start", "BBC", "BBC iPlayer", "KIJK", "PATHÉ THUIS",
        "MGM+", "MGMT", "SKYSHOWTIME", "STREAMZ", "VTM GO", "VRT MAX", "CANAL+", "CRUNCHYROLL", "National Geographic", "NATGEO", "DISCOVERY+",
        "ACTION", "ACTIE", "ACCIÓN", "AÇÃO", "AKSIYON", "ADVENTURE", "AVONTUUR", "ABENTEUER", "MACERA", "COMEDY", "KOMEDIE", "KOMÖDIE", "COMÉDIE", "COMMEDIA", "DRAMA",
        "THRILLER", "GERILIM", "CRIME", "MISDAAD", "KRIMI", "SUÇ", "ROMANCE", "ROMANTIEK", "ROMANTIK", "SCI-FI", "SCIENCE FICTION", "BILIM KURGU", "FANTASY", "HORROR",
        "GRIEZEL", "ÉPOUVANTE", "KORKU", "MYSTERY", "GIZEM", "FAMILY", "FAMILIE", "KIDS", "KINDEREN", "JEUGD", "ÇOCUK", "ANIMATION", "ANIMATIE", "ANIME", "DOCUMENTARY",
        "DOCUMENTAIRES", "BELGESEL", "HISTORY", "GESCHIEDENIS", "TARİH", "WAR", "OORLOG", "SAVAŞ", "WESTERN", "MUSIC", "MUZIEK", "MÜZİK", "REALITY", "SPORT", "SPORTS",
        "FORMULA 1", "UFC", "DAZN", "VOETBAL", "TOP 100", "TRENDING", "POPULAIR", "BIOSCOOP", "CINEMA", "KINO", "BOX OFFICE", "KERSTFILMS", "CHRISTMAS", "SINTERKLAAS",
        "NIEUW", "NEW RELEASED", "FOR ADULTS", "XXX", "18+", "18+ ADULT", "ADULT 18+", "PORN", "AFRICAN MOVIES", "BOLLYWOOD", "TURKS NU TE ZIEN", "VLAAMSE FILMS",
        "Dutch Movies", "German Cinema", "Turkse series", "Nederlandse films", "Arabic Series", "Korean Drama", "ÉCOLE", "ÉNORME ACTION", "KIDS É", "ACTIONÉ", "ACTION É",
        "NEDERLAND HD | TERUGKIJKEN ⏺", "JEUGD | BABY", "SKY CINEMA", "ESPN", "ZIGGO SPORT", "NPO 1 HD", "RTL 4 FHD", "24/7 FILMS", "PPV", "LIVE EVENTS", "UCL", "MULTI",
    )

    private val channelNames = listOf(
        "NPO 1", "NPO 1 HD", "NPO 1 FHD", "NPO1 4K", "NPO 1 SD", "NPO 1 HEVC", "NPO 1 HD (B)", "NPO 1 ᴴᴰ", "NPO 1 ꜰʜᴅ", "NPO 1 Full HD", "NPO 1 HD H.265", "NPO 1 50 FPS",
        "npo 1 uhd", "NPO 1 HD RAW", "NPO 1 HD backup", "NPO 1 1080p", "NPO 2 HD", "NPO 3 4K", "NPO 1 | 4K", "NL: NPO 1 HD", "BE | Eén", "Eén HD", "VRT 1 HD", "Canvas FHD",
        "RTL 4", "RTL 4 +1", "RTL 4 ᴴᴰ (B)", "RTL 4 HD [B]", "RTL 5 FHD", "RTL 7", "RTL 8 4K", "RTL Z", "SBS 6 4K", "SBS6", "SBS 9", "NET 5", "NET5 HD", "Veronica",
        "Ziggo Sport", "Ziggo Sport 2", "Ziggo Sport 8K", "Ziggo Sport 2 Full HD HEVC", "ESPN", "ESPN 1", "ESPN 2", "ESPN 2 8K+ UHD", "ESPN FHD", "ESPN 1 HD", "Eurosport 1 HD",
        "Sky Sports Main Event", "Sky Sports News", "BT Sport 1", "DAZN 1", "Viaplay PPV 3", "Nick Jr", "Nickelodeon HD", "Disney Channel", "Disney Movies", "Pebble", "Ketnet",
        "Discovery", "Discovery Channel HD", "National Geographic", "Nat Geo Wild", "History", "Animal Planet", "Love Earth", "Love Nature 4K", "Film1 Premiere", "Film1 Action",
        "HBO 1", "Comedy Central", "Fox", "TLC", "MTV", "MTV Hits", "MTV 80s", "Slam!", "Radio 538", "Q-music", "BBC One HD", "BBC News", "CNN", "Al Jazeera English", "Euronews",
        "Plan", "Plan B", "Plan B HD", "4K", "NL | HD", "NL 4K", "ZDF HD", "Das Erste", "TF1 FHD", "TRT 1", "Kanal D", "Show TV", "ATV HD", "BeIN Sports 1", "Haber Türk", "CNN Türk",
        "Спорт 1", "قناة الجزيرة", "Rai 1", "Canale 5", "La 1", "Antena 3", "Telecinco", "Cuatro HD", "NOS Journaal", "Bar Fight TV", "Watch 3", "Some Channel", "Channel 7",
        "  NPO   1   HD  ", "NPO\u00a01\u00a0HD", "NPO 1 HD ⏺ʳᵉᶜ", "┃NL┃ NPO 1 HD  ⏺ʳᵉᶜ", "NL┃ NPO 1", "☰☰☰ NL JEUGD PAKKET ☰☰☰", "#### SPORT ####", "=== MOVIES ===", "*** 4K ***", "",
        "Ünal TV", "İşte Sinema", "ISTANBUL HD", "Çocuk TV", "ᴅᴏᴄᴜ ʜᴅ", "RTL 4 8K", "NPO 1 4K UHD HEVC 50fps", "Ziggo Sport 1 FHD (B) 60 FPS", "Canal+ Séries", "Film1 Dolby Vision",
        "NPO 1 [B]", "NPO 1 Backup", "NPO 1 Bk", "NPO 1 HDR", "NPO 1 DV", "Veronica H.264", "Veronica h264", "NPO 1 AVC",
    )

    private val guideTitles = listOf(
        "NOS Journaal", "Het Journaal", "Tagesschau", "Haberler", "Telediario", "UEFA Champions League", "UEFA Europa League", "Eredivisie Live", "Formule 1: Grand Prix",
        "Wie is de Mol?", "Studio Sport", "Voetbal International", "Keuken Kampioen Divisie", "Premier League", "La Liga", "Serie A", "Serie A Documentaire", "Tour de France",
        "Superprestige Veldrijden", "The Darts Show", "ESPN DOC", "Live: WSL", "NFL", "Wimbledon: Tennis", "Wereldkampioenschap ATP Finals", "Süper Lig", "Çarşamba Haberleri",
    )

    private val guideCategories = listOf(
        listOf("Film", "Komedie"), listOf("Dramaseries"), listOf("Kinderen", "Animatie"), listOf("Erotiek"), listOf("Home & Garden"), listOf("Overig"), listOf("Sport", "Voetbal"),
        listOf("Talkshow"), listOf("News/Weather"), listOf("Nieuws"), listOf("Movie / Drama"), listOf("Documentary", "Nature"), listOf("Muziek"), listOf("Reality"),
        listOf("Spielfilm"), listOf("Fussball"), listOf("Futbol"), listOf("Çocuk"), listOf("Séries"), listOf("Policier", "Thriller"), listOf("Sport,Wielrennen"), listOf("Sport/Voetbal"),
        listOf("Tv-film"), listOf("Telenovela"), listOf("Science-Fiction"), listOf("Romantische komedie"), listOf("Sporttalkshow"), listOf("Home & garden", "Mode"), listOf(""),
        listOf("ÉMISSION", "Sinéma"), listOf("Kids & Family"), listOf("Business & Finance"), listOf("American football"), listOf("FORMULE 1"), listOf("  Film  "), listOf("Dokumentarfilm"),
    )

    private val generated: List<String> by lazy {
        val r = Random(20261217L)
        val out = ArrayList<String>()
        repeat(520) {
            val p = prefixes[r.nextInt(prefixes.size)]
            val t = titles[r.nextInt(titles.size)]
            val s = suffixes[r.nextInt(suffixes.size)]
            out += p + t + s
        }
        // Names that are only a mark or only white space.
        out += listOf(" ", "\t", "┃", "┃┃", "||", "[]", "()", "[NL]", "(NL)", "NL┃", "┃NL┃", "NL:", "NL |", "┃ ┃", "  NL  ", "\u00a0", "\ufeffNL┃ Landman", "NL┃\u00a0Landman",
            "NL\u00a0Landman", "NL Landman\u00a0", "ÉNL Landman", "NLÉ Landman", "Ünal [NL]", "Landman [ÉN]", "[EN]Landman", "[EN]  Landman  ", "nl┃ landman", "Nl┃ Landman", "PPV┃ Event",
            "NED┃ Show", "ALB┃ Film", "XX┃ Film", "ABCDE┃ Film", "ABCDEF┃ Film", "A┃ Film", "NL-SUB┃ Film", "NL-AUDIO| Film", "HOLLAND: Film", "DUTCH Film", "4K┃ Film", "24/7┃ Film",
            "ᴴᴰ", "ʰᵈ", "😀", "👨‍👩‍👧 Familie", "🇳🇱 NPO", "Ａ ＮＬ", "１２３", "٢٠٢٦", "Film (٢٠٢٦)", "Film (2026) (2027)", "Film (1999-2001)", "Film (2026-)", "Film [2026]", "Film - 2026", "Film – 2026",
            "Film - 1850", "Film 2026", "Film (3000)", "SHOW (CAM)", "SHOW (HD-TS)", "S01E02", "Show S01E02 - Title", "Show - s1e2", "Show S1 E2 Title", "Show - S001E0001 - X", "Show S1000E1",
            "Title : S01E01", "Title \n S01E01 - X", "A\r\nB", "Lone \ud800 surrogate", "Tab\tTitle", "Ünïcödé Tïtle", "e\u0301cole", "Ǆ", "ǅ", "ß", "ŉ", "ΣΑΣ", "İI", "ıi", "I\u0307")
        out
    }

    /** A Persian provider: no labels on its films, the language of a copy in tiny letters, a country in front of its channels. */
    private val persianVod = listOf(
        "Irani New Movies", "Irani Dahe 90 Movies", "Irani Classic Movies", "Turkish Movies", "2026 Movies (Sub)", "2026 Movies (Dub)", "4K 2025 Movies (Sub)", "2000~2009 Movies (Sub)",
        "~1939 Classic Movies (Dub)", "Popular Movies", "IMDB Top 250 (Sub)", "IMDB Top 250 (Dub)", "Animation (Dub)", "Mostanad", "Hindi Movies (Dub)", "Movie Franchise (Sub)", "Must Watch", "Theatre",
        "Irani IRIB Series", "Khareji Series (Sub)", "Khareji Series (Dub)", "Anime (Sub)", "Korean Series", "Turkish Series", "TV Shows & Youtube", "Classic Cartoons (Dub)", "Kids (English)",
    )
    private val persianNames = listOf(
        "کفشهای جیرجیرک دار 1381", "1356 تلافی", "پی 22 1393", "کلاه قرمزی 1397~1388", "معین", "Hello, Dolly! (1969) - سلام, دالی!", "Half Man (2026) ᵈᵘᵇ - نیمه مرد", "Half Man (2026) ˢᵘᵇ - نیمه مرد",
        "Hercai (2019~2021) ˢᵘᵇ - هرجایی", "XO, Kitty (2023~2025) ˢᵘᵇ", "Klute (1971) - کلوت", "Dune (Dub) (2021)", "Dune [Sub]", "12. The Matrix (1999)", "7- Se7en (1995)", "12.12: The Day", "2.0", "3-Iron", "8-Bit Christmas",
    )
    private val liveGroups = listOf(
        "Iran", "Iran | GEM", "Afghanstan", "Africa DSTV", "African Canal+", "Arabic Sports", "Canada | French", "Kurdish HD", "Latin", "UK India", "USA Sport", "United Arab Emirates", "Yeman", "VIP Sports",
        "4K Channels", "BeIN Sports", "MBC HD", "OSN", "Kids International", "Germany Sky", "CZ & Slovak", "Ex-Yu", "┃NL┃ TURKS NU TE ZIEN", "┃NL┃ ENGLISH PREMIER LEAGUE", "┃BE┃ VLAAMS", "┃CA┃ FRENCH", "FOR ADULTS",
    )
    private val liveNames = listOf(
        "IR: GEM TV", "Afg: Tolo", "Af | DSTV: Novela", "Sport | Ar: beIN 1", "Dz| Canal Algérie", "Ex-Yu | Hr: HRT 1", "IN | Sport: Star", "IN-PB: PTC", "Spt-VIP | UK: Sky", "Ca | Fr: TVA", "USA | Sport: ESPN", "Kids | VIP: Nick",
        "Nl: NPO 1", "✦●✦ Nl: Sport ✦●✦", "beIN Sports 1", "HBO Live", "Cops: Reloaded", "Sky | Cinema", "CSI: Miami", "RUS: Rossiya", "Wayyak: One",
    )
    private val allNames: List<String> by lazy { (persianVod + persianNames + liveGroups + liveNames + testNames + generated + titles + channelNames + categoryWords).distinct() }

    // ---------------------------------------------------------------- the test

    @Test fun export() {
        val dir = System.getenv("VECTORS_OUT")?.takeIf { it.isNotBlank() } ?: return
        run()
        val folder = File(dir).also { it.mkdirs() }
        for ((file, list) in entries.groupBy { it.file }) {
            val sorted = list.sortedWith(compareBy<Entry>({ it.fn }, { json(it.args) }))
            File(folder, "$file.json").writeText(sorted.joinToString(",\n", "[\n", "\n]\n") { e ->
                "  {\n    \"fn\": ${quote(e.fn)},\n    \"args\": ${json(e.args, "    ")},\n    \"result\": ${json(e.result, "    ")}\n  }"
            })
        }
        File(folder, "LocaleData.json").writeText(localeData())
    }

    private fun localeData(): String {
        val iso3 = LinkedHashMap<String, String>()
        for (a in 'a'..'z') for (b in 'a'..'z') { val c = "$a$b"; runCatching { java.util.Locale(c).isO3Language }.getOrNull()?.takeIf { it.isNotEmpty() && it != c }?.let { iso3[c] = it } }
        val seen = LinkedHashSet<List<String>>()
        for (l in java.util.Locale.getAvailableLocales()) {
            if (l.language.isEmpty()) continue
            seen += listOf(l.language, l.getDisplayLanguage(java.util.Locale.ENGLISH).lowercase(), l.getDisplayLanguage(l).lowercase())
        }
        return json(mapOf("iso3" to iso3, "locales" to seen.toList()))
    }

    private fun run() {
        val prefsList = listOf(ContentPrefs(), ContentPrefs(listOf(Language.DUTCH)), ContentPrefs(listOf(Language.PERSIAN, Language.ENGLISH), listOf(TvCountry(Country.IRAN), TvCountry(Country.UK)), Language.PERSIAN),
            ContentPrefs.legacy(Language.ENGLISH, belgian = true, english = true, englishLive = false), ContentPrefs.legacy(Language.FLEMISH, belgian = false, english = true, englishLive = false),
            ContentPrefs.legacy(Language.GERMAN, belgian = true, english = true, englishLive = true), ContentPrefs.legacy(Language.TURKISH, belgian = true, english = true, englishLive = false),
            ContentPrefs.legacy(Language.ARABIC, belgian = true, english = false, englishLive = false))
        val profiles = listOf(ProviderProfile.LABELLED, ProviderProfile(false), ProviderProfile(false, labelsCountries = true, base = Language.PERSIAN))

        // ---- Text.kt
        val tagStrings = allNames + listOf("PPV", "UCL", "4K", "MULTI", "NL", "nl", "Nl", "FR-4K", "TR-3D", "DUTCH", "dutch", "CA FR", "CA EN", "Turkse", "ABC", "ABCD", "AB", "", "A", "ÉN", "İT", "IT", "ıt", "XX", "24/7", "x1", "NL-SUB", "NL-AUDIO")
        for (n in allNames) {
            add("Text", "Tags.of", listOf(n), Tags.of(n))
            add("Text", "Tags.strip", listOf(n), Tags.strip(n))
            add("Text", "Titles.clean", listOf(n), Titles.clean(n))
            add("Text", "Mark.of", listOf(n), Mark.of(n))
            add("Text", "Mark.strip", listOf(n), Mark.strip(n))
            Titles.clean(n, ranked = true).let { if (it != Titles.clean(n)) add("Text", "Titles.clean", listOf(n, true), it) }
            add("Text", "Titles.channel", listOf(n), Titles.channel(n))
            add("Text", "Titles.fold", listOf(n), Titles.fold(n))
            add("Text", "Titles.isDivider", listOf(n), Titles.isDivider(n))
            add("Text", "Titles.isPlaceholderEpisodeName", listOf(n), Titles.isPlaceholderEpisodeName(n))
            add("Text", "Titles.episode", listOf(n, 7), Titles.episode(n, 7))
            add("Text", "Titles.tmdbId", listOf(n), Titles.tmdbId(n))
        }
        add("Text", "Titles.episode", listOf(null, 3), Titles.episode(null, 3))
        add("Text", "Titles.tmdbId", listOf(null), Titles.tmdbId(null))
        for (n in listOf("278", " 278 ", "tt0111161", "0", "000", "0012", "12a", "٣٤", "1 2", "\u00a0278", "99999999999999999999"))
            add("Text", "Titles.tmdbId", listOf(n), Titles.tmdbId(n))
        for (t in tagStrings.distinct()) add("Text", "Tags.language", listOf(t), Tags.language(t))
        add("Text", "Tags.language", listOf(null), Tags.language(null))
        val sameSets = listOf(
            "Avengers: Endgame Encore" to listOf("Avengers: Doomsday", "Avengers: Doomsday"), "The Batman" to listOf("Joker", "Joker"),
            "Avengers: Endgame Encore" to listOf("Avengers: Endgame", "Avengers: Endgame"), "Marshals (A Yellowstone Story)" to listOf("Marshals: A Yellowstone Story", null),
            "Frozen 2" to listOf("Frozen II", "Frozen II"), "Fast & Furious" to listOf("Fast and Furious", null), "Spiderman: No Way Home" to listOf("Spider-Man: No Way Home", null),
            "Mission: Impossible - Dead Reckoning Part 1" to listOf("Mission: Impossible - Dead Reckoning Part One", null), "The Office US" to listOf("The Office", null),
            "Inside Out 2" to listOf("Binnenstebuiten 2", "Inside Out 2"), "Vaiana 2" to listOf("Vaiana 2", "Moana 2"), "Parasite" to listOf("Parasite", "기생충"),
            "Some Film" to listOf(null, null), "" to listOf("Anything"), "Amélie" to listOf("Amelie", null), "Léon" to listOf("Leon: The Professional", null), "Ünal" to listOf("Unal", ""),
            "Dune Part Two" to listOf("Dune: Part 2", null), "Rocky IV" to listOf("Rocky 4", null), "Ocean's Eleven" to listOf("Ocean's 11", null), "Straße" to listOf("Strasse", null),
            "Привет" to listOf("Privet", null), "The" to listOf("A", null), "Title" to listOf("  ", null), "Se7en" to listOf("Seven", null),
        )
        for ((p, names) in sameSets) add("Text", "Titles.sameTitle", listOf(p, names), Titles.sameTitle(p, names))
        for ((i, a) in titles.withIndex()) add("Text", "Titles.sameTitle", listOf(a, listOf(titles[(i * 7 + 3) % titles.size], null)), Titles.sameTitle(a, listOf(titles[(i * 7 + 3) % titles.size], null)))

        // ---- Language.kt
        for (c in tagStrings.distinct() + listOf("ca fr", "Ca Fr", "ınd", "İD")) add("Language", "Language.ofCode", listOf(c), Language.ofCode(c))
        add("Language", "Language.ofCode", listOf(null), Language.ofCode(null))
        for (n in allNames) add("Language", "Language.ofWords", listOf(n), Language.ofWords(n))
        for (n in listOf("DUTCH", "FLEMISH", "GERMAN", "GREEK", "OTHER", "dutch", "", "TURKISH", "ARABIC", "PERSIAN", "NORDIC", "NOPE")) {
            add("Language", "Language.named", listOf(n), Language.named(n))
            add("Language", "Language.chosen", listOf(n), Language.chosen(n))
        }
        for (t in listOf("nl", "vl", "en", "fa", "ku", "xx", "", "original", "4K")) add("Language", "Language.ofToken", listOf(t), Language.ofToken(t))
        add("Language", "Language.named", listOf(null), Language.named(null))
        for ((l, c) in listOf("nl" to "NL", "nl" to "BE", "nl" to "", "de" to "AT", "fr" to "CA", "es" to "MX", "it" to "IT", "pt" to "BR", "pl" to "PL", "tr" to "TR", "ar" to "AE", "en" to "US", "ja" to "JP", "fa" to "IR", "fa" to "AF", "sv" to "SE", "hi" to "IN", "" to "")) {
            add("Language", "Language.ofDevice", listOf(l, c), Language.ofDevice(java.util.Locale(l, c)))
            add("Country", "Country.ofDevice", listOf(l, c), Country.ofDevice(java.util.Locale(l, c)))
        }
        add("Language", "Language.choices", listOf(), Language.choices.map { it.name })
        add("Language", "Language.allCodes", listOf(), Language.allCodes.toList())
        add("Language", "Language.entries", listOf(), Language.entries.map { mapOf("name" to it.name, "label" to it.label, "codes" to it.codes.toList(), "selectable" to it.selectable, "locale" to it.locale, "region" to it.region, "iso" to it.iso, "token" to it.token, "spoken" to it.spoken) })

        // ---- Taxonomy.kt
        for (n in allNames) {
            add("Taxonomy", "Genre.mask", listOf(n), Genre.mask(n))
            add("Taxonomy", "Service.mask", listOf(n), Service.mask(n))
            add("Taxonomy", "Flags.of", listOf(n), Flags.of(n))
            add("Taxonomy", "Categories.flagsOf", listOf(n), Categories.flagsOf(n))
        }
        // classify is the heaviest to write out: every kind of name, but not every combination of every name.
        for (n in (persianVod + testNames + categoryWords + generated.take(100)).distinct()) for (p in prefsList.take(5)) for (profile in profiles)
            add("Taxonomy", "Categories.classify", listOf(n, p, profile), Categories.classify(n, p, profile))
        for (made in listOf(null, Language.PERSIAN, Language.ENGLISH, Language.DUTCH, Language.TURKISH)) for (mark in listOf(null, Mark.SUB, Mark.DUB)) for (p in prefsList) for (profile in profiles)
            add("Taxonomy", "Categories.use", listOf(made, mark, p, profile), Categories.use(made, mark, p, profile))

        // ---- Country.kt
        for (n in allNames) {
            add("Country", "Country.ofWords", listOf(n), Country.ofWords(n))
            add("Country", "Country.ofCategory", listOf(n), Country.ofCategory(n))
            add("Country", "ChannelLabel.of", listOf(n), ChannelLabel.of(n))
            add("Country", "Categories.live", listOf(n), Categories.live(n))
        }
        for (n in liveGroups + liveNames) add("Country", "Country.ofBrand", listOf(n), Country.ofBrand(n))
        for (t in tagStrings.distinct()) { add("Country", "Country.ofTag", listOf(t), Country.ofTag(t)); add("Country", "Country.ofCode", listOf(t), Country.ofCode(t)) }
        add("Country", "Country.ofTag", listOf(null), Country.ofTag(null))
        for (l in Language.entries) add("Country", "Country.of", listOf(l), Country.of(l))
        for (g in listOf(null) + liveGroups) for (n in liveNames + channelNames.take(12)) for (p in prefsList.take(3)) for (profile in profiles.drop(1))
            add("Country", "Categories.countryOf", listOf(g, n, p, profile), Categories.countryOf(g?.let(Categories::live), n, p, profile))
        add("Country", "Country.entries", listOf(), Country.entries.map { mapOf("name" to it.name, "iso" to it.iso, "label" to it.label, "codes" to it.codes.toList(), "language" to it.language,
            "others" to it.others.map { l -> l.name }, "guide" to it.guide, "code" to it.code) })
        for (p in prefsList) {
            add("Country", "ContentPrefs.stored", listOf(p), listOf(p.storedLanguages, p.storedTv))
            for (c in Country.entries) {
                add("Country", "ContentPrefs.prefix", listOf(p, c), p.prefix(c))
                for (prefix in listOf("0", "1", "2", "IR")) add("Country", "ContentPrefs.moved", listOf(p, prefix, c), p.moved(prefix, c))
            }
            for (f in listOf("0/npo1", "1/een", "2/bbcone", "IR/gem", "UK/x", "LATIN_AMERICA/x", "zz/x", "x", "")) add("Country", "ContentPrefs.countryOf", listOf(p, f), p.countryOf(f))
            for ((l, t) in listOf(null to null, "PERSIAN,ENGLISH" to "IR,UK:sport", "" to "", "NOPE,NORDIC" to "XX", "DUTCH,DUTCH" to "NL,NL:sport", "KURDISH" to null, null to "KURDISTAN,INTERNATIONAL:sport"))
                add("Country", "ContentPrefs.with", listOf(p, l, t), p.with(l, t))
        }
        for (l in Language.choices) {
            add("Country", "ContentPrefs.start", listOf(l, Country.of(l)), ContentPrefs.start(l, Country.of(l) ?: Country.UK))
            for (b in listOf(true, false)) for (e in listOf(true, false)) for (el in listOf(true, false)) add("Country", "ContentPrefs.legacy", listOf(l, b, e, el), ContentPrefs.legacy(l, b, e, el))
        }

        add("Taxonomy", "Genre.mask", listOf(null), Genre.mask(null))
        for (m in listOf(0L, 1L, 6L, 3L, 1L shl 3, (1L shl 22) - 1, 1L shl 21 or 1L, 5L)) {
            add("Taxonomy", "Genre.of", listOf(m), Genre.of(m).map { it.name })
            add("Taxonomy", "Genre.labels", listOf(m), Genre.labels(m))
            add("Taxonomy", "Genre.labels", listOf(m, 2), Genre.labels(m, 2))
            add("Taxonomy", "Service.of", listOf(m), Service.of(m).map { it.name })
            add("Taxonomy", "Mix.of", listOf(m), Mix.of(m))
        }
        for (mx in Mix.entries) add("Taxonomy", "Mix.of", listOf(mx.bits), Mix.of(mx.bits))
        add("Taxonomy", "enums", listOf(), mapOf(
            "genres" to Genre.entries.map { mapOf("name" to it.name, "label" to it.label, "bit" to it.bit, "ordinal" to it.ordinal) },
            "services" to Service.entries.map { mapOf("name" to it.name, "label" to it.label, "bit" to it.bit, "color" to it.color) },
            "mixes" to Mix.entries.map { mapOf("name" to it.name, "bits" to it.bits) },
            "flags" to listOf(Flags.TOP, Flags.CINEMA, Flags.CHRISTMAS, Flags.SINTERKLAAS)))
        for (p in prefsList) for (l in Language.entries) {
            add("Taxonomy", "ContentPrefs.rank", listOf(p, l), p.rank(l))
            add("Taxonomy", "ContentPrefs.own", listOf(p, l), p.own(l))
        }
        val nameLists = listOf(persianVod, allNames, testNames, allNames.take(10), channelNames, categoryWords, emptyList(), listOf("NL┃ A", "B", "C"), listOf("Movies", "Action", "Comedy", "Kids", "Sports", "News", "Documentaries", "Horror", "Netflix Series", "4K"))
        for (l in nameLists) add("Taxonomy", "ProviderProfile.of", listOf(l, liveGroups), ProviderProfile.of(l, liveGroups))

        // ---- Alphabet.kt
        val alphabetPrefs = prefsList + ContentPrefs(listOf(Language.DUTCH, Language.GREEK), listOf(TvCountry(Country.NETHERLANDS), TvCountry(Country.RUSSIA, sportOnly = true), TvCountry(Country.ISRAEL))) +
            ContentPrefs(listOf(Language.RUSSIAN, Language.ARABIC, Language.HEBREW), Country.entries.map { TvCountry(it) }) + Country.entries.map { ContentPrefs(listOf(Language.PERSIAN), listOf(TvCountry(it))) }
        for (a in Alphabet.entries) {
            add("Alphabet", "Alphabet.keys", listOf(a), listOf(a.label, a.rtl, a.first, a.rows))
            for (p in prefsList) add("Alphabet", "Alphabet.speech", listOf(a, p), a.speech(p))
        }
        for (p in alphabetPrefs) {
            add("Alphabet", "Alphabet.offered", listOf(p), Alphabet.offered(p))
            for (n in listOf(null, "PERSIAN", "RUSSIAN", "NOPE")) add("Alphabet", "Alphabet.chosen", listOf(n, p), Alphabet.chosen(n, Alphabet.offered(p)))
        }

        // ---- SearchText.kt
        val spelled = listOf("يك", "یک", "شبكة ٣", "شبکه ۳", "أَحْمَد", "احمد", "آرامش", "ارامش", "محـــمد", "می\u200Cشود", "می شود", "میشود", "کتاب ها", "کتابها", "قناة الجزيرة", "جزيره", "شهرزاد", "شهر بی زاد",
            "שָׁלוֹם", "שלום", "שלומ", "צה״ל", "צה\"ל", "צהל", "Ουρανός", "ΟΥΡΑΝΟΣ", "ουρανος", "Ёлка", "елка", "йод", "Не никого", "кино", "Ajax ۲", "PSV - Ajax", "az", "Atlético ½", "l'été", "Straße", "İstanbul", "ﻣﺤﻤﺪ", "ﷺ", "")
        for (s in spelled + allNames) {
            add("SearchText", "SearchText.fold", listOf(s), SearchText.fold(s))
            add("SearchText", "SearchText.words", listOf(s), SearchText.words(s))
        }
        for (s in spelled) {
            add("SearchText", "SearchText.glob", listOf(SearchText.words(s)), SearchText.glob(SearchText.words(s)))
            for (t in spelled) add("SearchText", "SearchText.all", listOf(SearchText.words(s), SearchText.fold(t)), SearchText.all(SearchText.words(s), SearchText.fold(t)))
        }

        // ---- ChannelCopies.kt
        for (n in channelNames + allNames.take(300)) {
            add("ChannelCopies", "ChannelCopies.key", listOf(n), ChannelCopies.key(n))
            add("ChannelCopies", "ChannelCopies.base", listOf(n), ChannelCopies.base(n))
            add("ChannelCopies", "ChannelCopies.quality", listOf(n), ChannelCopies.quality(n))
            add("ChannelCopies", "ChannelCopies.family", listOf("IR", n), ChannelCopies.family("IR", n))
            val q = ChannelCopies.quality(n)
            add("ChannelCopies", "ChannelCopies.label", listOf(n, "Standard", "backup"), ChannelCopies.label(q, "Standard", "backup"))
        }
        val numberOneSets = listOf(
            listOf("ESPN FHD", "ESPN 1 HD", "NPO 1", "NPO").let { l -> listOf(ChannelCopies.family("0", l[0]) to "espn.nl", ChannelCopies.family("0", l[1]) to "espn.nl", ChannelCopies.family("0", l[2]) to "npo1.nl", ChannelCopies.family("0", l[3]) to "npo.nl") },
            listOf("0/espn" to "g", "0/espn1" to "g", "0/espn" to "h", "0/a" to null, "0/a1" to null, "0/b" to "", "0/b1" to "", "0/c" to " ", "0/c1" to " ", "1/x" to "z", "1/x1" to "z", "1/x11" to "z"),
        )
        for (f in numberOneSets) add("ChannelCopies", "ChannelCopies.numberOne", listOf(f.map { listOf(it.first, it.second) }), ChannelCopies.numberOne(f))
        val mergeSets = listOf(listOf("NPO 1 HD", "NPO 2 HD", "NPO 1 4K", "RTL 4 HD", "NPO 2 SD"), channelNames.take(60), channelNames)
        for (l in mergeSets) {
            add("ChannelCopies", "ChannelCopies.merge(identity)", listOf(l), ChannelCopies.merge(l, { it }))
            add("ChannelCopies", "ChannelCopies.merge(scope before colon)", listOf(l.mapIndexed { i, s -> "${listOf("nl", "en")[i % 2]}:$s" }),
                ChannelCopies.merge(l.mapIndexed { i, s -> "${listOf("nl", "en")[i % 2]}:$s" }, { it.substringAfter(':') }, { it.substringBefore(':') }))
        }
        val orderSets = listOf(listOf("NPO 1 SD", "NPO 1 4K", "NPO 1 HD", "NPO 1 FHD", "NPO 1 FHD (B)"), listOf("NPO 1", "NPO 1 HD"), channelNames.take(40), listOf("A 8K", "A 4K", "A 4K (B)", "A SD", "A HD", "A", "A FHD"))
        for (l in orderSets) for (max in 1..5) for (pref in listOf(null, 2, 4))
            add("ChannelCopies", "ChannelCopies.order(identity)", listOf(l, max, pref), ChannelCopies.order(l, { it }, max, pref))

        // ---- Cameras.kt
        val cameraNames = listOf("F1 TV┃ F1 TV PRO HD [NL]", "F1 TV PRO LIVE HD", "UK┃ F1 TV PRO INTERNATIONAL", "UK┃ SKY SPORTS F1 FHD", "VIAPLAY FORMULE 1 HD", "VIAPLAY FORMULE 2 HD", "FORMEL 1 REPLAY",
            "FORMULA 1 SEASON 2024", "F1 KIDS", "DATA CHANNEL", "DE┃ F1 TV PRO | DATA CHANNEL HD", "VIAPLAY TIMING HD", "MAP TRACKER", "DE┃ F1 TV PRO | TRACKER HD", "UK┃ DRIVER TRACKER", "VIAPLAY TRACK POSITIONING HD",
            "VIAPLAY ONBOARD MIXED HD", "F1 TV┃ VER VERSTAPPEN ┃ RED BULL RACING", "F1 TV┃ LAW LAWSON ┃ RED BULL RACING", "F1 TV┃ ANT KIMI ANTONELLI ┃ MERCEDES", "UK┃ RUSS RUSSEL | MERCEDES", "F1 TV┃ OSC PIASTRI ┃ MCLAREN", "F1 TV┃ NOR NORRIS ┃ MCLAREN",
            "F1 TV┃ BOR BORTOLETO┃ SAUBER / AUDI", "HUL HÜLKENBERG | KICK SAUBER", "F1 TV┃ OCO OCON ┃ HAASTEAM", "DE┃ F1 TV PRO | BEA BEARMAN | HAAS TEAM", "TSU TSUNODA | RACIG BULLS", "F1 TV┃ HAD HADJAR ┃ ALPHA TAURI", "F1 TV┃ MAX VERSTAPPEN ┃ RED BULL",
            "DEV DE VRIES | ALPHA TAURI", "PER PEREZ | CADILLAC", "F1 TV┃ STR STROLL ┃ ASTON MARTIN", "F1 TV┃ GAS GASLY ┃ ALPINE", "F1 TV┃ ALB ALBON ┃ WILLIAMS", "ROBIN WILLIAMS", "RED BULL TV", "NPO 1 HD", "")
        for (n in cameraNames + channelNames + listOf("F1 TV PRO HD [JAN JANSEN]", "F1 TV PRO [4K]", "F1 TV PRO [B] [DE]", "F1 TV PRO HD (DE)", "F1 TV PRO [FX]", "F1 TV PRO [UK]", "INTERNATIONAL F1 [FX ONLY]", "F1 LIVE FHD", "F1 TV PRO 2", "F1 TV PRO []", "VER VERSTAPPEN [NL]")) {
            add("Cameras", "Cameras.channelName", listOf(n), Cameras.channelName(n))
            val name = ChannelCopies.base(Cameras.channelName(n))
            add("Cameras", "Cameras.voice", listOf(name), Cameras.voice(name)?.let { mapOf("kind" to it.kind.name, "said" to it.said) })
        }
        for (n in listOf("F1 TV", "NL | FORMULA 1", "VIAPLAY FORMULE 2", "SPORT", "F1 REPLAY", "")) add("Cameras", "Cameras.isRace", listOf(n), Cameras.isRace(n))
        for (n in listOf("Red Bull", "Racing Bulls", "Haas F1 Team", "Aston Martin", "Kick Sauber", "Lotus", "")) add("Cameras", "RaceTeam.of", listOf(n), RaceTeam.of(n)?.name)
        fun camera(r: RaceCamera) = mapOf("kind" to r.kind.name, "code" to r.code, "driver" to r.driver, "team" to r.team?.name)
        for (n in cameraNames + channelNames) for (name in listOf(n, ChannelCopies.base(Titles.channel(n))).distinct()) add("Cameras", "Cameras.read", listOf(name), Cameras.read(name)?.let(::camera))
        for (l in listOf(cameraNames, cameraNames.map { ChannelCopies.base(Titles.channel(it)) }, cameraNames.take(17), cameraNames.takeLast(4), cameraNames.drop(17).reversed(), listOf("SKY SPORTS F1", "DATA CHANNEL"), channelNames, emptyList()))
            add("Cameras", "Cameras.set(identity)", listOf(l), Cameras.set(l) { it }?.let { s ->
                mapOf("broadcast" to s.broadcast, "feeds" to s.feeds, "extras" to s.extras.map { it.channel }, "drivers" to s.drivers.map { it.channel }, "teams" to s.teams.map { t -> t.map { it.camera.code } }) })
        add("Cameras", "RaceTeam.entries", listOf(), RaceTeam.entries.map { mapOf("name" to it.name, "title" to it.title, "colour" to it.colour) })

        // ---- ChannelKind.kt
        for (n in channelNames + allNames.take(200)) {
            add("ChannelKind", "ChannelKinds.fromName", listOf(n), ChannelKinds.fromName(n))
            add("ChannelKind", "ChannelKinds.isMain", listOf(n), ChannelKinds.isMain(n))
            add("ChannelKind", "ChannelKinds.dutchNumber", listOf(n), ChannelKinds.dutchNumber(n))
            add("ChannelKind", "ChannelKinds.of", listOf(n, listOf("Nederland", "Jeugd"), listOf<Long>()), ChannelKinds.of(n, listOf("Nederland", "Jeugd"), emptyList()))
            add("ChannelKind", "ChannelKinds.of", listOf(n, listOf<String>(), listOf(GuideGenre.NEWS, GuideGenre.NEWS, GuideGenre.NEWS, GuideGenre.NEWS, GuideGenre.FILM)),
                ChannelKinds.of(n, emptyList(), listOf(GuideGenre.NEWS, GuideGenre.NEWS, GuideGenre.NEWS, GuideGenre.NEWS, GuideGenre.FILM)))
        }
        for (g in listOf("Jeugd", "Movies", "Natuur", "Sport TV+", "Nederland", "Nederland Ultra", "Basis TV+", "PPV Events", "Espn Watch", "Kids", "Muziek")) add("ChannelKind", "ChannelKinds.fromGroup", listOf(g), ChannelKinds.fromGroup(g))
        val guideBits = listOf(GuideGenre.FILM, GuideGenre.SERIES, GuideGenre.NEWS, GuideGenre.SPORT, GuideGenre.KIDS or GuideGenre.ANIMATION, GuideGenre.TALK, GuideGenre.DOCUMENTARY, GuideGenre.NATURE, GuideGenre.MUSIC, GuideGenre.SOAP, GuideGenre.REALITY, GuideGenre.COMEDY, 0L)
        val rnd = Random(7)
        repeat(300) {
            val size = rnd.nextInt(12)
            val list = List(size) { guideBits[rnd.nextInt(guideBits.size)] }
            add("ChannelKind", "ChannelKinds.fromGuide", listOf(list), ChannelKinds.fromGuide(list))
            val groups = listOf("Jeugd", "Natuur", "Movies").take(rnd.nextInt(4))
            add("ChannelKind", "ChannelKinds.of", listOf("Unknown channel", groups, list), ChannelKinds.of("Unknown channel", groups, list))
        }
        for (k in 3..5) for (kind in listOf(GuideGenre.SPORT, GuideGenre.FILM, GuideGenre.SERIES)) for (hits in 0..k) {
            val l = List(k) { if (it < hits) kind else GuideGenre.NEWS or GuideGenre.TALK } + listOf(0L, GuideGenre.KIDS)
            add("ChannelKind", "ChannelKinds.fromGuide", listOf(l), ChannelKinds.fromGuide(l))
        }
        for (i in 4..10) for (hits in 0..i) for (kind in listOf(GuideGenre.SPORT, GuideGenre.FILM, GuideGenre.SERIES, GuideGenre.DOCUMENTARY)) {
            val l = List(i) { if (it < hits) kind else GuideGenre.MUSIC }
            add("ChannelKind", "ChannelKinds.fromGuide", listOf(l), ChannelKinds.fromGuide(l))
        }

        // ---- ChannelReach.kt
        for (l in listOf(Country.NETHERLANDS, Country.BELGIUM, Country.GERMANY, Country.UK, Country.FRANCE, Country.SPAIN, Country.ITALY, Country.TURKEY, Country.IRAN)) for (n in channelNames + listOf("npo1", "een", "zdf", "bbcone", "tf1", "antena3", "rai1", "atv", "dazn1", "tv8", "arte")) add("ChannelReach", "ChannelReach.rank", listOf(l, ChannelCopies.key(n)), ChannelReach.rank(l, ChannelCopies.key(n)))

        // ---- Copies.kt
        val heavy = EpisodeCopy(1, "a", "mkv", 18_586); val medium = EpisodeCopy(2, "b", "mkv", 7_984); val light = EpisodeCopy(3, "c", "mkv", 1_948)
        val unknown = EpisodeCopy(5, "e", "mp4", 0); val same = EpisodeCopy(4, "d", "mkv", 17_000); val big = EpisodeCopy(6, "f", null, 1_500_000_000)
        val all = listOf(heavy, medium, light, unknown, same, big)
        for (cur in all) for (triedSet in listOf(setOf(cur.id), setOf("a", "b"), setOf("a", "b", "c"), setOf<String>(), all.map { it.id }.toSet()))
            for (pool in listOf(all, listOf(heavy, light, medium), listOf(heavy, unknown), listOf(unknown, medium, light), listOf(heavy, same), listOf(cur))) {
                val r = Copies.lighter(pool, cur, triedSet)
                add("Copies", "Copies.lighter", listOf(pool.map { plain(it) }, plain(cur), triedSet), r?.let { plain(it) })
            }

        // ---- FileInfo.kt
        val fileInfos = listOf(
            """{"video":{"codec_name":"h264","width":1920,"height":800},"bitrate":"4521"}""",
            """{"video":{"codec_name":"hevc","width":"3840","height":"2160","color_transfer":"smpte2084"}}""",
            """{"video":{"codec_name":"hevc","codec_tag_string":"dvh1","width":3840,"height":2160}}""",
            """{"video":{"codec_name":"mpeg2video","width":720,"height":576}}""",
            """{"video":null}""", """{"video":[],"bitrate":"0"}""", """{}""", """{"video":{"codec_name":"png","width":3840,"height":2160},"bitrate":8200}""",
            """{"video":{"codec_name":"mjpeg","width":1000,"height":1500,"disposition":{"attached_pic":1}},"bitrate":8200}""",
            """{"video":{"codec_name":"hevc","width":1280,"height":720,"disposition":{"attached_pic":0},"color_transfer":"arib-std-b67"},"bitrate":"2.5"}""",
            """{"video":{"codec_name":"AV1","width":1920,"height":1080,"side_data_list":[{"side_data_type":"DOVI configuration record"}]},"bitrate":100}""",
            """{"video":{"codec_name":"vp9","width":7680,"height":4320},"bitrate":200000}""", """{"video":{"codec_name":"vp9","width":7680,"height":4320},"bitrate":200001}""",
            """{"video":{"codec_name":"wmv3","width":1199,"height":699},"bitrate":99}""", """{"video":{"codec_name":"avc1","width":0,"height":1000}}""", """{"video":{"codec_name":"h265","width":1800,"height":0}}""",
            """{"video":{"codec_name":"dvhe","width":3200}}""", """{"bitrate":"abc"}""", """{"bitrate":4550}""", """{"bitrate":4450}""", """{"bitrate":1005}""", """{"bitrate":"1e3"}""", """{"bitrate":"1,5"}""",
            """{"video":{"width":"1920.7","height":"1080","codec_tag_string":"DVA1"}}""", """{"video":{"codec_name":"hevc","color_transfer":"SMPTE2084","width":true,"height":"٣٨٤٠"}}""",
            """{"video":{"codec_name":"h264","width":3199,"height":1999}}""", """{"video":{"width":1,"height":1}}""", """{"video":{"codec_name":"h264","width":1920,"height":1080},"bitrate":8123}""",
            """{"video":{"codec_name":"h264","width":1920,"height":1080},"bitrate":8125}""", """{"video":{"codec_name":"h264","width":1920,"height":1080},"bitrate":12345}""",
            """{"video":{"codec_name":"h264","width":1920,"height":1080},"bitrate":150}""", """{"video":{"codec_name":"h264","width":1920,"height":1080},"bitrate":4294967296}""",
        )
        for (j in fileInfos) {
            @Suppress("UNCHECKED_CAST") val obj = parse(j) as Map<String, Any?>
            add("FileInfo", "FileInfo.of", listOf(obj), FileInfo.of(JsonObj(obj)))
        }
        add("FileInfo", "FileInfo.of", listOf(null), FileInfo.of(null as JsonObj?))
        for ((w, h) in listOf(0 to 0, 720 to 576, 1280 to 720, 1920 to 1080, 3840 to 2160, 1199 to 699, 1200 to 0, 0 to 700, 1800 to 0, 0 to 1000, 3200 to 0, 0 to 2000, 1 to 0, 0 to 1))
            add("FileInfo", "FileInfo.resolution", listOf(w, h), FileInfo(w, h, null, null, 0).resolution)

        // ---- FrameRate.kt
        val fpsValues = listOf(23.976f, 23.98f, 23.9f, 24f, 24.1f, 25f, 25.01f, 25.2f, 29.97f, 30f, 29.9f, 50f, 50.1f, 59.94f, 59.95f, 60f, 60.2f, 27f, 12.5f, 0f, -1f, 100f, 23.9f, 24.096f, 24.095f, 49.8f, 49.801f, 59.7f, 59.71f, 23.88f, 23.882f, 1000f, 29.88f, 29.9f, 30.12f, 30.121f)
        for (f in fpsValues) add("FrameRate", "FrameRates.snap", listOf(f), FrameRates.snap(f))
        val tvs = listOf(listOf(23.976f, 24f, 25f, 50f, 59.94f, 60f), listOf(60f), listOf(24f, 30f, 60f), listOf(50f, 60f), listOf(23.976f, 59.94f, 119.88f, 120f), emptyList(), listOf(25f, 50f, 100f))
        for (f in listOf(23.976f, 24f, 25f, 29.97f, 30f, 50f, 59.94f, 60f, 0f, -5f, 23.98f, 24.5f, 12f, 48f, 0.4f, 120f)) for (cur in listOf(24f, 50f, 60f, 59.94f, 23.976f, 120f)) for (tv in tvs)
            add("FrameRate", "FrameRates.refreshFor", listOf(f, cur, tv), FrameRates.refreshFor(f, cur, tv))
        val meterRuns = listOf(
            List(40) { it * 40_000L }, List(40) { it * 41_708L }, List(10) { it * 20_000L } + List(30) { 5_000_000L + 200_000L + it * 20_000L },
            List(40) { it * 33_367L }, List(40) { it * 16_683L }, List(40) { it * 40_000L } + listOf(2_000_000L), List(30) { it * 100_000L }, List(30) { it * 7_000L },
            List(60) { if (it % 7 == 6) it * 40_000L + 15_000L else it * 40_000L }, List(30) { 1_000L * (it % 3) }, listOf(0L, 0L, 40_000L), List(26) { 40_000L * it + (if (it > 20) 5L else 0L) },
            List(40) { it * 39_999L }, List(40) { it * 41_000L }, List(40) { it * 43_000L }, List(40) { it * 17_000L },
        )
        for (run in meterRuns) {
            val m = FrameRateMeter(); val out = run.map { m.add(it) }
            add("FrameRate", "FrameRateMeter.add", listOf(run), out)
            val m2 = FrameRateMeter(); val out2 = run.map { m2.add(it) }.also { m2.reset() } + run.map { m2.add(it) }
            add("FrameRate", "FrameRateMeter.add+reset+add", listOf(run), out2)
        }

        // ---- GuideGenre.kt
        for (c in guideCategories) {
            add("GuideGenre", "GuideGenre.of", listOf(c, null, null), GuideGenre.of(c))
            add("GuideGenre", "GuideGenre.of", listOf(c, "UEFA Champions League", "Arsenal - Real Madrid"), GuideGenre.of(c, "UEFA Champions League", "Arsenal - Real Madrid"))
            add("GuideGenre", "GuideGenre.of", listOf(c, "NOS Journaal", "plain"), GuideGenre.of(c, "NOS Journaal", "plain"))
        }
        for (t in guideTitles + titles + channelNames.take(40)) for (sub in listOf(null, "Arsenal - Real Madrid", "Etappe 3 - Deel 2", "x-y", "Ajax – PSV", "no dash")) {
            add("GuideGenre", "GuideGenre.of", listOf(listOf<String>(), t, sub), GuideGenre.of(emptyList(), t, sub))
            add("GuideGenre", "GuideGenre.of", listOf(listOf("Sport"), t, sub), GuideGenre.of(listOf("Sport"), t, sub))
        }
        for (n in allNames.take(150)) add("GuideGenre", "GuideGenre.of", listOf(listOf(n), null, null), GuideGenre.of(listOf(n)))
        for ((a, b) in listOf(0L to 0L, 1L to 1L, 6L to 2L, 8L to 7L, GuideGenre.FILM or GuideGenre.COMEDY to GuideGenre.COMEDY, (1L shl 24) to (1L shl 24), (1L shl 24) to (1L shl 23))) add("GuideGenre", "GuideGenre.any", listOf(a, b), GuideGenre.any(a, b))

        // ---- Json.kt
        val jsonSamples = listOf("\"abc\"", "\" abc \"", "\"\"", "\"  \"", "\"null\"", "\"NULL\"", "null", "true", "false", "0", "1", "-1", "2.5", "1e15", "1e14", "123456789012", "1.0E-5", "0.001", "0.0001", "12345678.9", "1e21", "1.5e300", "-0.0", "4.9e-324",
            "\"42\"", "\" 42 \"", "\"4.9\"", "\"-4.9\"", "\"abc1\"", "\"1,5\"", "\"1e3\"", "\"0x10\"", "\"+7\"", "\"٣\"", "\"1.5f\"", "\"2d\"", "\"NaN\"", "\"Infinity\"", "\"-Infinity\"", "\"9223372036854775807\"", "\"99999999999999999999\"", "\"2147483648\"", "\"4294967297\"", "3000000000", "1e19", "-1e19",
            "\"1\"", "\"true\"", "\"TRUE\"", "\"yes\"", "\"0\"", "[]", "[1,2]", "[\"\",\" \",\"x\"]", "[null,3,\"y \"]", "{}", "{\"a\":1}", "[[1]]", "\"\\u00a042\"", "\" \\t 7 \"", "\"7.\"", "\".5\"", "\"5.\"", "\"-.5\"", "\"+.5e1\"", "\"1e\"", "\"e1\"", "\"--1\"", "\"1__0\"")
        for (s in jsonSamples) {
            val v = parse("{\"k\":$s}")
            @Suppress("UNCHECKED_CAST") val o = JsonObj(v as Map<String, Any?>)
            for (fn in listOf("str", "long", "int", "double", "bool", "firstString")) add("Json", "JsonObj.$fn", listOf(v, "k"), when (fn) {
                "str" -> o.str("k"); "long" -> o.long("k"); "int" -> o.int("k"); "double" -> o.double("k"); "bool" -> o.bool("k"); else -> o.firstString("k") })
            add("Json", "JsonObj.obj", listOf(v, "k"), o.obj("k")?.map)
            add("Json", "JsonObj.list", listOf(v, "k"), o.list("k"))
            add("Json", "JsonObj.str(missing)", listOf(v, "other"), o.str("other"))
        }

        // ---- SportTitles.kt
        val sport = GuideGenre.SPORT or GuideGenre.FOOTBALL
        val descriptions = listOf(null, "", "Verslag van de wedstrijd AZ - SK Sturm Graz, gespeeld in de competitiefase van de UEFA Europa League.", "Verslag van de wedstrijd FC Ararat-Armenia - N.E.C., gespeeld in de competitiefase.",
            "Live de wedstrijd tussen Ajax tegen PSV in de Johan Cruijff ArenA.", "Hoogtepunten van de wedstrijden gespeeld in de UEFA Champions League.", "Met alle wedstrijden van de dag.", "Match between Chelsea vs Arsenal. In the Cup.",
            "Spiel zwischen Bayern gegen Dortmund am Samstag", "Het duel Feyenoord - Ajax (live)", "Wedstrijd A - B", "Maçı Galatasaray - Fenerbahçe, oynandı", "x".repeat(60) + " wedstrijd A - B.\n")
        val sportTitles = listOf("UEFA Europa League", "ATP Finals", "Studio Sport", "Tour de France", "Eredivisie", "Wie is de Mol?", "UEFA Champions League Hoogtepunten", "Superprestige Veldrijden", "Bundesliga Specials", "ESPN DOC",
            "NFL", "Live: WSL", "ESPN Live", "The Darts Show", "FIS Wereldbeker Langlaufen", "De sterkste man", "Premier League Magazine", "Süper Lig", "Copa del Rey", "Wimbledon Tennis Podcast", "Eerste Divisie")
        val subtitles = listOf(null, "", " ", "FC Ararat-Armenia - N.E.C", "AZ - SK Sturm Graz", "Sinner – Alcaraz", "Etappe 3 - Deel 2", "1 - 0", "Amsterdam - Parijs", "Ruddervoorde - Mannen", "Davos - Mannen en Vrouwen Teamsprint Vrije Stijl",
            "All Access - World Cup Glory!", "Finland - Iceman (2026)", "Bayern Unleashed - Records In Red", "Cor van der Hart - Mister Fortuna", "New England Patriots - Minnesota Vikings", "Chelsea v London City Lionesses", "PSV - Telstar Voorbeschouwing",
            "Ajax vs. PSV", "Ajax vs PSV", "Ajax V PSV", "Ajax — PSV", "Ajax-PSV", "A - B", "Ünal - Çağlar", "Ronde 3 - deel 2", "Day 1 - Day 2", "Real Madrid - FC Barcelona\n", "  Real  -  Barça  ", "UEFA Europa League", "Étoile - Östersund", "x ".repeat(30) + "- y")
        for (t in sportTitles) for (st in subtitles) for (g in listOf(sport, GuideGenre.SPORT, 0L)) for (cat in listOf(null, "Sport Voetbal", "Sport Documentaire", "Sport Magazine"))
            add("SportTitles", "SportTitles.of", listOf(t, st, g, null, cat), SportTitles.of(t, st, g, null, cat).toList())
        for (t in sportTitles) for (d in descriptions) for (cat in listOf(null, "Voetbal")) add("SportTitles", "SportTitles.of", listOf(t, null, sport, d, cat), SportTitles.of(t, null, sport, d, cat).toList())

        // ---- SubtitleCheck.kt, TrackList.kt
        val codes = listOf("nl", "NL", "nl-NL", "nl_BE", "nld", "dut", "eng", "en", "en-US", "ger", "deu", "de", "fre", "fr", "chi", "zh-Hans", "und", "mul", "zxx", "", " ", "x", "xx", "zz", "abcd", "english", "ces", "cze", "cs", "iw", "he", "in", "id", "ji", "yi", "tl", "fil", "nb", "no", "nn", "ar", "ara", "pt-BR", "por", "ja", "jpn", "ko", "kor", "tr", "tur", "ru", "rus", "pl", "sv", "swe", "da", "fi", "gr", "el", "gre", "ell", "ro", "rum", "ron", "hr", "bs", "sr", "mk", "mac", "ice", "is", "wel", "cy", "ab", "ak", "NLD", "Dut", "  nl  ", "-nl", "_nl")
        for (c in codes) add("SubtitleCheck", "SubtitleCheck.norm", listOf(c), SubtitleCheck.norm(c))
        add("SubtitleCheck", "SubtitleCheck.norm", listOf(null), SubtitleCheck.norm(null))
        fun t(lang: String?, name: String? = null, forced: Boolean = false) = TrackInfo(lang, name, forced)
        val trackSets = listOf(
            listOf(t("eng"), t("dut")), listOf(t("nld")), listOf(t("nl-NL")), emptyList(), listOf(t("eng"), t("ger"), t("fre")), listOf(t("eng"), t("dut", forced = true)), listOf(t("eng"), t(null)),
            listOf(t("und", "Nederlands")), listOf(t("eng"), t(null, "English")), listOf(t(null, "Deutsch")), listOf(t(null, "Français")), listOf(t(null, "Dutch")), listOf(t(null, "dutch")), listOf(t(null, "Nederlands")),
            listOf(t(null, "  ")), listOf(t(null, "Commentary")), listOf(t(null, "Español")), listOf(t(null, "Türkçe")), listOf(t("zxx", "Italiano")), listOf(t("mul", "Flemish")), listOf(t(null, "Norwegian")), listOf(t(null, "Chinese")),
            listOf(t(null, "Português")), listOf(t(null, "日本語")), listOf(t(null, "Русский")), listOf(t(null, "العربية")), listOf(t(null, "Polski")), listOf(t(null, "Greek")), listOf(t(null, "Ελληνικά")), listOf(t(null, "Latin")),
            listOf(t("eng", forced = true)), listOf(t("nl", forced = true), t("nl")),
        )
        for (ts in trackSets) for (w in listOf("nl", "nld", "en", "de", "und", "", "xx", "fr")) add("SubtitleCheck", "SubtitleCheck.fits", listOf(ts, w), SubtitleCheck.fits(ts, w))
        val audioSets = listOf(
            listOf(TrackInfo("ar", null), TrackInfo("en", "English [SDH]", hearingImpaired = true), TrackInfo("en", "English"), TrackInfo("de", null), TrackInfo("nl-NL", "Dutch (Forced)", forced = true), TrackInfo("nl", "Dutch"), TrackInfo("fr", null), TrackInfo(null, "Commentary")),
            listOf(TrackInfo("NL", null), TrackInfo("Nl-be", "x"), TrackInfo("en-US", null)), emptyList(), listOf(TrackInfo("", null), TrackInfo(null, null)),
        )
        for (ts in audioSets) for (pref in listOf(listOf("nl", "en"), listOf("ja"), emptyList(), listOf("en", "nl"), listOf("", "nl"))) {
            add("TrackList", "TrackList.order", listOf(ts, pref), TrackList.order(ts, pref))
            add("TrackList", "TrackList.folded", listOf(ts, pref), TrackList.folded(ts, pref))
            add("TrackList", "TrackList.folded", listOf(ts.take(6), pref), TrackList.folded(ts.take(6), pref))
            for (tr in ts) add("TrackList", "TrackList.wanted", listOf(tr, pref), TrackList.wanted(tr, pref))
        }
        for (n in listOf("English [SDH]", "English (CC)", "Dutch (Forced)", "Dutch", "HARD OF HEARING", "Doven", "Slechthorenden", "Forcé", "FORCÉ", "forcés", "forzados", "Foreign", "Hörgeschädigte", "Hörgeschädigten", "Deaf-cc", "cc", "occ", "Forced-Dutch", "forced_nl", null, "", "x forced", "forcéd", "Forcée"))
            { add("TrackList", "TrackList.hearingImpaired", listOf(n), TrackList.hearingImpaired(n)); add("TrackList", "TrackList.forced", listOf(n), TrackList.forced(n)) }
        val own = listOf(listOf("Dutch", "Nederlands", "nl", "nld", "dut"), listOf("Persian", "فارسی", "fa", "per", "fas"), emptyList())
        for (n in listOf(null, "", " ", "Nederlands", "DUTCH", "Dutch (Full)", "Dutch Commentary (Full)", "Nederlands (Belgium)", "Songs & Signs", "2", "Dutch 2", "nld - Subtitles", "www.example.com", "Dutch by subs.example.org",
            "Director's commentary with the whole cast and crew", "فارسی", "فارسی رسمی", "[Dutch] [Signs", "Dutch SRT", "Untertitel", "Averylongsinglewordthatneverstopsatall", "Dutch: Netflix", "Surround 5.1", "Dutch.", "—", "ＤＵＴＣＨ"))
            for (o in own) add("TrackList", "TrackList.extra", listOf(n, o), TrackList.extra(n, o))
        for (n in listOf("[door slams]", "- [MAN] Hello", "(SIGHS) No.", "♪♪", "<i>[music playing]</i>", "{\\an8}[wind]", "Hello", "", "♪ Happy birthday to you ♪", "He said (quietly) no", "(", "[1]", "[♪]", "[موسیقی]", "♫ ♪", "–(laughs)", "Hi\n[door slams]"))
            add("TrackList", "TrackList.soundLine", listOf(n), TrackList.soundLine(n))
        for (l in listOf(listOf("English", "English", "Dutch", "English"), emptyList(), listOf("a", "a 2", "a", "a"), listOf("", "")))
            add("TrackList", "TrackList.distinct", listOf(l), TrackList.distinct(l))

        // ---- SubtitleCues.kt
        val srts = listOf(
            "\uFEFF1\r\n00:00:01,000 --> 00:00:03,500\r\n<i>Hallo</i> daar\r\n{\\an8}<font color=\"#fff\">tweede</font> regel\r\n\r\n2\r\n00:00:05,000 --> 00:00:06,000\r\nNog een\r\n\r\nkapot blok zonder tijd\r\n\r\n3\r\n00:00:05,500 --> 00:00:07,000\r\nOverlapt\r\n",
            "", "\n\n\n", "1\n0:0:1,0 --> 0:0:2,0\nx\n", "1\n00:00:01.5 --> 00:00:02.25\nA\n\n2\n00:00:01,000 --> 00:00:00,500\nBackwards\n", "1\n00:00:01,000 --> 00:00:02,000\n\n\n2\n00:00:03,000 --> 00:00:04,000\n<b>Bold</b> <u>u</u> <I>X</I> <font>y</font>\n",
            "1\n00:00:02,000 --> 00:00:03,000\nLate\n\n2\n00:00:01,000 --> 00:00:02,000\nEarly\n", "1\n01:02:03,004 --> 01:02:04,005\nHour\n", "1\n00:00:01,12 --> 00:00:02,5\nShort fractions\n",
            "00:00:01,000 --> 00:00:02,000\nNo number\n", "1\n00:00:01,000 --> 00:00:02,000\nLine1\nLine2\n \nLine4\n", "1\n00:00:01,000 --> 00:00:02,000\n{\\pos(1,2)}Styled {\\i1}text{\\i0}\n", "1\r00:00:01,000 --> 00:00:02,000\rCR only\r\r2\r00:00:03,000 --> 00:00:04,000\rTwo\r",
            "1\n00:00:01,000-->00:00:02,000\nTight\n", "1\n٠٠:٠٠:٠١,٠٠٠ --> ٠٠:٠٠:٠٢,٠٠٠\nArabic digits\n", "1\n00:00:01,000 --> 00:00:02,000\nA < B > C\n", "1\n00:00:01,000 --> 00:00:02,000\n<a href=\"x\">link</a> &amp; more\n",
            "1\n00:00:01,000 --> 00:00:02,000\nx\n\u00a0\n2\n00:00:03,000 --> 00:00:04,000\ny\n", (1..12).joinToString("\n\n") { "$it\n00:00:${"%02d".format(it)},000 --> 00:00:${"%02d".format(it + 20)},000\nLine $it" },
        )
        val positions = listOf(0L, 500L, 1000L, 2000L, 2500L, 3500L, 5000L, 5200L, 5800L, 6500L, 9000L, 15_000L, 21_000L, 25_000L, 40_000L, 3_723_004L, -5L)
        for (s in srts) {
            val cues = SubtitleCues.parseSrt(s)
            add("SubtitleCues", "SubtitleCues.parseSrt", listOf(s), cues.cues)
            for (p in positions) for ((off, sc) in listOf(0L to 1.0, 2000L to 1.0, -1000L to 1.0, 0L to 25.0 / 24.0, 500L to 0.96, 0L to 0.0, 0L to 1.0e-9))
                add("SubtitleCues", "SubtitleCues.at", listOf(s, p, off, sc), cues.at(p, off, sc))
        }
        val fpsList = listOf(null, 0.0, -1.0, 23.5, 23.976, 24.0, 24.5, 24.9, 25.0, 25.5, 29.97, 30.0, 47.0, 48.0, 49.0, 50.0, 51.0, 59.94, 60.0)
        for (a in fpsList) for (b in fpsList) add("SubtitleCues", "SubtitleCues.scale", listOf(a, b), SubtitleCues.scale(a, b))

        // ---- SubtitlePick.kt
        fun cand(id: Long, fps: Double?, downloads: Int, trusted: Boolean = false, release: String = "", machine: Boolean = false, hi: Boolean = false, foreign: Boolean = false) =
            SubCandidate(id, "nl", release, fps, downloads, trusted, hi, machine, foreign)
        val pools = listOf(
            listOf(cand(1, 25.0, 5000), cand(2, 23.976, 900, release = "Film.2160p.WEB-DL"), cand(3, 23.976, 40), cand(4, 23.976, 99999, machine = true)),
            listOf(cand(3, 23.976, 12)), listOf(cand(5, 25.0, 0, trusted = true)), listOf(cand(6, 23.976, 0, trusted = true)), emptyList(),
            listOf(cand(1, null, 100), cand(2, null, 100, release = "Film UHD"), cand(3, 24.0, 100, hi = true), cand(4, 23.976, 100, foreign = true), cand(5, 25.0, 100, release = "Film 4K")),
            listOf(cand(1, 23.976, 49), cand(2, 23.976, 50), cand(3, 23.976, 51), cand(4, 24.0, 50, release = "movie.2160P"), cand(5, 23.976, 50, release = "movie 4k hdr")),
            listOf(cand(1, 30.0, 10, trusted = true), cand(2, 24.0, 10), cand(3, 24.0, 10)),
        )
        for (pool in pools) for (fps in listOf(null, 23.976, 24.0, 25.0, 0.0, 29.97)) for (q in listOf(null, "4K", "Dolby Vision", "8K", "1080p", "HEVC")) {
            add("SubtitlePick", "SubtitlePick.best", listOf(pool, fps, q), SubtitlePick.best(pool, fps, q)?.fileId)
            add("SubtitlePick", "SubtitlePick.good", listOf(pool, fps, q), SubtitlePick.good(pool, fps, q)?.fileId)
            add("SubtitlePick", "SubtitlePick.ranked", listOf(pool, fps, q), SubtitlePick.ranked(pool, fps, q).map { it.fileId })
        }
        for (a in fpsList) for (b in fpsList) add("SubtitlePick", "SubtitlePick.fpsFits", listOf(a, b), SubtitlePick.fpsFits(a, b))

        // ---- XmlTv.kt
        val stamps = listOf("20261122203000 +0100", "20261123203000 +0100", "20261123193000 +0000", "20261123193000", "20261123143000 -0500", "soon", "", "  20261123193000  ", "2026112319300", "20261123193000 +0530", "20261123193000 -0330", "20261123193000 +1800",
            "20261123193000 +01", "20261123193000 +0100 extra", "20261123193000 CET", "20261123193000+0100", "20261123193000  +0100", "20261123240000", "20261123240001", "20261123250000", "20261323193000", "20260023193000", "20260100193000", "20260132193000",
            "20260229120000", "20240229120000", "20260431120000", "20260631120000", "20261231235959 +0000", "20260101000000 +0000", "00010101000000", "00000101000000", "99991231235959", "20261123196000", "20261123190060", "20261123199999",
            "20261123193000 +0160", "２０２６１１２３１９３０００", "2026-11-23 19:30:00", "2026112319300a", "20260101000000 -1800", "19700101000000", "19691231235959", "20000229000000", "19000229000000", "21000229000000", "20260101000000 +0000\n")
        // An offset beyond +-18:00 makes Kotlin throw; the TypeScript reads such a time as UTC, so those are left out.
        for (s in stamps) runCatching { XmlTv.time(s) }.onSuccess { add("XmlTv", "XmlTv.time", listOf(s), it) }
        add("XmlTv", "XmlTv.time", listOf(null), XmlTv.time(null))
        val xmls = listOf(
            """<?xml version="1.0" encoding="UTF-8"?><tv><channel id="npo1.nl"><display-name>NPO 1</display-name></channel><programme start="20261123200000 +0100" stop="20261123203000 +0100" channel="npo1.nl"><title lang="nl">Journaal</title><title lang="en">News</title><desc>Het nieuws van &amp; vandaag.</desc></programme><programme start="20261123203000 +0100" stop="20261123213000 +0100" channel="other.de"><title>Tatort</title></programme><programme start="20261123213000 +0100" stop="20261123213000 +0100" channel="npo1.nl"><title>No length</title></programme><programme start="20261123220000 +0100" stop="20261123230000 +0100" channel="npo1.nl"><desc>No title</desc></programme></tv>""",
            """<?xml version="1.0" encoding="UTF-8"?>
<tv>
  <channel id="NPO.1.nl"><display-name lang="nl">NPO 1</display-name><display-name>NPO 1 HD</display-name><icon src="https://x/logo.png" /></channel>
  <programme start="20261209002500 +0000" stop="20261209011000 +0000" channel="NPO.1.nl">
    <title lang="nl">Pauw &amp; De Wit</title>
    <sub-title lang="nl">Aflevering 167</sub-title>
    <desc lang="nl">Talkshow over de actualiteit.</desc>
    <credits><actor>Jeroen Pauw</actor><director>X<icon src="https://x/person.jpg"/></director></credits>
    <date>2026</date>
    <category lang="nl">Talkshow</category><category>Talkshow</category><category>Nieuws</category>
    <icon src="https://x/p.jpg" />
    <episode-num system="onscreen">S2 E167</episode-num>
  </programme>
  <programme start="20261209011000 +0000" stop="20261209020000 +0000" channel="NPO.1.nl"><title>Nieuws</title><episode-num system="onscreen">E573486692</episode-num></programme>
  <programme start="20261209020000 +0000" stop="20261209030000 +0000" channel="NPO.1.nl"><title>Serie</title><episode-num system="xmltv_ns">1.4.</episode-num></programme>
  <programme start="20261209030000 +0000" stop="20261209040000 +0000" channel="NPO.1.nl"><title>Seriej</title><episode-num system="xmltv_ns">.5/10.0/1</episode-num><date>19990101</date><icon src="ftp://x"/><icon src="http://later"/></programme>
  <programme start="20261209040000 +0000" stop="20261209050000 +0000" channel="NPO.1.nl"><title>Ep</title><episode-num>E12/24</episode-num><episode-num>S1 E2</episode-num></programme>
  <programme start="20261209050000 +0000" stop="20261209060000 +0000" channel="NPO.1.nl"><title>Ep2</title><episode-num>s03e04</episode-num></programme>
  <programme start="20261209060000 +0000" stop="20261209070000 +0000" channel="NPO.1.nl"><title>Ep3</title><episode-num>S3</episode-num><date>x</date></programme>
</tv>""",
            """<tv><channel id="a"><display-name>A &lt;1&gt;</display-name></channel><programme start="20261101000000" stop="20261101010000" channel="a"><title><![CDATA[Rock & <Roll>]]></title><desc>caf&#233; &#x1F600; &apos;q&apos; &quot;z&quot; &unknown; end</desc><category>  </category><category>C1</category><category>C2</category><category>C3</category><category>C4</category><category>C5</category></programme></tv>""",
            """<tv><!-- a comment <programme> --><channel id="x" /><programme start="20261101000000" stop="20261101010000" channel="x"><title>  Spaced
   title  </title><sub-title>Sub</sub-title><sub-title>Second sub</sub-title><desc>${"long text ".repeat(100)}</desc></programme></tv>""",
            """<?xml version="1.0"?><!DOCTYPE tv SYSTEM "xmltv.dtd"><tv><programme channel="a" start="20261101000000" stop="20261101010000"><title>One</title></programme><programme channel=" " start="20261101000000" stop="20261101010000"><title>Blank channel</title></programme><programme channel="a" start="bad" stop="20261101010000"><title>Bad time</title></programme><programme channel="a" start="20261101020000" stop="20261101010000"><title>Backwards</title></programme></tv>""",
            """<tv><programme start='20261101000000' stop='20261101010000' channel='q'><title>Single quotes</title><desc>Tab	inside</desc></programme><programme start="20261101010000" stop="20261101020000" channel="q"><title>Résumé: Ünïcode — Тест 日本語 😀</title></programme></tv>""",
            """<tv><channel id="c1"><display-name>First</display-name><display-name>Second</display-name></channel><channel id="c2"></channel><programme start="20261101000000" stop="20261101010000" channel="c1"><title>x</title><title>y</title><desc>d1</desc><desc>d2</desc></programme></tv>""",
            "", "<tv></tv>", """<tv><programme start="20261101000000 +0100" stop="20261101010000 +0100" channel="z"><title>Z</title><icon src="https://img/1.jpg"/><icon src="https://img/2.jpg"/></programme></tv>""",
        )
        for (x in xmls) for (wanted in listOf<String?>(null, "npo1.nl", "a", "NPO.1.nl")) {
            val channels = ArrayList<List<Any?>>(); val progs = ArrayList<XmlTvProgramme>()
            runCatching { XmlTv.read(x.byteInputStream(), wanted = { wanted == null || it == wanted }, onChannel = { id, names -> channels += listOf(id, names) }) { progs += it } }
            add("XmlTv", "XmlTv.read", listOf(x, wanted), mapOf("channels" to channels, "programmes" to progs))
        }
    }
}
