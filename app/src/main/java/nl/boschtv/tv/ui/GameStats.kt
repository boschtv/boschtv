package nl.boschtv.tv.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.tv.material3.Text
import coil.compose.AsyncImage
import nl.boschtv.tv.R
import nl.boschtv.tv.data.sport.BestPair
import nl.boschtv.tv.data.sport.Chance
import nl.boschtv.tv.data.sport.GameScore
import nl.boschtv.tv.data.sport.GameSide
import nl.boschtv.tv.data.sport.GameStats
import nl.boschtv.tv.data.sport.PlayerRow
import nl.boschtv.tv.data.sport.PlayerTable
import nl.boschtv.tv.data.sport.Scored
import nl.boschtv.tv.data.sport.SportEvent
import nl.boschtv.tv.data.sport.SportKind
import nl.boschtv.tv.data.sport.Team
import kotlin.math.roundToInt

/*
 * What the panel of a basketball, American football, ice hockey or rugby game shows: who was likely to win when, the
 * best players, the score by period, all the numbers and every player.
 */

private val PAIR = Regex("(\\d+)[-/](\\d+)")
private val CLOCK = Regex("(\\d+):(\\d+)")
private val NUMBER = Regex("^[+-]?\\d*\\.?\\d+")

/** "10-17" or "20/31": how many worked and how many were tried. */
private fun pair(text: String?): Pair<Int, Int>? = PAIR.matchEntire(text.orEmpty())?.destructured?.let { (x, y) -> x.toInt() to y.toInt() }

/** "39:10" as minutes, or the number there is. */
private fun amount(text: String): Double = CLOCK.matchEntire(text)?.destructured?.let { (m, s) -> m.toInt() + s.toInt() / 60.0 }
    ?: NUMBER.find(text)?.value?.toDoubleOrNull() ?: 0.0

