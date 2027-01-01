package nl.boschtv.tv.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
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
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.BiasAlignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.tv.material3.ClickableSurfaceDefaults
import androidx.tv.material3.Surface
import androidx.tv.material3.Text
import coil.compose.AsyncImage
import kotlinx.coroutines.delay
import nl.boschtv.tv.R
import nl.boschtv.tv.data.sport.Bout
import nl.boschtv.tv.data.sport.DartsParser
import nl.boschtv.tv.data.sport.EventState
import nl.boschtv.tv.data.sport.Face
import nl.boschtv.tv.data.sport.LiveSport
import nl.boschtv.tv.data.sport.Run
import nl.boschtv.tv.data.sport.Session
import nl.boschtv.tv.data.sport.Side
import nl.boschtv.tv.data.sport.Stage
import nl.boschtv.tv.data.sport.Tournament
import nl.boschtv.tv.player.LiveBadge
import nl.boschtv.tv.player.dayTime
import nl.boschtv.tv.player.hm
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/** The two sides of a darts match, everywhere in its panel. */
private val ONE = Color(0xFFE0823D)
private val TWO = Color(0xFF5B9BFF)

private enum class DartsTab { CHANNELS, OVERVIEW, SETS, DRAW, AVERAGES }

/**
 * A darts tournament: one match large at the top, and under it how both got there, the sets, the draw and the best
 * averages. Another match, from the draw or a list, takes its place there. From the tile ([channels]) the first tab has
 * the channels it is on. Everything that gives a result away stays hidden until you ask for it.
 */
