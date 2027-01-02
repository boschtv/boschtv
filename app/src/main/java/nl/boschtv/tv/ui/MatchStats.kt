package nl.boschtv.tv.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.tv.material3.Text
import coil.compose.AsyncImage
import kotlinx.coroutines.delay
import nl.boschtv.tv.R
import nl.boschtv.tv.data.sport.EventState
import nl.boschtv.tv.data.sport.Football
import nl.boschtv.tv.data.sport.Form
import nl.boschtv.tv.data.sport.Game
import nl.boschtv.tv.data.sport.GameStats
import nl.boschtv.tv.data.sport.Goal
import nl.boschtv.tv.data.sport.Leagues
import nl.boschtv.tv.data.sport.LiveSport
import nl.boschtv.tv.data.sport.MatchStats
import nl.boschtv.tv.data.sport.Moment
import nl.boschtv.tv.data.sport.MomentKind
import nl.boschtv.tv.data.sport.Scores
import nl.boschtv.tv.data.sport.SideStats
import nl.boschtv.tv.data.sport.SportEvent
import nl.boschtv.tv.data.sport.SportKind
import nl.boschtv.tv.data.sport.SportTile
import nl.boschtv.tv.data.sport.Team
import nl.boschtv.tv.data.sport.Tries
import nl.boschtv.tv.player.LiveBadge
import nl.boschtv.tv.player.LiveRed
import nl.boschtv.tv.player.dayLabel

/**
 * One line of the numbers: the label, each side's value, and which part of both together is the home side's. [left] and
 * [right] are the lengths of the bars, 0 to 1: a percentage as it is, a count against the larger of the two.
 */
internal data class StatLine(val label: String, val home: String, val away: String, val homeShare: Float, val left: Float, val right: Float)

internal fun line(label: String, home: String, away: String, h: Double, a: Double, of: Double = maxOf(h, a)) =
    StatLine(label, home, away, if (h + a <= 0.0) 0.5f else (h / (h + a)).toFloat(), if (of <= 0.0) 0f else (h / of).toFloat(), if (of <= 0.0) 0f else (a / of).toFloat())

private fun count(label: String, x: Int?, y: Int?) = if (x == null && y == null) null else line(label, "${x ?: 0}", "${y ?: 0}", (x ?: 0).toDouble(), (y ?: 0).toDouble())

/** "28/41": how many worked and how many were tried, with the bars for what worked. */
private fun tries(label: String, x: Tries?, y: Tries?): StatLine? {
    if (x == null && y == null) return null
    val (h, a) = (x ?: Tries(0, 0)) to (y ?: Tries(0, 0))
    return line(label, "${h.good}/${h.all}", "${a.good}/${a.all}", h.good.toDouble(), a.good.toDouble())
}

private fun possession(h: SideStats, a: SideStats, label: String): StatLine? =
    // In the first minute ESPN says 0 and 0: no number yet, not "0% - 100%".
    if ((h.possession ?: 0.0) + (a.possession ?: 0.0) <= 0.0) null
    // Rounded so the two add up to 100 (63.5 / 36.5 is 64% / 36%, not 64% / 37%).
    else Math.round(h.possession ?: (100 - (a.possession ?: 50.0))).toInt().coerceIn(0, 100).let { hp ->
        line(label, "$hp%", "${100 - hp}%", h.possession ?: 0.0, a.possession ?: 0.0, 100.0)
    }

/** The lines worth showing first: those ESPN has a number for on at least one side. */
internal fun statLines(h: SideStats, a: SideStats, labels: (Int) -> String): List<StatLine> = listOfNotNull(
    possession(h, a, labels(R.string.stat_possession)),
    count(labels(R.string.stat_shots), h.shots, a.shots),
    count(labels(R.string.stat_on_target), h.onTarget, a.onTarget),
    count(labels(R.string.stat_corners), h.corners, a.corners),
    count(labels(R.string.stat_fouls), h.fouls, a.fouls),
    count(labels(R.string.stat_yellow), h.yellowCards, a.yellowCards),
)

/** Numbers that belong together, under a heading; [note] says how a pair of them reads. */
internal data class StatGroup(val title: String?, val lines: List<StatLine>, val note: String? = null)