/** All the numbers there are of [g], by what they say. */
internal fun gameGroups(g: GameStats, labels: (Int) -> String): List<StatGroup> {
    fun plain(label: Int, name: String): StatLine? {
        val h = g.home.numbers[name] ?: return null
        val a = g.away.numbers[name] ?: return null
        return line(labels(label), h, a, amount(h), amount(a))
    }
    fun of(label: Int, h: Pair<Int, Int>?, a: Pair<Int, Int>?): StatLine? {
        if (h == null || a == null || h.second + a.second == 0) return null
        fun part(x: Pair<Int, Int>) = if (x.second == 0) 0.0 else x.first.toDouble() / x.second
        return line(labels(label), "${h.first}/${h.second}", "${a.first}/${a.second}", part(h), part(a), 1.0)
    }
    fun tried(label: Int, name: String) = of(label, pair(g.home.numbers[name]), pair(g.away.numbers[name]))
    fun both(side: GameSide, one: String, two: String) = pair("${side.numbers[one]}/${side.numbers[two]}")
    // ESPN counts the sacks a side suffered: those are the other side's.
    fun sacks(): StatLine? {
        val h = pair(g.home.numbers["sacksYardsLost"]) ?: return null
        val a = pair(g.away.numbers["sacksYardsLost"]) ?: return null
        return line(labels(R.string.game_sacks), "${a.first}", "${h.first}", a.first.toDouble(), h.first.toDouble())
    }
    fun penalties(): StatLine? {
        val h = pair(g.home.numbers["totalPenaltiesYards"]) ?: return null
        val a = pair(g.away.numbers["totalPenaltiesYards"]) ?: return null
        return line(labels(R.string.game_penalty_yards), "${h.second}", "${a.second}", h.second.toDouble(), a.second.toDouble())
    }
    /** "0.440" is 44 per cent. */
    fun percent(label: Int, name: String): StatLine? {
        val h = (amount(g.home.numbers[name] ?: return null) * 100).roundToInt()
        val a = (amount(g.away.numbers[name] ?: return null) * 100).roundToInt()
        return line(labels(label), "$h%", "$a%", h.toDouble(), a.toDouble(), 100.0)
    }
    fun group(title: Int, vararg lines: StatLine?, note: Int? = null) = StatGroup(labels(title), lines.filterNotNull(), note?.let(labels))
    return when (g.kind) {
        SportKind.RUGBY -> listOf(
            group(R.string.rugby_scores, plain(R.string.game_tries, "tries"), plain(R.string.game_conversions, "conversionGoals"), plain(R.string.game_penalty_goals, "penaltyGoals")),
            group(R.string.group_attack,
                percent(R.string.stat_possession, "possession"),
                percent(R.string.game_territory, "territory"),
                plain(R.string.game_metres, "metres"),
                plain(R.string.game_carries, "runs"),
                plain(R.string.game_clean_breaks, "cleanBreaks"),
                plain(R.string.game_defenders_beaten, "defendersBeaten"),
                plain(R.string.stat_passes, "passes"),
                plain(R.string.game_offloads, "offload")),
            group(R.string.group_defence, plain(R.string.stat_tackles, "tackles"), plain(R.string.game_missed_tackles, "missedTackles"), plain(R.string.game_turnovers, "turnoversConceded")),
            group(R.string.game_set_pieces,
                of(R.string.game_scrums, both(g.home, "scrumsWon", "scrumsTotal"), both(g.away, "scrumsWon", "scrumsTotal")),
                of(R.string.game_lineouts, both(g.home, "lineoutsWon", "totalLineouts"), both(g.away, "lineoutsWon", "totalLineouts")), note = R.string.game_won_of),
            group(R.string.group_discipline, plain(R.string.game_penalties_conceded, "penaltiesConceded"), plain(R.string.stat_yellow, "yellowCards"), plain(R.string.alerts_red_cards, "redCards")),
        )
        SportKind.BASKETBALL -> listOf(
            group(R.string.game_shooting,
                tried(R.string.game_field_goals, "fieldGoalsMade-fieldGoalsAttempted"),
                tried(R.string.game_threes, "threePointFieldGoalsMade-threePointFieldGoalsAttempted"),
                tried(R.string.game_free_throws, "freeThrowsMade-freeThrowsAttempted"), note = R.string.game_made),
            group(R.string.game_points, plain(R.string.game_in_paint, "pointsInPaint"), plain(R.string.game_fast_break, "fastBreakPoints"), plain(R.string.game_largest_lead, "largestLead")),
            group(R.string.game_play,
                plain(R.string.game_rebounds, "totalRebounds"),
                plain(R.string.game_offensive_rebounds, "offensiveRebounds"),
                plain(R.string.game_assists, "assists"),
                plain(R.string.game_steals, "steals"),
                plain(R.string.game_blocks, "blocks"),
                plain(R.string.game_turnovers, "totalTurnovers"),
                plain(R.string.stat_fouls, "fouls")),
        )
        SportKind.AMERICAN_FOOTBALL -> listOf(
            group(R.string.game_yards,
                plain(R.string.game_total_yards, "totalYards"),
                plain(R.string.game_passing_yards, "netPassingYards"),
                plain(R.string.game_rushing_yards, "rushingYards"),
                plain(R.string.game_yards_per_play, "yardsPerPlay")),
            group(R.string.game_downs,
                plain(R.string.game_first_downs, "firstDowns"),
                tried(R.string.game_third_downs, "thirdDownEff"),
                tried(R.string.game_fourth_downs, "fourthDownEff"),
                tried(R.string.game_red_zone, "redZoneAttempts"), note = R.string.game_made),
            group(R.string.game_play, plain(R.string.game_ball_time, "possessionTime"), plain(R.string.game_turnovers, "turnovers"), sacks(), penalties()),
        )
        else -> listOf(
            group(R.string.group_attack,
                plain(R.string.stat_shots, "shotsTotal"),
                of(R.string.game_power_play, both(g.home, "powerPlayGoals", "powerPlayOpportunities"), both(g.away, "powerPlayGoals", "powerPlayOpportunities")),
                plain(R.string.game_faceoffs, "faceoffsWon")),
            group(R.string.game_play,
                plain(R.string.game_hits, "hits"),
                plain(R.string.game_blocked, "blockedShots"),
                plain(R.string.game_takeaways, "takeaways"),
                plain(R.string.game_giveaways, "giveaways"),
                plain(R.string.game_penalty_minutes, "penaltyMinutes")),
        )
    }.filter { it.lines.isNotEmpty() }
}