@Composable
fun DartsPanel(match: LiveSport.Match, t: Tournament, session: Session?, channels: Boolean, onPick: (LiveSport.Version) -> Unit) {
    val c = rememberContainer()
    val versions = if (channels) match.versions else emptyList()
    var shown by remember { mutableStateOf(false) }
    // The match picked by who play it: read again every minute, it is another object each time.
    var picked by remember { mutableStateOf<Set<String>?>(null) }
    val all = t.bracket + t.sessions.flatMap { it.bouts }
    val bout = picked?.let { names -> all.firstOrNull { b -> b.sides.map { it.name }.toSet() == names } } ?: t.opening(session)
    val result = shown && bout != null && bout.state != EventState.PRE && bout.one?.score != null && bout.two?.score != null

    val tabs = buildList {
        if (versions.isNotEmpty()) add(DartsTab.CHANNELS to stringResource(R.string.channels))
        if (t.known) {
            add(DartsTab.OVERVIEW to stringResource(R.string.match_overview))
            if (result && bout!!.one!!.parts.isNotEmpty()) add(DartsTab.SETS to stringResource(R.string.darts_sets))
            add(DartsTab.DRAW to stringResource(R.string.darts_draw))
            if (t.averages.isNotEmpty()) add(DartsTab.AVERAGES to stringResource(R.string.darts_averages))
        }
    }
    var wanted by remember { mutableStateOf(if (versions.isNotEmpty()) DartsTab.CHANNELS else DartsTab.OVERVIEW) }
    val tab = tabs.firstOrNull { it.first == wanted }?.first ?: if (wanted == DartsTab.SETS) DartsTab.OVERVIEW else tabs.firstOrNull()?.first ?: DartsTab.OVERVIEW
    val first = remember { FocusRequester() }
    val chip = remember { FocusRequester() }
    LaunchedEffect(Unit) { delay(80); runCatching { (if (versions.isNotEmpty()) first else chip).requestFocus() } }
    // Back to the tabs after something that changes what is under them.
    var again by remember { mutableIntStateOf(0) }

    val photos = (bout?.sides.orEmpty() + if (shown) t.bracket.flatMap { it.sides } else emptyList()).map { it.name }.distinct()
    var faces by remember { mutableStateOf(emptyMap<String, Face>()) }
    LaunchedEffect(photos, t) { faces = faces + c.sport.faces(photos) }

    val list = remember(tab, picked, shown) { LazyListState() }
    LaunchedEffect(again) { if (again > 0) { delay(40); runCatching { chip.requestFocus() }; list.scrollToItem(0) } }
    var onSwitch by remember { mutableStateOf(false) }
    fun open(b: Bout) { picked = b.sides.map { it.name }.toSet(); wanted = DartsTab.OVERVIEW; again++ }
    val switch: LazyListScope.() -> Unit = {
        item(key = "results") {
            Box(Modifier.padding(horizontal = 12.dp).padding(top = 8.dp)) {
                ChoiceRow(stringResource(R.string.results_show), false, { shown = !shown; if (tab != DartsTab.CHANNELS) again++ },
                    Modifier.onFocusChanged { onSwitch = it.hasFocus }, icon = Sym.Trophy.vector(), toggle = shown, detail = if (shown) null else stringResource(R.string.results_hidden))
            }
        }
    }

    Column(Modifier.floatingPanel(460.dp).fillMaxHeight().readsOn(list) { onSwitch && tab != DartsTab.CHANNELS && tab != DartsTab.DRAW }) {
        if (tab == DartsTab.DRAW || tab == DartsTab.AVERAGES || bout == null) SlimHeader(match, t) else MatchHeader(t, bout, result, shown, faces)
        if (tabs.size > 1) PanelTabs(tabs, tab, chip) { wanted = it }
        LazyColumn(Modifier.fillMaxWidth().weight(1f), state = list, contentPadding = PaddingValues(bottom = 10.dp, top = if (tabs.size > 1) 0.dp else 10.dp)) {
            when (tab) {
                DartsTab.CHANNELS -> {
                    versions.forEachIndexed { i, v ->
                        item(key = "v/${v.channel.family}") {
                            Box(Modifier.padding(horizontal = 12.dp).padding(top = if (i == 0) 8.dp else 2.dp)) {
                                ChoiceRow(v.name, false, { onPick(v) }, if (i == 0) Modifier.focusRequester(first) else Modifier, icon = Sym.PlayArrow.vector(), opens = true,
                                    detail = listOfNotNull(languageName(v.language)?.trim('(', ')'), "${hm(v.start)} – ${hm(v.stop)}").joinToString(" · "))
                            }
                        }
                    }
                    if (t.known) switch()
                    session(t, session, shown, ::open)
                }
                DartsTab.OVERVIEW -> when {
                    !shown -> { switch(); session(t, session, false, ::open) }
                    else -> { overview(t, bout, result, session, ::open); switch() }
                }
                DartsTab.SETS -> { sets(bout!!); switch() }
                DartsTab.DRAW -> if (shown) { draw(t, session, faces, ::open); switch() } else { switch(); session(t, session, false, ::open) }
                DartsTab.AVERAGES -> {
                    if (shown) {
                        val averages = t.averages.take(16)
                        item { MatchSection(stringResource(R.string.tournament_averages), stringResource(R.string.darts_three)) }
                        for ((i, p) in averages.withIndex()) item { Box(Modifier.padding(horizontal = 10.dp)) { AverageLine(i + 1, p.name, p.average, averages.first().average) } }
                    }
                    switch()
                }
            }
        }
        if (t.known) PanelFoot(footer(t, when (tab) {
            DartsTab.DRAW -> if (shown) t.bracket.flatMap { it.sides } else emptyList()
            DartsTab.AVERAGES -> emptyList()
            else -> bout?.sides.orEmpty()
        }.mapNotNull { faces[it.name] }))
    }
}

/** "Updated 13:54 · Wikipedia, CC BY-SA 4.0 · Photos: Oche180 (CC BY 4.0)": only of the photos on screen. */
@Composable
private fun footer(t: Tournament, faces: List<Face>): String = listOfNotNull(
    t.updated?.let { stringResource(R.string.updated_at, dayTime(it)) },
    t.credit,
    faces.map { "${it.by} (${it.licence})" }.distinct().takeIf { it.isNotEmpty() }?.let { stringResource(R.string.photos_by, it.joinToString(", ")) },
).joinToString(" · ")

