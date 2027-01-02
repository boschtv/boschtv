package nl.boschtv.tv.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.tv.material3.Text
import kotlinx.coroutines.delay
import nl.boschtv.tv.R
import nl.boschtv.tv.data.sport.Bout
import nl.boschtv.tv.data.sport.End
import nl.boschtv.tv.data.sport.Ending
import nl.boschtv.tv.data.sport.EventState
import nl.boschtv.tv.data.sport.Face
import nl.boschtv.tv.data.sport.Fight
import nl.boschtv.tv.data.sport.FightNumbers
import nl.boschtv.tv.data.sport.Fighter
import nl.boschtv.tv.data.sport.LiveSport
import nl.boschtv.tv.data.sport.Session
import nl.boschtv.tv.data.sport.Side
import nl.boschtv.tv.data.sport.Stance
import nl.boschtv.tv.data.sport.Tournament
import nl.boschtv.tv.data.sport.Trade
import nl.boschtv.tv.data.sport.Tries
import nl.boschtv.tv.player.LiveBadge
import nl.boschtv.tv.player.dayTime
import nl.boschtv.tv.player.hm
import kotlin.math.roundToInt

/** The two in a fight, everywhere in its panel. */
private val ONE = Color(0xFFE0823D)
private val TWO = Color(0xFF5B9BFF)

private enum class FightTab { CHANNELS, OVERVIEW, NUMBERS, CARD }

private val onPoints = setOf(Ending.UNANIMOUS, Ending.MAJORITY, Ending.SPLIT, Ending.DECISION, Ending.DRAW)

/** "Split decision": how a fight ended. */
fun endingText(how: Ending): String = Texts.get(when (how) {
    Ending.KO -> R.string.end_ko
    Ending.TKO -> R.string.end_tko
    Ending.STOPPED -> R.string.end_stopped
    Ending.DOCTOR -> R.string.end_doctor
    Ending.SUBMISSION -> R.string.end_submission
    Ending.RETIRED -> R.string.end_retired
    Ending.DISQUALIFIED -> R.string.end_disqualified
    Ending.UNANIMOUS -> R.string.end_unanimous
    Ending.MAJORITY -> R.string.end_majority
    Ending.SPLIT -> R.string.end_split
    Ending.DECISION -> R.string.end_decision
    Ending.DRAW -> R.string.end_draw
    Ending.NO_CONTEST -> R.string.end_no_contest
})

/**
 * A fight night: one fight large at the top, the main event until you pick another from the card, and under it how
 * the two compare. Who won, the judges and the numbers stay hidden until you ask: you may still want to watch it.
 * From the tile ([channels]) the first tab has the channels it is on.
 */