/** All the numbers there are, by what they say: the ball, the attack, the passing, the defence and the cards. */
internal fun statGroups(h: SideStats, a: SideStats, labels: (Int) -> String): List<StatGroup> {
    fun n(label: Int, x: Int?, y: Int?) = count(labels(label), x, y)
    fun t(label: Int, x: Tries?, y: Tries?) = tries(labels(label), x, y)
    val accuracy = if (h.passes?.percent == null && a.passes?.percent == null) null else ((h.passes?.percent ?: 0) to (a.passes?.percent ?: 0)).let { (x, y) ->
        line(labels(R.string.stat_accuracy), "$x%", "$y%", x.toDouble(), y.toDouble(), 100.0)
    }
    val reds = if ((h.redCards ?: 0) + (a.redCards ?: 0) > 0) n(R.string.stat_red, h.redCards, a.redCards) else null
    val pairs = listOfNotNull(t(R.string.stat_crosses, h.crosses, a.crosses), t(R.string.stat_long_balls, h.longBalls, a.longBalls))
    return listOf(
        StatGroup(null, listOfNotNull(possession(h, a, labels(R.string.stat_possession)))),
        StatGroup(labels(R.string.group_attack), listOfNotNull(n(R.string.stat_shots, h.shots, a.shots), n(R.string.stat_on_target, h.onTarget, a.onTarget),
            n(R.string.stat_blocked, h.blocked, a.blocked), n(R.string.stat_corners, h.corners, a.corners), n(R.string.stat_offsides, h.offsides, a.offsides))),
        StatGroup(labels(R.string.group_passing), listOfNotNull(n(R.string.stat_passes, h.passes?.all, a.passes?.all), accuracy) + pairs, if (pairs.isEmpty()) null else labels(R.string.numbers_arrived)),
        StatGroup(labels(R.string.group_defence), listOfNotNull(n(R.string.stat_tackles, h.tackles?.all, a.tackles?.all), n(R.string.stat_interceptions, h.interceptions, a.interceptions),
            n(R.string.stat_clearances, h.clearances, a.clearances), n(R.string.stat_saves, h.saves, a.saves))),
        StatGroup(labels(R.string.group_discipline), listOfNotNull(n(R.string.stat_fouls, h.fouls, a.fouls), n(R.string.stat_yellow, h.yellowCards, a.yellowCards), reds)),
    ).filter { it.lines.isNotEmpty() }
}

/** "⚽ 23' Pavlidis", "🟨 41' Tchouaméni": a goal or a card in the list to watch again. */
internal fun momentText(m: Moment): String = when (m.kind) {
    MomentKind.GOAL -> "⚽ " + goalText(Goal(m.minute, m.player, m.home, m.penalty, m.ownGoal))
    MomentKind.YELLOW -> "🟨 " + listOf(m.minute, m.player).filter { it.isNotBlank() }.joinToString(" ")
    MomentKind.RED -> "🟥 " + listOf(m.minute, m.player).filter { it.isNotBlank() }.joinToString(" ")
}

/** "23' Pavlidis (pen.)": a goal as the panel and the Live TV page write it. */
internal fun goalText(g: Goal): String = buildString {
    append(g.minute.ifBlank { "" }); if (isNotEmpty()) append(' ')
    append(g.scorer.ifBlank { "?" })
    if (g.penalty) append(" (P)")
    if (g.ownGoal) append(" (OG)")
}

/** The two sides of a football match in every number and drawing of its panel: the home side warm, the away side cool. */
internal val HomeBar = Color(0xFFF0584D)
internal val AwayBar = Color(0xFF6E7DF5)
internal val CardYellow = Color(0xFFF2C230)

private enum class MatchTab { OVERVIEW, NUMBERS, SHOTS, LINE_UPS }

/**
 * A match with its numbers. Football: the score large at the top, and under it who was on top when, all the numbers, where the shots came
 * from and who plays. Kept up to date while it is open: ESPN's summary is cached for a minute. [solid]: over a page full
 * of words. [replay]: a goal or a card can be watched again on this channel.
 */
@Composable
fun MatchPanel(match: LiveSport.Match, solid: Boolean = false, replay: ((Moment) -> Unit)? = null) {
    val kind = Leagues.of(match.event.league)?.kind
    if (kind != null && Game.has(kind)) GamePanel(match, kind, solid) else FootballPanel(match, solid, replay)
}