/** "Q3" or "2", and what comes after the normal periods: "OT", "2OT" and the shoot-out of ice hockey. */
internal fun periodName(kind: SportKind, n: Int, quarter: (Int) -> String = { Texts.get(R.string.game_quarter, it) }): String {
    if (kind == SportKind.RUGBY) return "$n"
    val normal = if (kind == SportKind.ICE_HOCKEY) 3 else 4
    return when {
        n <= normal -> if (normal == 3) "$n" else quarter(n)
        normal == 3 && n == 5 -> "SO"
        n == normal + 1 -> "OT"
        else -> "${n - normal}OT"
    }
}

/** How many periods the drawing and the table have room for: the normal ones, and overtime once it is there. */
private fun periodsOf(g: GameStats): Int = maxOf(when (g.kind) { SportKind.RUGBY -> 2; SportKind.ICE_HOCKEY -> 3; else -> 4 }, g.home.periods.size, g.away.periods.size)

private val BEST = mapOf(
    "points" to R.string.game_points,
    "rebounds" to R.string.game_rebounds,
    "assists" to R.string.game_assists,
    "passingYards" to R.string.game_passing_yards,
    "rushingYards" to R.string.game_rushing_yards,
    "receivingYards" to R.string.game_receiving_yards,
    "saves" to R.string.stat_saves,
)

private val TABLE = mapOf(
    "passing" to R.string.group_passing,
    "rushing" to R.string.game_rushing,
    "receiving" to R.string.game_receiving,
    "defending" to R.string.group_defence,
    "skaters" to R.string.game_skaters,
    "goalies" to R.string.game_goalies,
)

private val SCORED = mapOf(
    Scored.TRY to R.string.rugby_try,
    Scored.CONVERTED_TRY to R.string.rugby_converted,
    Scored.PENALTY_TRY to R.string.rugby_penalty_try,
    Scored.CONVERSION to R.string.rugby_conversion,
    Scored.PENALTY to R.string.rugby_penalty,
    Scored.DROP_GOAL to R.string.rugby_drop_goal,
)

private fun nameOf(team: Team?): String = team?.shortName ?: team?.name.orEmpty()

/** What the first tab shows under the switch for results. Only called with the score in sight. */
internal fun LazyListScope.game(e: SportEvent, g: GameStats) {
    if (g.chance.size > 1) item(key = "chance") {
        MatchSection(stringResource(R.string.game_chance), stringResource(R.string.game_chance_note))
        ChanceChart(e, g)
    }
    if (g.best.isNotEmpty()) item(key = "best") { MatchSection(stringResource(R.string.game_best)) }
    for (b in g.best) item(key = "best-${b.what}") { BestLine(b) }
    if (g.home.periods.isNotEmpty()) item(key = "periods") { Periods(e, g) }
    if (g.scores.isNotEmpty()) item(key = "scores") { MatchSection(stringResource(when (g.kind) { SportKind.RUGBY -> R.string.rugby_scores; SportKind.ICE_HOCKEY -> R.string.game_goals; else -> R.string.game_scores })) }
    g.scores.forEachIndexed { i, s -> item(key = "score$i") { ScoreLine(e, g, s) } }
}

/** The players of both sides, the home side's first. */
internal fun LazyListScope.players(e: SportEvent, g: GameStats) {
    for ((side, club) in listOf(g.home to e.home, g.away to e.away)) for (table in side.tables) {
        item { PlayerHead(TABLE[table.what]?.let { "${nameOf(club)} · ${stringResource(it)}" } ?: nameOf(club), table) }
        for (row in table.rows) item { PlayerLine(row, table.columns) }
    }
}

/** How wide the line of a [ChanceChart] is, in dp; the names stand to its right. */
private const val PLOT = 374f
private const val MID = 41f
private const val HIGH = 34f