@Composable
fun FightPanel(match: LiveSport.Match, tour: Tournament, at: Session?, channels: Boolean, solid: Boolean, onPick: (LiveSport.Version) -> Unit) {
    val c = rememberContainer()
    val versions = if (channels) match.versions else emptyList()
    var shown by remember { mutableStateOf(false) }

    // A boxing night comes from the guide: who fight there is looked up here.
    var night by remember { mutableStateOf<Tournament?>(null) }
    LaunchedEffect(tour) { night = c.sport.night(tour) }
    val t = night ?: tour
    val session = t.sessions.firstOrNull { it.start == at?.start } ?: t.sessions.firstOrNull()
    val bouts = session?.bouts.orEmpty().filter { it.sides.size == 2 }
    val main = bouts.lastOrNull()
    var picked by remember { mutableStateOf<String?>(null) }
    val bout = bouts.firstOrNull { it.id == picked } ?: main

    var facts by remember { mutableStateOf<Pair<String, Fight?>?>(null) }
    LaunchedEffect(bout?.id, t) { if (bout != null) facts = bout.id to c.sport.fight(t, bout) }
    val fight = facts?.takeIf { it.first == bout?.id }?.second
    var faces by remember { mutableStateOf(emptyMap<String, Face>()) }
    val boxers = if (t.id.startsWith("fight.")) main?.sides.orEmpty().map { it.name } else emptyList()
    LaunchedEffect(boxers) { if (boxers.isNotEmpty()) faces = c.sport.faces(boxers, Trade.BOXER) }

    val begun = bouts.any { it.state != EventState.PRE }
    val tabs = buildList {
        if (versions.isNotEmpty()) add(FightTab.CHANNELS to stringResource(R.string.channels))
        if (bout != null) {
            add(FightTab.OVERVIEW to stringResource(R.string.match_overview))
            if (shown && fight?.numbers != null) add(FightTab.NUMBERS to stringResource(R.string.match_numbers))
            add(FightTab.CARD to stringResource(R.string.fight_card))
        }
    }
    var wanted by remember { mutableStateOf(if (versions.isNotEmpty()) FightTab.CHANNELS else FightTab.OVERVIEW) }
    val tab = if (tabs.any { it.first == wanted }) wanted else FightTab.OVERVIEW
    val first = remember { FocusRequester() }
    val chip = remember { FocusRequester() }
    // Without channels there is nothing to select until the card is in.
    val ready = versions.isNotEmpty() || bout != null
    LaunchedEffect(ready) { if (ready) { delay(80); runCatching { (if (versions.isNotEmpty()) first else chip).requestFocus() } } }

    val list = remember(tab, picked) { LazyListState() }
    // Back to the tabs after choosing another fight.
    var again by remember { mutableIntStateOf(0) }
    LaunchedEffect(again) { if (again > 0) { delay(40); runCatching { chip.requestFocus() }; list.scrollToItem(0) } }
    var onTabs by remember { mutableStateOf(false) }

    val large = bout != null && tab != FightTab.CARD
    Column(Modifier.floatingPanel(460.dp, solid).fillMaxHeight().readsOn(list) { onTabs }) {
        if (large) FightHeader(bout!!, bout == main, fight, faces, shown) else NightHeader(match, t)
        if (tabs.size > 1) PanelTabs(tabs, tab, chip, { onTabs = it }) { wanted = it }
        LazyColumn(Modifier.fillMaxWidth().weight(1f), state = list, contentPadding = PaddingValues(bottom = 10.dp, top = if (tabs.size > 1) 0.dp else 10.dp)) {
            if (tab == FightTab.CHANNELS) versions.forEachIndexed { i, v ->
                item(key = "v/${v.channel.family}") {
                    Box(Modifier.padding(horizontal = 12.dp).padding(top = if (i == 0) 8.dp else 2.dp)) {
                        ChoiceRow(v.name, false, { onPick(v) }, if (i == 0) Modifier.focusRequester(first) else Modifier, icon = Sym.PlayArrow.vector(), opens = true,
                            detail = listOfNotNull(languageName(v.language)?.trim('(', ')'), "${hm(v.start)} – ${hm(v.stop)}").joinToString(" · "))
                    }
                }
            }
            else if (bout != null && tab != FightTab.NUMBERS && begun) item(key = "results") {
                Box(Modifier.padding(horizontal = 12.dp).padding(top = 2.dp)) {
                    ChoiceRow(stringResource(R.string.results_show), false, { shown = !shown }, icon = Sym.Trophy.vector(), toggle = shown,
                        detail = if (shown) null else stringResource(R.string.results_hidden))
                }
            }
            when {
                bout == null -> if (night != null) item { Nothing() }
                tab == FightTab.OVERVIEW -> overview(bout, fight, shown)
                tab == FightTab.NUMBERS -> fight?.numbers?.let { (a, z) -> numbers(a, z) }
                tab == FightTab.CARD -> cards { bouts(bouts.asReversed(), shown, true, session, t) { picked = it.id; wanted = FightTab.OVERVIEW; again++ } }
                else -> Unit
            }
        }
        if (bout != null) PanelFoot(footer(t, if (large) bout.sides.mapNotNull { faces[it.name] } else emptyList()))
    }
}

/** "Updated 13:54 · Wikipedia, CC BY-SA 4.0 · Photos: Jane (CC BY 4.0)": only of the photos on screen. */
@Composable
private fun footer(t: Tournament, faces: List<Face>): String = listOfNotNull(
    t.updated?.let { stringResource(R.string.updated_at, dayTime(it)) },
    t.credit ?: "ESPN",
    faces.map { "${it.by} (${it.licence})" }.distinct().takeIf { it.isNotEmpty() }?.let { stringResource(R.string.photos_by, it.joinToString(", ")) },
).joinToString(" · ")

/* The header. */

/** As the tile of a fight night, [nl.boschtv.tv.data.sport.SportTile.look]. */
private val HeaderRed = Brush.linearGradient(listOf(Color(0xFF5C1F2B), Color(0xFF17161F)))