@Composable
private fun FootballPanel(match: LiveSport.Match, solid: Boolean, replay: ((Moment) -> Unit)?) {
    val c = rememberContainer()
    var m by remember(match.event.id) { mutableStateOf(match) }
    var stats by remember(match.event.id) { mutableStateOf<MatchStats?>(null) }
    var places by remember(match.event.id) { mutableStateOf<Pair<Int?, Int?>>(null to null) }
    var loaded by remember(match.event.id) { mutableStateOf(false) }
    LaunchedEffect(match.event.id) {
        while (true) {
            m = c.sport.fresh(m)
            c.sport.stats(m)?.let { stats = it }
            loaded = true
            if (m.event.state == EventState.DONE) break
            delay(30_000)
        }
    }
    LaunchedEffect(match.event.id) {
        val rows = Leagues.of(match.event.league)?.let { c.sport.tables(it) }.orEmpty().flatMap { it.rows }
        fun place(t: Team?) = rows.firstOrNull { it.teamId.isNotEmpty() && it.teamId == t?.id }?.rank
        places = place(match.event.home) to place(match.event.away)
    }
    val e = m.event
    val s = stats
    val shown = scoreShown(e)
    val groups = remember(s) { s?.let { statGroups(it.home, it.away) { id -> Texts.get(id) } }.orEmpty() }
    val tabs = buildList {
        add(MatchTab.OVERVIEW to stringResource(R.string.match_overview))
        if (shown && groups.isNotEmpty()) add(MatchTab.NUMBERS to stringResource(R.string.match_numbers))
        if (shown && s != null && s.shots.isNotEmpty()) add(MatchTab.SHOTS to stringResource(R.string.stat_shots))
        if (s != null && (s.homeLineUp ?: s.awayLineUp) != null) add(MatchTab.LINE_UPS to stringResource(R.string.lineups))
    }
    var wanted by remember(match.event.id) { mutableStateOf(MatchTab.OVERVIEW) }
    val tab = tabs.firstOrNull { it.first == wanted }?.first ?: MatchTab.OVERVIEW
    MatchFrame(m, shown, solid, tabs, tab, { wanted = it }, arrived = listOf(s != null, shown && s != null && s.shots.isNotEmpty()), ownKeys = tab == MatchTab.LINE_UPS,
        foot = when {
            e.state == EventState.LIVE -> R.string.stats_source
            tab == MatchTab.SHOTS -> R.string.shots_espn
            else -> R.string.numbers_espn
        }) {
        when (tab) {
            MatchTab.OVERVIEW -> overview(e, s, shown, loaded, if (shown || e.state == EventState.PRE) places else null to null, replay)
            MatchTab.NUMBERS -> numbers(groups)
            MatchTab.SHOTS -> if (s != null) {
                item { ShotMap(e, s) }
                item { ShotKey() }
                val most = Football.shooters(s)
                if (most.isNotEmpty()) {
                    item { MatchSection(stringResource(R.string.shots_most)) }
                    for (p in most) item { ShooterLine(p) }
                }
            }
            MatchTab.LINE_UPS -> if (s != null) lineUps(e, s.homeLineUp, s.awayLineUp, shown)
        }
    }
}

private enum class GameTab { OVERVIEW, NUMBERS, PLAYERS, LINE_UPS }