/** The chance each side had to win all through the game: above the middle the home side's, under it the away side's. */
@Composable
private fun ChanceChart(e: SportEvent, g: GameStats) {
    val measure = rememberTextMeasurer()
    val name = small(11, FontWeight.SemiBold).copy(color = Ink.Text)
    val tiny = small(10).copy(color = Ink.Muted)
    val periods = periodsOf(g)
    Canvas(Modifier.padding(horizontal = MatchSide).padding(top = 2.dp).fillMaxWidth().height(94.dp)) {
        val u = size.width / 412f // one unit of the drawing, a dp
        val mid = MID * u
        fun x(c: Chance) = (c.at.coerceAtMost(periods.toDouble()) / periods).toFloat() * PLOT * u
        fun y(c: Chance) = (MID - (c.home - 0.5).toFloat() * 2 * HIGH) * u
        for (n in 1 until periods) (n * PLOT / periods * u).let { drawLine(Color.White.copy(alpha = 0.12f), Offset(it, 4 * u), Offset(it, 78 * u), 1 * u) }
        val trend = Path().apply { g.chance.forEachIndexed { i, c -> if (i == 0) moveTo(x(c), y(c)) else lineTo(x(c), y(c)) } }
        val under = Path().apply { addPath(trend); lineTo(x(g.chance.last()), mid); lineTo(x(g.chance.first()), mid); close() }
        for ((color, from) in listOf(HomeBar to 0f, AwayBar to mid)) clipRect(0f, from, (PLOT + 4) * u, from + mid) {
            drawPath(under, color.copy(alpha = 0.24f))
            drawPath(trend, color, style = Stroke(2 * u, join = StrokeJoin.Round))
        }
        drawLine(Color.White.copy(alpha = 0.28f), Offset(0f, mid), Offset(PLOT * u, mid), 1 * u)
        fun words(text: String, style: TextStyle, middle: Float, x: (Int) -> Float) =
            measure.measure(text, style, maxLines = 1).let { drawText(it, topLeft = Offset(x(it.size.width), middle * u - it.size.height / 2)) }
        words(e.home?.abbreviation.orEmpty(), name, 10f) { size.width - it }
        words("50%", tiny, MID) { size.width - it }
        words(e.away?.abbreviation.orEmpty(), name, 72f) { size.width - it }
        for (n in 1..periods) words(periodName(g.kind, n), tiny, 87.5f) { (n - 0.5f) / periods * PLOT * u - it / 2 }
    }
}

/** A thin line under a player, for the photo to stand on. */
private fun Modifier.stands() = drawBehind {
    val side = MatchSide.toPx()
    drawRect(Color.White.copy(alpha = 0.08f), Offset(side, size.height - 1.dp.toPx()), Size(size.width - 2 * side, 1.dp.toPx()))
}

/** Each side's best at one thing, with what it is between them and the better of the two in white. */
@Composable
private fun BestLine(b: BestPair) {
    val h = amount(b.home?.value ?: "0")
    val a = amount(b.away?.value ?: "0")
    @Composable fun RowScope.Name(text: String?, align: TextAlign) =
        Text(text.orEmpty(), style = small(12), color = Ink.Soft, textAlign = align, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f).padding(horizontal = 8.dp))
    @Composable fun Value(text: String?, top: Boolean, align: TextAlign) =
        Text(text ?: "–", style = small(17, if (top) FontWeight.Bold else FontWeight.Normal), color = if (top) Ink.Text else Ink.Soft, textAlign = align, maxLines = 1, modifier = Modifier.width(36.dp))
    Row(Modifier.fillMaxWidth().height(36.dp).stands().padding(start = MatchSide, end = MatchSide, top = 6.dp), verticalAlignment = Alignment.CenterVertically) {
        Photo(b.home?.photo)
        Name(b.home?.name, TextAlign.Start)
        Value(b.home?.value, h >= a, TextAlign.End)
        Text(BEST[b.what]?.let { stringResource(it) }.orEmpty(), style = small(12), color = Ink.Muted, textAlign = TextAlign.Center, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.width(104.dp))
        Value(b.away?.value, a >= h, TextAlign.Start)
        Name(b.away?.name, TextAlign.End)
        Photo(b.away?.photo)
    }
}

/** A player cut out of his photo, standing on the line under him. */
@Composable
private fun Photo(url: String?) = AsyncImage(url, null, contentScale = ContentScale.Fit, modifier = Modifier.size(42.dp, 30.dp))

/** How many each side won and lost this season. */
@Composable
internal fun Records(kind: SportKind, home: String?, away: String?) {
    MatchSection(stringResource(R.string.game_record), stringResource(if (kind == SportKind.ICE_HOCKEY) R.string.game_record_hockey else R.string.game_record_note))
    Row(Modifier.fillMaxWidth().height(26.dp).padding(horizontal = MatchSide), verticalAlignment = Alignment.CenterVertically) {
        for (it in listOf(home, away)) {
            Text(it.orEmpty().replace("-", " – "), style = small(15, FontWeight.SemiBold), color = Ink.Text, maxLines = 1)
            if (it === home) Spacer(Modifier.weight(1f))
        }
    }
}