/** What is played in this session and who meet after it. */
private fun LazyListScope.session(t: Tournament, s: Session?, shown: Boolean, onOpen: (Bout) -> Unit) {
    val bouts = s?.bouts.orEmpty().sortedBy { b -> if (b.state == EventState.LIVE) 0 else if (b.state == EventState.PRE) 1 else 2 }
    if (bouts.isNotEmpty()) {
        item { MatchSection(stringResource(R.string.tournament_session)) }
        cards { bouts(bouts, shown, false, s, t, onOpen) }
    }
    val ahead = t.sessions.filter { it.start > (s?.start ?: 0) }.flatMap { it.bouts }.filter { it.sides.size == 2 }
    if (ahead.isNotEmpty()) {
        item { MatchSection(stringResource(R.string.tournament_ahead)) }
        for (b in ahead.take(8)) item { Box(Modifier.padding(horizontal = 10.dp)) { BoutLine(b, t) } }
    }
}

/** Lines that fill a whole panel elsewhere, here with the margin of a match panel and a little room between them. */
private fun LazyListScope.cards(what: LazyListScope.() -> Unit) {
    val outer = this
    object : LazyListScope by outer {
        override fun item(key: Any?, contentType: Any?, content: @Composable androidx.compose.foundation.lazy.LazyItemScope.() -> Unit) =
            outer.item(key, contentType) { val scope = this; Box(Modifier.padding(horizontal = MatchSide, vertical = 3.dp)) { scope.content() } }
    }.what()
}

/* The header. */