/** A basketball, American football, ice hockey or rugby game: who was likely to win when, all the numbers, every player. */
@Composable
private fun GamePanel(match: LiveSport.Match, kind: SportKind, solid: Boolean) {
    val c = rememberContainer()
    var m by remember(match.event.id) { mutableStateOf(match) }
    var stats by remember(match.event.id) { mutableStateOf<GameStats?>(null) }
    var loaded by remember(match.event.id) { mutableStateOf(false) }
    LaunchedEffect(match.event.id) {
        while (true) {
            m = c.sport.fresh(m)
            c.sport.game(m)?.let { stats = it }
            loaded = true
            if (m.event.state == EventState.DONE) break
            delay(30_000)
        }
    }
    val e = m.event
    val shown = scoreShown(e)
    val s = stats
    // What there is to tell of the game itself; not before it began, and not while results are hidden.
    val told = s?.takeIf { shown && e.state != EventState.PRE }
    val groups = remember(s) { s?.let { gameGroups(it) { id -> Texts.get(id) } }.orEmpty() }
    val tabs = buildList {
        add(GameTab.OVERVIEW to stringResource(R.string.match_overview))
        if (told != null && groups.isNotEmpty()) add(GameTab.NUMBERS to stringResource(R.string.match_numbers))
        if (told != null && (told.home.tables + told.away.tables).isNotEmpty()) add(GameTab.PLAYERS to stringResource(R.string.game_players))
        if ((s?.home?.lineUp ?: s?.away?.lineUp) != null) add(GameTab.LINE_UPS to stringResource(R.string.lineups))
    }
    var wanted by remember(match.event.id) { mutableStateOf(GameTab.OVERVIEW) }
    val tab = tabs.firstOrNull { it.first == wanted }?.first ?: GameTab.OVERVIEW
    MatchFrame(m, shown, solid, tabs, tab, { wanted = it }, arrived = listOf(s != null, told != null && told.chance.size > 1), ownKeys = tab == GameTab.LINE_UPS,
        foot = if (e.state == EventState.LIVE) R.string.stats_source else R.string.numbers_espn) {
        when (tab) {
            GameTab.NUMBERS -> numbers(groups)
            GameTab.PLAYERS -> if (told != null) players(e, told)
            GameTab.LINE_UPS -> lineUps(e, s?.home?.lineUp, s?.away?.lineUp, shown, rugby = true)
            GameTab.OVERVIEW -> {
                if (told != null) game(e, told)
                val form = s != null && (s.home.form + s.away.form).isNotEmpty()
                if (form) item(key = "form") { FormLine(s?.home?.form.orEmpty(), s?.away?.form.orEmpty(), null to null) }
                // How many they won and lost says who won this one too.
                if (shown && (s?.home?.record ?: s?.away?.record) != null) item(key = "record") { Records(kind, s?.home?.record, s?.away?.record) }
                else if (shown && told == null && !form) item(key = "none") { NoStats(loaded) }
            }
        }
    }
}

/**
 * The panel every match has: its header, the tabs, and under them [content], which Down and Up read. The first of [tabs]
 * has the large header and the switch for results. [arrived] changes with everything that comes in later, above what is
 * there already. [ownKeys]: what is under the tabs takes the remote itself.
 */
@Composable
private fun <T> MatchFrame(m: LiveSport.Match, shown: Boolean, solid: Boolean, tabs: List<Pair<T, String>>, tab: T, onTab: (T) -> Unit, arrived: List<Boolean>, ownKeys: Boolean, foot: Int, content: LazyListScope.() -> Unit) {
    val e = m.event
    val first = tab == tabs.first().first
    val hiding by Scores.hide.collectAsState()
    val chip = remember { FocusRequester() }
    var onTabs by remember { mutableStateOf(false) }
    LaunchedEffect(e.id) { delay(80); runCatching { chip.requestFocus() } }
    val list = remember(tab) { LazyListState() }
    // What comes in later lands above what is there already, and a list stays with the line it was on: back to the top.
    LaunchedEffect(arrived) { list.scrollToItem(0) }
    Column(Modifier.floatingPanel(460.dp, solid).fillMaxHeight().readsOn(list, rest = { ownKeys }) { onTabs || ownKeys }) {
        MatchHeader(m, shown, big = first)
        PanelTabs(tabs, tab, chip, { onTabs = it }, onTab)
        LazyColumn(Modifier.fillMaxWidth().weight(1f), state = list, contentPadding = PaddingValues(bottom = 10.dp)) {
            if (first && hiding && e.state != EventState.PRE) item(key = "results") {
                Box(Modifier.padding(horizontal = 10.dp).padding(top = 8.dp)) {
                    ChoiceRow(stringResource(R.string.scores_show), false, { Scores.toggle(e) }, icon = Sym.Trophy.vector(), toggle = shown,
                        detail = if (shown) null else stringResource(R.string.results_hidden))
                }
            }
            content()
        }
        PanelFoot(stringResource(foot))
    }
}

private fun LazyListScope.numbers(groups: List<StatGroup>) {
    for (g in groups) {
        item { if (g.title != null) MatchSection(g.title, g.note) else Spacer(Modifier.height(8.dp)) }
        for (l in g.lines) item { NumberLine(l) }
    }
}

