package nl.boschtv.tv.data.sport

import kotlin.math.abs
import kotlin.math.roundToInt

/**
 * How a sport tile looks when the guide has no picture for it: the two clubs in their own colours, or the
 * sport's own design. Pure rules, the same in both apps; the drawing is in SportArt.
 */
object SportTile {
    /** Each sport by the words guides use for it, folded, the ones that hold another's word first ("american football"). */
    private val words: List<Pair<SportKind, Regex>> = listOf(
        SportKind.OTHER to "tafeltennis|table tennis|tischtennis|beach ?soccer|beach ?volley",
        SportKind.DARTS to "darts?|darten|pdc|dartspitze",
        SportKind.SNOOKER to "snooker|biljart(en)?|billard|billiards?|poolbiljart|bilardo|billar",
        SportKind.AMERICAN_FOOTBALL to "american football|nfl|super ?bowl|college football|futbol americano|football americain|amerikan futbolu",
        SportKind.RUGBY to "rugby|six nations|top 14",
        SportKind.BASKETBALL to "basketba(l|ll)|basket|basquet|baloncesto|basketbol|nba|euroleague|wnba",
        SportKind.ICE_HOCKEY to "ijshockey|ice hockey|eishockey|nhl|hockey sur glace|hockey sobre hielo|buz hokeyi",
        SportKind.HOCKEY to "hockey|hokey|feldhockey",
        SportKind.TENNIS to "tennis|tenis|atp|wta|wimbledon|roland garros",
        SportKind.GOLF to "golf|pga|ryder cup|masters tournament",
        SportKind.CYCLING to "wielrennen|wielersport|wielren|cycling|radsport|radfahren|cyclisme|ciclismo|bisiklet|veldrijden|cyclo ?cross|vtt|mountainbike|tour de france|giro d italia|vuelta",
        SportKind.FIGHTING to "boksen|boxing|boxen|boxe|boxeo|boks|ufc|mma|kickboksen|kickboxing|muay thai|glory|wrestling|worstelen|wwe|judo|vechtsport|martial arts|kampfsport",
        SportKind.WINTER to "schaatsen|skating|eisschnelllauf|patinage|ski|skien|alpineskien|skiing|slalom|vierschanzentournee|sci alpino|sci di fondo|salto con gli sci|esqui|biathlon|bobslee|bobsleigh|snowboard|wintersport|winter sports?|schansspringen|skispringen|ski jumping|langlaufen",
        SportKind.ATHLETICS to "atletiek|athletics|leichtathletik|athletisme|atletismo|atletizm|marathon",
        SportKind.MOTORSPORT to "motorsport|motorsports|autosport|motorracing|motor racing|formule [1234e]|formula [1234e]|formel [1234e]|formula one|f1|motogp|moto[23]|superbikes?|nascar|indycar|rally|rallye|ralis|wrc|wec|dtm|le mans|motociclismo|automobilismo|desporto motorizado|grand prix",
        SportKind.FOOTBALL to "voetbal|voetbalwedstrijd|football|soccer|fussball|futbol|futebol|futbal|calcio|champions league|europa league|conference league|nations league|eredivisie|eerste divisie|keuken kampioen|knvb beker|premier league|fa cup|carabao cup|efl|bundesliga|dfb pokal|la ?liga|copa del rey|serie a|coppa italia|ligue 1|super lig",
    ).map { (kind, any) -> kind to Regex("(^| )($any)( |$)") }

    /** Which sport a programme says it is, by its categories and else by its title; null when it doesn't say. */
    fun kindOf(categories: List<String>, title: String?, subtitle: String? = null): SportKind? =
        kindIn(Names.fold(categories.joinToString(" "))) ?: kindIn(Names.fold(listOfNotNull(title, subtitle).joinToString(" ")))

    private fun kindIn(text: String): SportKind? = if (text.isEmpty()) null else words.firstOrNull { it.second.containsMatchIn(text) }?.first

    /** Whether something else than motor racing is known to be on: [on] by the scoreboard, [now] by the guide. Not known: false. */
    fun otherSport(on: SportEvent?, now: nl.boschtv.tv.data.db.ProgrammeEntity?): Boolean {
        val kind = if (on != null) kindOf(on) else now?.let { kindOf(it.categories?.split('|').orEmpty(), it.title, it.subtitle) }
        return kind != null && kind != SportKind.MOTORSPORT
    }

    fun kindOf(e: SportEvent): SportKind = when (e.sport) {
        Sport.SOCCER -> SportKind.FOOTBALL
        Sport.F1 -> SportKind.MOTORSPORT
        Sport.TOURNAMENT -> e.tournament?.kind ?: SportKind.OTHER
        Sport.OTHER -> Leagues.other.firstOrNull { it.code == e.league }?.kind ?: SportKind.OTHER
    }