@Composable
private fun SlimHeader(match: LiveSport.Match, t: Tournament) {
    Column(Modifier.fillMaxWidth().height(56.dp).background(HeaderGreen).padding(horizontal = MatchSide), verticalArrangement = Arrangement.Center) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            if (match.event.state == EventState.LIVE) LiveBadge()
            Text(t.name, style = small(14, FontWeight.SemiBold), color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        Text(listOfNotNull(t.place, t.sessions.lastOrNull()?.start?.let { stringResource(R.string.until_day, dayOf(it)) }).joinToString(" · "), style = small(11), color = Ink.Soft, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

/** As the tile of the tournament, [nl.boschtv.tv.data.sport.SportTile.look]. */
private val HeaderGreen = Brush.linearGradient(listOf(Color(0xFF0D5A41), Color(0xFF11202C)))

private fun dayOf(ms: Long): String = DateTimeFormatter.ofPattern("d MMM", AppLanguage.locale).format(Instant.ofEpochMilli(ms).atZone(ZoneId.systemDefault()))

@Composable
private fun MatchHeader(t: Tournament, b: Bout, result: Boolean, shown: Boolean, faces: Map<String, Face>) {
    val one = b.one ?: return
    val two = b.two ?: return
    Box(Modifier.fillMaxWidth().height(136.dp).background(HeaderGreen)) {
        HeaderSide(one, faces[one.name], false, result && two.winner, t)
        HeaderSide(two, faces[two.name], true, result && one.winner, t)
        val of = stringResource(R.string.best_of_sets, 2 * DartsParser.toWin(b.stage, b.round) - 1)
        VersusMiddle(
            above = { if (b.state == EventState.LIVE) LiveBadge() else Text(t.name, style = small(11), color = Ink.Soft, maxLines = 1, overflow = TextOverflow.Ellipsis) },
            score = if (result) "${one.score} – ${two.score}" else stringResource(R.string.versus), big = result,
            below = listOfNotNull("${stageOne(b)} · $of", when {
                // A score that people type in during the match: as of when.
                result && b.state == EventState.LIVE -> t.updated?.let { stringResource(R.string.updated_at, dayTime(it)) }
                b.state == EventState.PRE && b.start > 0 -> if (b.id.startsWith("draw.")) dayOf(b.start) else startText(t, b, full = true)
                b.state == EventState.DONE && !shown -> stringResource(R.string.race_done)
                else -> null
            }))
    }
}

/** A player at their side of the header: the photo fades out to the middle, the name over its dark foot. */
@Composable
private fun BoxScope.HeaderSide(s: Side, face: Face?, right: Boolean, lost: Boolean, t: Tournament) {
    val fade = if (right) listOf(Color.Black, Color.Transparent) .asReversed() else listOf(Color.Black, Color.Transparent)
    Box(Modifier.align(if (right) Alignment.CenterEnd else Alignment.CenterStart).width(138.dp).fillMaxHeight()
        .graphicsLayer { compositingStrategy = CompositingStrategy.Offscreen; alpha = if (lost) 0.6f else 1f }
        .drawWithContent {
            drawContent()
            val (from, to) = if (right) 0.02f to 0.48f else 0.52f to 0.98f
            drawRect(Brush.horizontalGradient(fade, startX = size.width * from, endX = size.width * to), blendMode = BlendMode.DstIn)
        }) {
        if (face != null) AsyncImage(face.url, s.name, contentScale = ContentScale.Crop, alignment = BiasAlignment(0f, -0.76f), modifier = Modifier.fillMaxSize())
        else Text(initials(s.name), style = small(52, FontWeight.Bold), color = Color.White.copy(alpha = 0.16f), maxLines = 1, modifier = Modifier.align(Alignment.Center).padding(bottom = 18.dp))
        Box(Modifier.fillMaxSize().background(Brush.verticalGradient(0.54f to Color.Transparent, 1f to Color(0xE0100A1A))))
    }
    Column(Modifier.align(if (right) Alignment.BottomEnd else Alignment.BottomStart).padding(horizontal = 16.dp, vertical = 10.dp).width(150.dp), horizontalAlignment = if (right) Alignment.End else Alignment.Start) {
        Text(s.last, style = small(14, FontWeight.SemiBold), color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis)
        val seed = s.seed
        if (seed != null) Text(stringResource(R.string.seed_n, ordinal(seed)), style = small(11), color = Ink.Soft, maxLines = 1)
        else if (t.bracket.any { b -> b.sides.any { it.seed != null } }) Text(stringResource(R.string.unseeded), style = small(11), color = Ink.Soft, maxLines = 1)
    }
}

/** "27th", and "27e" in Dutch; the other languages say it with the number itself. */
private fun ordinal(n: Int): String = when (AppLanguage.locale.language) {
    "en" -> "$n" + when { n % 100 in 11..13 -> "th"; n % 10 == 1 -> "st"; n % 10 == 2 -> "nd"; n % 10 == 3 -> "rd"; else -> "th" }
    "nl" -> "${n}e"
    else -> "$n"
}

private fun initials(name: String): String = name.split(' ').filter { it.isNotEmpty() }.let { w -> if (w.size < 2) name.take(1) else w.first().take(1) + w.last().take(1) }.uppercase()

/** "Quarter-final": one match of it. */
private fun stageOne(b: Bout): String = when (b.stage) {
    Stage.QUARTER_FINAL -> Texts.get(R.string.stage_quarter_one)
    Stage.SEMI_FINAL -> Texts.get(R.string.stage_semi_one)
    else -> stageName(b)
}

/* The tabs. */

/** How the two did: this match when it has a score, and the way both came to it. */
private fun LazyListScope.overview(t: Tournament, b: Bout?, result: Boolean, session: Session?, onOpen: (Bout) -> Unit) {
    val one = b?.one
    val two = b?.two
    if (b == null || one == null || two == null) return session(t, session, true, onOpen)
    val a = t.run(one.name, b)
    val z = t.run(two.name, b)
    if (result) {
        if (one.parts.isNotEmpty()) item { MatchSection(stringResource(R.string.darts_set_by_set), stringResource(R.string.darts_legs_won)); SetGrid(one, two) }
        item {
            Column(Modifier.padding(top = 6.dp)) {
                if (one.parts.isNotEmpty()) Legs(one.parts.sum(), two.parts.sum())
                val x = one.average
                val y = two.average
                if (x != null && y != null) Averages(x, y)
            }
        }
    }
    val rounds = (a.played + z.played).map { it.bout.stage to it.bout.round }.distinct().sortedWith(compareBy({ it.first }, { it.second }))
    fun line(r: Run) = rounds.map { at -> r.played.firstOrNull { it.bout.stage to it.bout.round == at }?.own?.average }
    if (rounds.isNotEmpty() && (line(a) + line(z)).any { it != null }) item {
        MatchSection(stringResource(R.string.darts_by_round), stringResource(R.string.darts_three))
        TrendChart(Trend(one.last, ONE, line(a)), Trend(two.last, TWO, line(z)), rounds.map { (stage, round) -> shortStage(stage, round) }, if (result) 82.dp else 104.dp)
    }
    if (a.played.isNotEmpty() && z.played.isNotEmpty()) item {
        MatchSection(stringResource(R.string.darts_tournament))
        val x = a.average
        val y = z.average
        if (x != null && y != null) Averages(x, y)
        Totals(stringResource(R.string.darts_sets), a.sets, z.sets)
        val la = a.legs
        val lz = z.legs
        if (la != null && lz != null) Totals(stringResource(R.string.darts_legs), la, lz)
    }
    fact(t, one, two)?.let { (lead, text) -> item { FactLine(lead, text) } }
}

@Composable
private fun Averages(x: Double, y: Double) = DuelLine(stringResource(R.string.darts_average), oneDecimal(x), oneDecimal(y), (x / 110).toFloat(), (y / 110).toFloat(), ONE, TWO)

@Composable
private fun Legs(a: Int, b: Int, label: String = stringResource(R.string.darts_legs)) = DuelLine(label, "$a", "$b", share(a, b), share(b, a), ONE, TWO)

/** Won and lost by each: "14–3". */
@Composable
private fun Totals(label: String, a: Pair<Int, Int>, b: Pair<Int, Int>) =
    DuelLine(label, "${a.first}–${a.second}", "${b.first}–${b.second}", share(a.first, a.second), share(b.first, b.second), ONE, TWO)

/** The rarest thing one of the two did this tournament. */
private fun fact(t: Tournament, one: Side, two: Side): Pair<String, String>? {
    val names = listOf(one, two)
    names.firstOrNull { it.name in t.perfect }?.let { return Texts.get(R.string.fact_nine_lead) to Texts.get(R.string.fact_nine, it.last) }
    val best = names.maxByOrNull { t.highest[it.name] ?: 0 } ?: return null
    val times = t.highest[best.name] ?: return null
    return if (times > 1) Texts.get(R.string.fact_high_times_lead, times) to Texts.get(R.string.fact_high_times, best.last, times)
    else Texts.get(R.string.fact_high_lead) to Texts.get(R.string.fact_high, best.last)
}

/** Under a chart there is little room: "Last 16" is the fourth of the rounds with a number. */
private fun shortStage(stage: Stage, round: Int): String = when (stage) {
    Stage.ROUND -> if (round == 4) Texts.get(R.string.stage_last16) else stageName(stage, round)
    Stage.QUARTER_FINAL -> Texts.get(R.string.stage_quarter_short)
    Stage.SEMI_FINAL -> Texts.get(R.string.stage_semi_short)
    else -> stageName(stage, round)
}

/** The legs of each set, in the colour of who won it. */
@Composable
private fun SetGrid(one: Side, two: Side) {
    val n = maxOf(one.parts.size, two.parts.size)
    Column(Modifier.padding(horizontal = MatchSide), verticalArrangement = Arrangement.spacedBy(5.dp)) {
        Row(Modifier.padding(start = 67.dp), horizontalArrangement = Arrangement.spacedBy(5.dp)) {
            for (i in 0 until n) Text(if (n > 7) "${i + 1}" else stringResource(R.string.darts_set, i + 1), style = small(10), color = Ink.Muted, textAlign = TextAlign.Center, maxLines = 1, modifier = Modifier.weight(1f))
        }
        for ((s, other, color) in listOf(Triple(one, two, ONE), Triple(two, one, TWO))) Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
            Text(s.last, style = small(12, FontWeight.SemiBold), color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.width(62.dp))
            for (i in 0 until n) {
                val legs = s.parts.getOrNull(i) ?: 0
                val won = legs > (other.parts.getOrNull(i) ?: 0)
                Box(Modifier.weight(1f).height(30.dp).clip(RoundedCornerShape(8.dp)).background(if (won) color else Color.White.copy(alpha = 0.06f)), contentAlignment = Alignment.Center) {
                    Text("$legs", style = small(if (n > 9) 14 else 17, if (won) FontWeight.Bold else FontWeight.Normal), color = if (won) Ink.Bg else Ink.Muted, maxLines = 1)
                }
            }
        }
    }
}

/** Every set on its own line, with the score of the match after it. */
private fun LazyListScope.sets(b: Bout) {
    val one = b.one!!.parts
    val two = b.two!!.parts
    item { MatchSection(stringResource(R.string.darts_set_by_set), stringResource(R.string.darts_legs_won)) }
    var x = 0
    var y = 0
    for (i in one.indices) {
        val l = one[i]
        val r = two.getOrNull(i) ?: 0
        // A set that is still being played counts for nobody yet.
        if (maxOf(l, r) >= 3) { if (l > r) x++ else y++ }
        val score = "$x–$y"
        item { Legs(l, r, "${stringResource(R.string.darts_set, i + 1)} · $score") }
    }
    item { MatchSection(stringResource(R.string.darts_whole_match)); Legs(one.sum(), two.sum()) }
    val x1 = b.one.average
    val y1 = b.two.average
    if (x1 != null && y1 != null) item { Averages(x1, y1) }
}

/** The draw from the last eight on, and under it the rounds before. */
private fun LazyListScope.draw(t: Tournament, session: Session?, faces: Map<String, Face>, onOpen: (Bout) -> Unit) {
    if (t.bracket.isNotEmpty()) item { Bracket(t.bracket, faces, onOpen) } else session(t, session, true, onOpen)
    val drawn = t.bracket.map { b -> b.sides.map { it.name }.toSet() }.toSet()
    for ((stage, all) in t.rounds.asReversed()) {
        val done = all.filter { b -> b.state == EventState.DONE && b.sides.size == 2 && b.sides.map { it.name }.toSet() !in drawn && (t.bracket.isNotEmpty() || session?.bouts?.none { it.id == b.id } != false) }
        if (done.isEmpty()) continue
        item { MatchSection(stageName(stage.first, stage.second)) }
        cards { bouts(done, true, false, null, onOpen = onOpen) }
    }
}

private const val BOX_W = 122
private const val BOX_H = 66

/** Quarter-finals, semi-finals and the final from left to right, with lines to who meets whom. */
@Composable
private fun Bracket(all: List<Bout>, faces: Map<String, Face>, onOpen: (Bout) -> Unit) {
    val columns = listOf(0, 145, 290)
    val at = listOf(0 to 30, 0 to 110, 0 to 190, 0 to 270, 1 to 70, 1 to 230, 2 to 150)
    Box(Modifier.padding(start = MatchSide, top = 8.dp).size(412.dp, 340.dp)) {
        val stages = listOf(0 to R.string.stage_quarters_short, 4 to R.string.stage_semis_short, 6 to R.string.stage_final)
        for ((i, name) in stages) Text(listOfNotNull(stringResource(name), all[i].start.takeIf { it > 0 }?.let(::dayOf)).joinToString(" · "), style = small(11, FontWeight.Medium), color = Ink.Soft, maxLines = 1,
            textAlign = TextAlign.Center, modifier = Modifier.offset(columns[at[i].first].dp, 4.dp).width(BOX_W.dp))
        Canvas(Modifier.fillMaxSize()) {
            val line = Color(0xFF6F76A3)
            fun middle(i: Int) = (at[i].second + BOX_H / 2).dp.toPx()
            for ((a, b, next) in listOf(Triple(0, 1, 4), Triple(2, 3, 5), Triple(4, 5, 6))) {
                val from = (columns[at[a].first] + BOX_W).dp.toPx()
                val to = columns[at[next].first].dp.toPx()
                val half = (from + to) / 2
                val w = 1.5.dp.toPx()
                for (i in listOf(a, b)) drawLine(line, Offset(from, middle(i)), Offset(half, middle(i)), w)
                drawLine(line, Offset(half, middle(a)), Offset(half, middle(b)), w)
                drawLine(line, Offset(half, middle(next)), Offset(to, middle(next)), w)
            }
        }
        all.forEachIndexed { i, b ->
            val place = Modifier.offset(columns[at[i].first].dp, at[i].second.dp).size(BOX_W.dp, BOX_H.dp)
            val shape = RoundedCornerShape(11.dp)
            if (b.sides.size < 2) Column(place.clip(shape).background(BoxColor)) { BracketSide(b.one, b, faces, false); BracketRule(false); BracketSide(b.two, b, faces, false) }
            else {
                var focused by remember { mutableStateOf(false) }
                Surface({ onOpen(b) }, place.onFocusChanged { focused = it.isFocused }, shape = ClickableSurfaceDefaults.shape(shape), scale = ClickableSurfaceDefaults.scale(focusedScale = 1f),
                    colors = ClickableSurfaceDefaults.colors(containerColor = BoxColor, focusedContainerColor = Ink.Text, pressedContainerColor = Ink.Text)) {
                    Column { BracketSide(b.one, b, faces, focused); BracketRule(focused); BracketSide(b.two, b, faces, focused) }
                }
            }
        }
    }
}

private val BoxColor = Color(0xFF22224F)

@Composable
private fun BracketRule(focused: Boolean) = Box(Modifier.padding(horizontal = 8.dp).fillMaxWidth().height(1.dp).background(if (focused) Ink.Bg.copy(alpha = 0.12f) else Color.White.copy(alpha = 0.09f)))

@Composable
private fun BracketSide(s: Side?, b: Bout, faces: Map<String, Face>, focused: Boolean) {
    val lost = s != null && b.state == EventState.DONE && !s.winner
    val ink = if (focused) Ink.Bg else Ink.Text
    Row(Modifier.fillMaxWidth().height(32.dp).graphicsLayer { alpha = if (lost) 0.62f else 1f }.padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp)) {
        if (s == null) {
            Canvas(Modifier.size(23.dp)) { drawCircle(Color.White.copy(alpha = 0.28f), size.minDimension / 2 - 1f, style = Stroke(1.dp.toPx(), pathEffect = PathEffect.dashPathEffect(floatArrayOf(4.dp.toPx(), 3.dp.toPx())))) }
            Text(stringResource(R.string.to_come), style = small(12), color = Ink.Muted, maxLines = 1)
            return@Row
        }
        val face = faces[s.name]
        Box(Modifier.size(23.dp).clip(CircleShape).background(if (focused) Ink.Bg.copy(alpha = 0.12f) else Color.White.copy(alpha = 0.1f)), contentAlignment = Alignment.Center) {
            if (face != null) AsyncImage(face.url, null, contentScale = ContentScale.Crop, alignment = BiasAlignment(0f, -0.84f), modifier = Modifier.fillMaxSize())
            else Text(initials(s.name), style = small(9, FontWeight.SemiBold), color = if (focused) Ink.Bg else Ink.Soft, maxLines = 1)
        }
        Text(s.last, style = small(12, if (lost) FontWeight.Normal else FontWeight.SemiBold), color = ink, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
        // The score, and until there is one how high each was seeded.
        val score = s.score.takeIf { b.state != EventState.PRE }
        if (score != null) Text("$score", style = small(12, FontWeight.Bold), color = ink, maxLines = 1)
        else s.seed?.let { Text("$it", style = small(11), color = if (focused) Ink.Bg.copy(alpha = 0.6f) else Ink.Muted, maxLines = 1) }
    }
}