@Composable
private fun NoStats(loaded: Boolean, text: Int = R.string.no_stats_yet) =
    Text(if (loaded) stringResource(text) else "…", style = small(13), color = Ink.Muted, modifier = Modifier.padding(horizontal = MatchSide, vertical = 12.dp))

private fun LazyListScope.overview(e: SportEvent, s: MatchStats?, shown: Boolean, loaded: Boolean, places: Pair<Int?, Int?>, replay: ((Moment) -> Unit)?) {
    val lines = if (shown && s != null) statLines(s.home, s.away) { Texts.get(it) }.take(3) else emptyList()
    val form = s != null && (s.homeForm.isNotEmpty() || s.awayForm.isNotEmpty())
    if (shown && s != null) {
        if (s.shots.isNotEmpty()) item(key = "top") {
            MatchSection(stringResource(if (e.state == EventState.LIVE) R.string.match_on_top_live else R.string.match_on_top), stringResource(R.string.match_on_top_note))
            OnTopChart(s)
        }
        // Newest first: the goal just scored is the one to see again.
        val again = if (replay != null && s.moments.any { it.at != null }) s.moments.reversed() else emptyList()
        if (again.isNotEmpty()) {
            item(key = "again") { MatchSection(stringResource(R.string.match_moments)) }
            for (mo in again) item {
                val team = if (mo.home) e.home else e.away
                Box(Modifier.padding(horizontal = 10.dp)) {
                    ChoiceRow(momentText(mo), false, { if (mo.at != null) replay?.invoke(mo) }, detail = team?.shortName ?: team?.name, icon = Sym.Replay.vector(), opens = mo.at != null)
                }
            }
        } else if (s.goals.isNotEmpty() || s.redCards.isNotEmpty()) item(key = "events") {
            Row(Modifier.fillMaxWidth().padding(start = MatchSide, end = MatchSide, top = 9.dp, bottom = 2.dp), horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                Events(s, home = true, Modifier.weight(1f))
                Events(s, home = false, Modifier.weight(1f))
            }
        }
        if (lines.isNotEmpty()) {
            item(key = "three") { MatchSection(stringResource(R.string.match_three)) }
            for (l in lines) item { NumberLine(l) }
        }
    }
    val placed = places.first != null || places.second != null
    if (form || placed) item(key = "form") { FormLine(s?.homeForm.orEmpty(), s?.awayForm.orEmpty(), places) }
    val waiting = e.state == EventState.PRE && (s?.homeLineUp ?: s?.awayLineUp) == null
    if (shown && lines.isEmpty() || waiting) item(key = "none") { NoStats(loaded, if (waiting) R.string.line_ups_later else R.string.no_stats_yet) }
}

@Composable
private fun NumberLine(l: StatLine) = DuelLine(l.label, l.home, l.away, l.left, l.right, HomeBar, AwayBar)

/** "3rd", where the club stands in its league. */
@Composable
private fun Place(rank: Int?, modifier: Modifier) {
    if (rank != null) Text(ordinal(rank), style = small(13, FontWeight.SemiBold), color = Ink.Text, maxLines = 1, modifier = modifier)
}

/** Both sides' last matches, and their [places] in the table where those are known. */
@Composable
private fun FormLine(home: List<Form>, away: List<Form>, places: Pair<Int?, Int?>) {
    val placed = places.first != null || places.second != null
    Column {
        MatchSection(stringResource(if (placed) R.string.match_place_form else R.string.match_last_five))
        Row(Modifier.fillMaxWidth().height(26.dp).padding(horizontal = MatchSide), verticalAlignment = Alignment.CenterVertically) {
            Place(places.first, Modifier.padding(end = 9.dp))
            FormChips(home)
            Spacer(Modifier.weight(1f))
            FormChips(away)
            Place(places.second, Modifier.padding(start = 9.dp))
        }
    }
}

/** The matches before this one, the last one at the right. */
@Composable
private fun FormChips(form: List<Form>) {
    Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        for (f in form) Box(Modifier.size(19.dp).clip(CircleShape).background(when (f) { Form.WON -> Color(0xFF2E8B62); Form.DRAWN -> Color(0xFF3D4266); Form.LOST -> Color(0xFF8E3040) }), contentAlignment = Alignment.Center) {
            Text(stringResource(when (f) { Form.WON -> R.string.form_won; Form.DRAWN -> R.string.form_drawn; Form.LOST -> R.string.form_lost }), style = small(10, FontWeight.Bold), color = Ink.Text, maxLines = 1)
        }
    }
}