    /** Whether a programme that says it is [kind] can be [e]. Guides write "Football" for the NFL and "Hockey" for the NHL too. */
    fun fits(kind: SportKind?, e: SportEvent): Boolean = when (val own = kindOf(e)) {
        SportKind.AMERICAN_FOOTBALL -> kind == null || kind == own || kind == SportKind.FOOTBALL
        SportKind.ICE_HOCKEY -> kind == null || kind == own || kind == SportKind.HOCKEY
        else -> kind == null || kind == own
    }

    /** The two colours of a sport's own design, from the top left to the bottom right. */
    fun look(kind: SportKind): Pair<String, String> = when (kind) {
        SportKind.FOOTBALL -> "#1d5a3c" to "#0f2a2a"
        SportKind.MOTORSPORT -> "#1a2340" to "#34101c"
        SportKind.TENNIS -> "#4a5a1e" to "#15302a"
        // The green of Paddy Power, whose name the worlds carry.
        SportKind.DARTS -> "#0d5a41" to "#11202c"
        SportKind.SNOOKER -> "#14523f" to "#1c1a2c"
        SportKind.CYCLING -> "#6b5418" to "#1d2433"
        SportKind.GOLF -> "#2f5d34" to "#14262b"
        SportKind.BASKETBALL -> "#7a3f1c" to "#231a2c"
        SportKind.ICE_HOCKEY -> "#285573" to "#141c33"
        SportKind.HOCKEY -> "#1f4f6b" to "#12302a"
        SportKind.RUGBY -> "#3b4d24" to "#1a2030"
        SportKind.AMERICAN_FOOTBALL -> "#59351f" to "#17222f"
        SportKind.FIGHTING -> "#5c1f2b" to "#17161f"
        SportKind.WINTER -> "#3b6079" to "#182038"
        SportKind.ATHLETICS -> "#74402a" to "#1c2236"
        SportKind.OTHER -> "#2b3f63" to "#1b1836"
    }

    /**
     * The two halves of a match tile, home and away: each club's own colour, dark enough for a white score on
     * top. White, grey and black clubs have no colour to show, and two red clubs would be one red tile: then
     * the club's second colour, and else a calm blue.
     */
    fun colours(home: Team?, away: Team?): Pair<String, String> {
        val h = listOfNotNull(hsl(home?.color), hsl(home?.alternateColor)).firstOrNull(::usable)
        val a = listOfNotNull(hsl(away?.color), hsl(away?.alternateColor)).firstOrNull { usable(it) && (h == null || apart(h[0], it[0]) >= 0.07) }
        return (h?.let { hex(it[0], minOf(it[1], 0.8), 0.27) } ?: "#2b3350") to (a?.let { hex(it[0], minOf(it[1], 0.8), 0.24) } ?: "#1f2540")
    }

    /** [colour] as good as gone in the night blue of the app: the side that did not score. */
    fun faded(colour: String): String {
        val c = colour.removePrefix("#").toInt(16)
        fun mix(shift: Int, night: Int) = ((c shr shift and 0xff) * 0.35 + night * 0.65).roundToInt()
        return "#" + listOf(mix(16, 0x0a), mix(8, 0x0a), mix(0, 0x24)).joinToString("") { it.toString(16).padStart(2, '0') }
    }

    private fun usable(c: DoubleArray) = c[1] > 0.25 && c[2] < 0.93 && c[2] > 0.06

    /** How far two hues are from each other on the colour circle, 0 to 0.5. */
    private fun apart(a: Double, b: Double): Double = abs(a - b).let { minOf(it, 1 - it) }

    /** "e20520" as hue, saturation and lightness, each 0 to 1; null when it is no colour. */
    private fun hsl(hex: String?): DoubleArray? {
        val s = hex?.removePrefix("#") ?: return null
        if (!Regex("[0-9a-fA-F]{6}").matches(s)) return null
        val r = s.substring(0, 2).toInt(16) / 255.0
        val g = s.substring(2, 4).toInt(16) / 255.0
        val b = s.substring(4, 6).toInt(16) / 255.0
        val max = maxOf(r, g, b)
        val min = minOf(r, g, b)
        val l = (max + min) / 2
        val d = max - min
        if (d == 0.0) return doubleArrayOf(0.0, 0.0, l)
        val sat = if (l > 0.5) d / (2 - max - min) else d / (max + min)
        val hue = when (max) {
            r -> (g - b) / d + (if (g < b) 6 else 0)
            g -> (b - r) / d + 2
            else -> (r - g) / d + 4
        } / 6
        return doubleArrayOf(hue, sat, l)
    }

    private fun hex(h: Double, s: Double, l: Double): String {
        val q = if (l < 0.5) l * (1 + s) else l + s - l * s
        val p = 2 * l - q
        fun part(at: Double): String {
            val t = if (at < 0) at + 1 else if (at > 1) at - 1 else at
            val v = when {
                t < 1 / 6.0 -> p + (q - p) * 6 * t
                t < 1 / 2.0 -> q
                t < 2 / 3.0 -> p + (q - p) * (2 / 3.0 - t) * 6
                else -> p
            }
            return Math.round(v * 255).toString(16).padStart(2, '0')
        }
        return "#" + part(h + 1 / 3.0) + part(h) + part(h - 1 / 3.0)
    }
}