@Composable
private fun NightHeader(match: LiveSport.Match, t: Tournament) {
    Column(Modifier.fillMaxWidth().height(56.dp).background(HeaderRed).padding(horizontal = MatchSide), verticalArrangement = Arrangement.Center) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            if (match.event.state == EventState.LIVE) LiveBadge()
            Text(t.name, style = small(14, FontWeight.SemiBold), color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        Text(listOfNotNull(t.place, dayTime(match.event.start)).joinToString(" · "), style = small(11), color = Ink.Soft, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

@Composable
private fun FightHeader(b: Bout, main: Boolean, fight: Fight?, faces: Map<String, Face>, shown: Boolean) {
    val one = b.one ?: return
    val two = b.two ?: return
    Box(Modifier.fillMaxWidth().height(136.dp).background(HeaderRed)) {
        FighterSide(one, fight?.one, faces[one.name], false, shown && two.winner)
        FighterSide(two, fight?.two, faces[two.name], true, shown && one.winner)
        val rounds = b.card?.rounds?.let { stringResource(R.string.fight_rounds, it) }
        VersusMiddle(
            above = { if (b.state == EventState.LIVE) LiveBadge() else Text(if (main) stringResource(R.string.main_event) else "", style = small(11), color = Ink.Soft, maxLines = 1) },
            score = stringResource(R.string.versus), big = false,
            below = listOfNotNull(listOfNotNull(b.group, rounds).joinToString(" · ").ifEmpty { null },
                if (b.state == EventState.PRE) dayTime(b.start)
                else whenText(ended(b, fight)).takeIf { shown } ?: if (b.state == EventState.DONE) stringResource(R.string.race_done) else null))
    }
}

/** A fighter at their side of the header: ESPN's cut-out or a photo from Wikipedia, with the name over its dark foot. */
@Composable
private fun BoxScope.FighterSide(s: Side, of: Fighter?, face: Face?, right: Boolean, lost: Boolean) {
    PlayerPhoto(s, face ?: of?.photo?.let { Face(it, "", "") }, right, lost, Modifier.align(if (right) Alignment.CenterEnd else Alignment.CenterStart).width(138.dp).fillMaxHeight())
    Column(Modifier.align(if (right) Alignment.BottomEnd else Alignment.BottomStart).padding(horizontal = 16.dp, vertical = 10.dp).width(150.dp), horizontalAlignment = if (right) Alignment.End else Alignment.Start) {
        Text(s.last, style = small(14, FontWeight.SemiBold), color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis)
        s.record?.let { Text(it, style = small(11), color = Ink.Soft, maxLines = 1) }
    }
}

/* The tabs. */

/** How [b] ended or how far it is: boxing has that on the card, the UFC per fight. */
private fun ended(b: Bout, fight: Fight?): End? = fight?.end ?: b.card?.ending

/** "Round 2, 2:31": when it ended or how far it is. Null for one that went all the way. */
private fun whenText(end: End?): String? {
    val round = end?.round?.takeIf { end.how !in onPoints } ?: return null
    return Texts.get(R.string.fight_round, round) + end.clock?.let { ", $it" }.orEmpty()
}

/** Who won and what the judges gave, when [shown]; then the two next to each other. */
private fun LazyListScope.overview(b: Bout, fight: Fight?, shown: Boolean) {
    val end = ended(b, fight)
    if (shown && b.state == EventState.DONE) {
        val winner = b.sides.firstOrNull { it.winner }?.name
        val how = end?.how?.let(::endingText)
        val lead = winner ?: how
        if (lead != null) item(key = "result") {
            MatchSection(stringResource(R.string.fight_result))
            FactLine(lead, listOfNotNull(how.takeIf { winner != null }, whenText(end)).joinToString(" · "))
        }
        val judges = b.card?.judges.orEmpty()
        if (judges.isNotEmpty()) item(key = "judges") {
            MatchSection(stringResource(R.string.fight_judges))
            judges.forEachIndexed { i, (x, y) -> PairLine(stringResource(R.string.fight_judge, i + 1), "$x", "$y", x - y) }
        }
    }
    val tape = compared(b, fight)
    if (tape.isNotEmpty()) item(key = "tape") {
        MatchSection(stringResource(R.string.fight_tape))
        for ((label, x, y) in tape) PairLine(stringResource(label), x ?: "–", y ?: "–", 0)
    }
    val titles = fight?.titles.orEmpty()
    if (titles.isNotEmpty()) item(key = "titles") { FactLine(stringResource(R.string.fight_titles), titles.joinToString(", ")) }
    // Of the other fights of a boxing night often only the names.
    if (!shown && tape.isEmpty()) item(key = "nothing") { Nothing() }
}

@Composable
private fun Nothing() = Text(stringResource(R.string.fight_nothing), style = small(13), color = Ink.Muted, modifier = Modifier.padding(horizontal = MatchSide, vertical = 12.dp))

/** What is known of at least one of the two. */
private fun compared(b: Bout, fight: Fight?): List<Triple<Int, String?, String?>> {
    fun line(label: Int, of: (Fighter) -> String?) = Triple(label, fight?.one?.let(of), fight?.two?.let(of))
    return listOf(
        Triple(R.string.tape_record, b.one?.record, b.two?.record),
        line(R.string.tape_nickname) { it.nickname },
        line(R.string.tape_age) { f -> f.age?.toString() },
        line(R.string.tape_height) { f -> f.height?.let { "$it cm" } },
        line(R.string.tape_reach) { f -> f.reach?.let { "$it cm" } },
        line(R.string.tape_weight) { f -> f.weight?.let { oneDecimal(it) + " kg" } },
        line(R.string.tape_stance) { f ->
            when (f.stance) {
                Stance.ORTHODOX -> Texts.get(R.string.stance_orthodox)
                Stance.SOUTHPAW -> Texts.get(R.string.stance_southpaw)
                Stance.SWITCH -> Texts.get(R.string.stance_switch)
                null -> null
            }
        },
    ).filter { it.second != null || it.third != null }
}

/** Something of both, with what it is in the middle. [best] above 0: the left one is ahead, below 0 the right one. */
@Composable
private fun PairLine(label: String, left: String, right: String, best: Int) {
    Row(Modifier.fillMaxWidth().height(23.dp).padding(horizontal = MatchSide), verticalAlignment = Alignment.CenterVertically) {
        PairValue(left, best < 0, TextAlign.Start, Modifier.weight(1f))
        Text(label, style = small(12), color = Ink.Soft, textAlign = TextAlign.Center, maxLines = 1, modifier = Modifier.width(130.dp))
        PairValue(right, best > 0, TextAlign.End, Modifier.weight(1f))
    }
}

@Composable
private fun PairValue(text: String, less: Boolean, align: TextAlign, modifier: Modifier) =
    Text(text, style = small(13, if (less) FontWeight.Normal else FontWeight.SemiBold), color = if (less) Ink.Soft else Ink.Text, textAlign = align, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = modifier)

/** What both did in the fight; only the UFC counts that. */
private fun LazyListScope.numbers(a: FightNumbers, z: FightNumbers) {
    item(key = "strikes") {
        MatchSection(stringResource(R.string.fight_strikes), stringResource(R.string.fight_significant))
        Count(R.string.fight_landed, a.strikes.good, z.strikes.good)
        DuelLine(stringResource(R.string.stat_accuracy), percent(a.strikes), percent(z.strikes), part(a.strikes), part(z.strikes), ONE, TWO)
        Count(R.string.fight_head, a.head, z.head)
        Count(R.string.fight_body, a.body, z.body)
        Count(R.string.fight_leg, a.leg, z.leg)
        Count(R.string.fight_knockdowns, a.knockdowns, z.knockdowns)
    }
    item(key = "ground") {
        MatchSection(stringResource(R.string.fight_ground))
        Count(R.string.fight_takedowns, a.takedowns.good, z.takedowns.good)
        Count(R.string.fight_submissions, a.submissions, z.submissions)
        Count(R.string.fight_control, a.control, z.control) { "${it / 60}:${(it % 60).toString().padStart(2, '0')}" }
    }
}

@Composable
private fun Count(label: Int, x: Int, y: Int, text: (Int) -> String = { "$it" }) =
    DuelLine(stringResource(label), text(x), text(y), share(x, y), share(y, x), ONE, TWO)

private fun part(it: Tries): Float = if (it.all > 0) it.good.toFloat() / it.all else 0f
private fun percent(it: Tries): String = "${(part(it) * 100).roundToInt()}%"