/* The header. */

/** Each club's half in its own colour with the score between them; [big] on the first tab, one line on the others. */
@Composable
private fun MatchHeader(m: LiveSport.Match, shown: Boolean, big: Boolean) {
    val e = m.event
    val (left, right) = remember(e.home, e.away) { SportTile.colours(e.home, e.away).let { (h, a) -> colourOf(h) to colourOf(a) } }
    val day = dayLabel(e.start).trim().ifEmpty { stringResource(R.string.today) }
    val below = when (e.state) { EventState.LIVE -> e.clock; EventState.DONE -> stringResource(R.string.match_done); EventState.PRE -> day }
    Box(Modifier.fillMaxWidth().height(if (big) 128.dp else 56.dp).clipToBounds().drawBehind {
        drawRect(left)
        drawPath(Path().apply { moveTo(size.width * 0.535f, 0f); lineTo(size.width, 0f); lineTo(size.width, size.height); lineTo(size.width * 0.465f, size.height); close() }, right)
    }) {
        if (big) {
            for ((team, atLeft) in listOf(e.home to true, e.away to false)) {
                team?.let { FaintCrest(it, Modifier.align(if (atLeft) Alignment.CenterStart else Alignment.CenterEnd).offset(x = if (atLeft) (-62).dp else 62.dp)) }
                Column(Modifier.align(if (atLeft) Alignment.CenterStart else Alignment.CenterEnd).width(148.dp).padding(horizontal = 8.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Crest56(team)
                    Text(team?.shortName ?: team?.name.orEmpty(), style = small(13, FontWeight.SemiBold), color = Ink.Text, textAlign = TextAlign.Center, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
            VersusMiddle(
                above = {
                    if (e.state == EventState.LIVE) LiveBadge()
                    else Text(if (e.state == EventState.PRE) e.leagueName else "${e.leagueName} · $day", style = small(11), color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis, textAlign = TextAlign.Center)
                },
                score = scoreLine(m), big = shown || e.state == EventState.PRE, below = listOf(below))
        } else Row(Modifier.fillMaxSize().padding(horizontal = 20.dp), verticalAlignment = Alignment.CenterVertically) {
            AsyncImage(e.home?.logo, null, contentScale = ContentScale.Fit, modifier = Modifier.size(26.dp))
            Text(e.home?.shortName.orEmpty(), style = small(13, FontWeight.SemiBold), color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f).padding(start = 9.dp))
            Column(Modifier.width(110.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                Text(scoreLine(m), style = small(23, FontWeight.Bold), color = Ink.Text, maxLines = 1)
                Text(below, style = small(10, FontWeight.Medium), color = Ink.Text, maxLines = 1)
            }
            Text(e.away?.shortName.orEmpty(), style = small(13, FontWeight.SemiBold), color = Ink.Text, textAlign = TextAlign.End, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f).padding(end = 9.dp))
            AsyncImage(e.away?.logo, null, contentScale = ContentScale.Fit, modifier = Modifier.size(26.dp))
        }
    }
}

@Composable
private fun Crest56(t: Team?) {
    Box(Modifier.size(56.dp), contentAlignment = Alignment.Center) {
        if (t?.logo != null) AsyncImage(t.logo, null, contentScale = ContentScale.Fit, modifier = Modifier.fillMaxSize())
        else Text(t?.abbreviation.orEmpty(), style = small(20, FontWeight.Bold), color = Ink.Text, maxLines = 1)
    }
}

/** One side's goals and red cards, in the order they happened. */
@Composable
private fun Events(s: MatchStats, home: Boolean, modifier: Modifier) {
    Column(modifier, horizontalAlignment = if (home) Alignment.Start else Alignment.End, verticalArrangement = Arrangement.spacedBy(2.dp)) {
        s.goals.filter { it.home == home }.forEach { g ->
            Text("⚽ " + goalText(g), style = small(12), color = Ink.Soft, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        s.redCards.filter { it.home == home }.forEach { r ->
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Box(Modifier.size(8.dp, 11.dp).clip(RoundedCornerShape(2.dp)).background(LiveRed))
                Text(listOf(r.minute, r.player).filter { it.isNotBlank() }.joinToString(" "), style = small(12), color = Ink.Soft, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
    }
}