/** The points of both sides in every period, those of the side that won it in white. */
@Composable
private fun Periods(e: SportEvent, g: GameStats) {
    val count = periodsOf(g)
    Row(Modifier.fillMaxWidth().height(30.dp).padding(start = MatchSide, end = MatchSide, top = 6.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(stringResource(when (g.kind) { SportKind.RUGBY -> R.string.game_by_half; SportKind.ICE_HOCKEY -> R.string.game_by_period; else -> R.string.game_by_quarter }).uppercase(), style = small(10, FontWeight.SemiBold).copy(letterSpacing = 1.2.sp),
            color = Ink.Muted, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.width(132.dp))
        for (n in 1..count) Text(periodName(g.kind, n), style = small(10), color = Ink.Muted, textAlign = TextAlign.Center, maxLines = 1, modifier = Modifier.weight(1f))
    }
    for ((team, mine, other) in listOf(Triple(e.home, g.home.periods, g.away.periods), Triple(e.away, g.away.periods, g.home.periods)))
        Row(Modifier.fillMaxWidth().height(21.dp).padding(horizontal = MatchSide), verticalAlignment = Alignment.CenterVertically) {
            Text(nameOf(team), style = small(13), color = Ink.Soft, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.width(132.dp))
            for (i in 0 until count) {
                val won = mine.getOrNull(i)?.let { it > (other.getOrNull(i) ?: 0) } == true
                Text(mine.getOrNull(i)?.toString() ?: "–", style = small(13, if (won) FontWeight.Bold else FontWeight.Normal), color = if (won) Ink.Text else Ink.Muted,
                    textAlign = TextAlign.Center, maxLines = 1, modifier = Modifier.weight(1f))
            }
        }
}

/** When a goal or touchdown came, whose it was and what it made the score. */
@Composable
private fun ScoreLine(e: SportEvent, g: GameStats, s: GameScore) {
    Row(Modifier.fillMaxWidth().height(22.dp).padding(horizontal = MatchSide), verticalAlignment = Alignment.CenterVertically) {
        Text(if (s.what == null) "${periodName(g.kind, s.period)} · ${s.clock}" else s.clock, style = small(12), color = Ink.Muted, maxLines = 1, modifier = Modifier.width(70.dp))
        Text((if (s.home) e.home else e.away)?.abbreviation.orEmpty(), style = small(12, FontWeight.SemiBold), color = Ink.Text, maxLines = 1, modifier = Modifier.width(36.dp))
        Text(listOfNotNull(s.player.ifEmpty { null }, s.what?.let { stringResource(SCORED.getValue(it)) }).joinToString(" · "), style = small(12), color = Ink.Soft, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
        Text("${s.homeScore} – ${s.awayScore}", style = small(12, FontWeight.SemiBold), color = Ink.Text, maxLines = 1, modifier = Modifier.padding(start = 8.dp))
    }
}

/** Minutes and seconds take more room than a count does. */
private fun columnWidth(name: String?) = if (name == "TOI") 50.dp else 40.dp

@Composable
private fun PlayerHead(text: String, table: PlayerTable) {
    Row(Modifier.fillMaxWidth().height(30.dp).padding(start = MatchSide, end = MatchSide, top = 6.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(text.uppercase(), style = small(10, FontWeight.SemiBold).copy(letterSpacing = 1.2.sp), color = Ink.Muted, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
        for (c in table.columns) Text(c, style = small(10), color = Ink.Muted, textAlign = TextAlign.End, maxLines = 1, modifier = Modifier.width(columnWidth(c)))
    }
}

@Composable
private fun PlayerLine(row: PlayerRow, columns: List<String>) {
    Row(Modifier.fillMaxWidth().height(32.dp).stands().padding(start = MatchSide, end = MatchSide, top = 2.dp), verticalAlignment = Alignment.CenterVertically) {
        Photo(row.photo)
        Text(row.number.orEmpty(), style = small(12), color = Ink.Muted, textAlign = TextAlign.Center, maxLines = 1, modifier = Modifier.width(24.dp))
        Text(row.name, style = small(12), color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f).padding(start = 4.dp))
        row.values.forEachIndexed { i, v -> Text(v, style = small(12), color = Ink.Soft, textAlign = TextAlign.End, maxLines = 1, modifier = Modifier.width(columnWidth(columns.getOrNull(i)))) }
    }
}
