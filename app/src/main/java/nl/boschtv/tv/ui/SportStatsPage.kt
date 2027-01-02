package nl.boschtv.tv.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.focusGroup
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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.BiasAlignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.focusRestorer
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.tv.material3.Icon
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import coil.compose.AsyncImage
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.joinAll
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import nl.boschtv.tv.R
import nl.boschtv.tv.core.RaceTeam
import nl.boschtv.tv.data.sport.Bout
import nl.boschtv.tv.data.sport.Club
import nl.boschtv.tv.data.sport.Clubs
import nl.boschtv.tv.data.sport.EventState
import nl.boschtv.tv.data.sport.Face
import nl.boschtv.tv.data.sport.Follows
import nl.boschtv.tv.data.sport.League
import nl.boschtv.tv.data.sport.Leagues
import nl.boschtv.tv.data.sport.LiveSport
import nl.boschtv.tv.data.sport.RaceBoard
import nl.boschtv.tv.data.sport.Side
import nl.boschtv.tv.data.sport.SportEvent
import nl.boschtv.tv.data.sport.SportKind
import nl.boschtv.tv.data.sport.StatsLeagues
import nl.boschtv.tv.data.sport.TableGroup
import nl.boschtv.tv.data.sport.TableRow
import nl.boschtv.tv.data.sport.Team
import nl.boschtv.tv.data.sport.Tournament
import nl.boschtv.tv.player.LiveRed
import nl.boschtv.tv.player.hm
import nl.boschtv.tv.player.shortDate

/** What a league shows: its tables (none for a cup) and the round it plays now or next. */
internal class LeagueFacts(val tables: List<TableGroup>, val round: List<SportEvent>)

/** What is open over the page. */
private sealed interface Opened {
    data class OfLeague(val league: League, val group: Int?) : Opened
    data class Choosing(val kind: SportKind) : Opened
    /** The match of these two, by name. */
    data class Darts(val players: Set<String>) : Opened
    data class Race(val part: RacePart) : Opened
    data class OfMatch(val event: SportEvent) : Opened
    data class OfClub(val club: Club) : Opened
}

/** A row of the page: today's matches, the followed clubs, or a sport. */
private sealed interface Shown {
    data object Today : Shown
    data object Mine : Shown
    data class Of(val kind: SportKind) : Shown
}

private val CARD_W = 233.dp
private val CARD_H = 159.dp

/** The Stats page of Live TV: a row per sport with its leagues, and everything about one behind OK. */
@Composable
fun SportStatsPage(onBack: () -> Unit) {
    val c = rememberContainer()
    val follows by c.follows.mine.collectAsState()
    val switched by c.statsLeagues.mine.collectAsState()
    val facts = remember { mutableStateMapOf<String, LeagueFacts>() }
    var worlds by remember { mutableStateOf<Tournament?>(null) }
    var board by remember { mutableStateOf<RaceBoard?>(null) }
    var clubs by remember { mutableStateOf<Map<SportKind, Map<String, String>>>(emptyMap()) }
    var home by remember { mutableStateOf("") }
    var today by remember { mutableStateOf<List<SportEvent>>(emptyList()) }
    // On which channel a match is, by its id.
    var channels by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
    var own by remember { mutableStateOf<List<Club>>(emptyList()) }
    val season = remember { mutableStateMapOf<String, ClubFacts>() }
    var ready by remember { mutableStateOf(false) }
    // The rows go by these: known first, for no row to appear above the one the remote is on. A slow line does not hold the page up.
    LaunchedEffect(follows) {
        home = c.prefs.content().home.iso.substringBefore('-')
        own = Clubs.of(follows)
        var events = emptyList<SportEvent>()
        val asked = listOf(
            launch { events = c.sport.todays() },
            launch { channels = c.sport.today().mapNotNull { m -> m.versions.firstOrNull()?.let { m.event.id to it.name } }.toMap() },
            launch { worlds = c.sport.worlds() },
            launch { clubs = StatsLeagues.SPORTS.map { k -> async { k to c.sport.leaguesOf(k, follows) } }.awaitAll().toMap() },
        )
        withTimeoutOrNull(WAIT) { asked.joinAll() }   // what answers later still comes in
        val starts = StatsLeagues.SPORTS.flatMap { StatsLeagues.starts(it, follows, clubs[it].orEmpty().keys, home) }.toSet()
        fun known(e: SportEvent) = e.id in channels || switched[e.league] ?: (e.league in starts)
        today = Clubs.today(events, follows, ::known)
        ready = true
        // Scores and clocks go on while the page is open; the matches stay where they are.
        while (true) {
            today = Clubs.refreshed(today, Clubs.today(c.sport.todays(), follows, ::known))
            delay(60_000)
        }
    }
    LaunchedEffect(follows) { own = c.sport.clubs(follows) }
    LaunchedEffect(own) { for (club in own) if (club.leagues.isNotEmpty() || club.kind == SportKind.FOOTBALL) launch { coroutineScope {
        val place = async { c.sport.place(club) }
        val played = async { c.sport.season(club) }
        season[club.key] = ClubFacts(place.await(), played.await())
    } } }
    LaunchedEffect(Unit) { board = c.sport.race() }
    val picked = remember(follows) { Follows.sports(follows).let { mine -> SHOWN.filter { it in mine } }.ifEmpty { SHOWN } }
    fun leagues(k: SportKind): List<League> {
        val starts = StatsLeagues.starts(k, follows, clubs[k].orEmpty().keys, home)
        return StatsLeagues.of(k).filter { switched[it.code] ?: (it.code in starts) }
    }
    val shown = if (ready) picked.filter { it in StatsLeagues.SPORTS }.flatMap(::leagues) else emptyList()
    LaunchedEffect(shown) {
        for (l in shown) if (l.code !in facts) launch { coroutineScope {
            val tables = async { c.sport.tables(l) }
            val round = async { c.sport.round(l) }
            facts[l.code] = LeagueFacts(tables.await(), round.await())
        } }
    }

    var opened by remember { mutableStateOf<Opened?>(null) }
    val first = remember { FocusRequester() }
    // The tile that opened what lies over the page: closed, the remote goes back to it.
    val back = remember { FocusRequester() }
    var from by remember { mutableStateOf<String?>(null) }
    fun open(key: String, what: Opened) { from = key; opened = what }
    LaunchedEffect(ready) { if (ready) { delay(80); runCatching { first.requestFocus() } } }
    var wasOpen by remember { mutableStateOf(false) }
    LaunchedEffect(opened) {
        if (opened != null) { wasOpen = true; return@LaunchedEffect }
        if (wasOpen) { wasOpen = false; delay(60); runCatching { back.requestFocus() }; from = null }
    }
    androidx.activity.compose.BackHandler(opened == null, onBack)

    Column(Modifier.fillMaxSize().background(Ink.Bg)
        .focusProperties { 
            if (opened != null) enter = { FocusRequester.Cancel } else {
                // What lay over the page is gone: straight back to the tile that opened it, not by way of the first one.
                enter = { if (from != null) back else FocusRequester.Default }
                exit = { FocusRequester.Cancel }
            }
        }.focusGroup()) {
        Text(stringResource(R.string.sport_stats), style = MaterialTheme.typography.headlineMedium, color = Ink.Text, modifier = Modifier.padding(start = EDGE, top = 30.dp, bottom = 6.dp))
        if (!ready) return@Column
        val rows = listOfNotNull(Shown.Today.takeIf { today.isNotEmpty() }, Shown.Mine.takeIf { own.isNotEmpty() }) +
            picked.filter { it != SportKind.DARTS || worlds?.let(::pairs).orEmpty().isNotEmpty() }.map { Shown.Of(it) }
        CompositionLocalProvider(LocalBack provides back.takeIf { from != null }) { WithPivot((ROW_TOP + ROW_TITLE_H + ROW_PAD_TOP).dp) {
            // Below the last row just enough for it and the one before it to fill the page.
            LazyColumn(Modifier.fillMaxWidth().weight(1f), contentPadding = PaddingValues(top = ROW_TOP.dp, bottom = 62.dp)) {
                itemsIndexed(rows, key = { _, r -> if (r is Shown.Of) r.kind.name else r.toString() }) { i, r ->
                    val start = if (i == 0) Modifier.focusRequester(first) else Modifier
                    val place = { key: String -> if (key == from) Modifier.focusRequester(back) else Modifier }
                    when (val k = (r as? Shown.Of)?.kind) {
                        null -> if (r == Shown.Today) StatsRow(stringResource(R.string.today)) {
                            CardRow { inner -> itemsIndexed(today, key = { _, e -> e.id }) { n, e ->
                                val key = "match ${e.id}"
                                StatsCard(Leagues.of(e.league)?.let(::colourOf) ?: Night, { open(key, Opened.OfMatch(e)) }, (if (n == 0) start.focusRequester(inner) else Modifier).then(place(key))) { MatchCard(e, channels[e.id]) }
                            } }
                        } else StatsRow(stringResource(R.string.sport_stats_clubs)) {
                            CardRow { inner -> itemsIndexed(own, key = { _, club -> club.key }) { n, club ->
                                StatsCard(colourOf(club), { open(club.key, Opened.OfClub(club)) }, (if (n == 0) start.focusRequester(inner) else Modifier).then(place(club.key))) { ClubCard(club, season[club.key]) }
                            } }
                        }
                        SportKind.DARTS -> worlds?.let { t -> StatsRow(stringResource(nameOf(k))) {
                            DartsCard(t, start, place) { key, b -> if (t.event(System.currentTimeMillis()) != null) open(key, Opened.Darts(b.sides.map { it.name }.toSet())) }
                        } }
                        SportKind.MOTORSPORT -> StatsRow(Leagues.f1.name) { RaceCards(board, start, place) { key, part -> if (board != null) open(key, Opened.Race(part)) } }
                        else -> StatsRow(stringResource(nameOf(k))) {
                            LeagueCards(k, leagues(k), facts, follows.map { it.key }.toSet(), start, place, { key, l, g -> open(key, Opened.OfLeague(l, g)) }) { key -> open(key, Opened.Choosing(k)) }
                        }
                    }
                }
            }
        } }
    }
    when (val o = opened) {
        null -> Unit
        is Opened.OfLeague -> LeaguePanel(o.league, facts[o.league.code], o.group, follows.map { it.key }.toSet()) { opened = null }
        is Opened.Choosing -> ChooseLeagues(o.kind, leagues(o.kind).map { it.code }.toSet(), clubs[o.kind].orEmpty()) { opened = null }
        is Opened.Darts -> worlds?.let { t -> t.event(System.currentTimeMillis())?.let { e ->
            PanelOver({ opened = null }) { TournamentPanel(LiveSport.Match(e, emptyList()), channels = false, players = o.players, solid = true) }
        } }
        is Opened.OfMatch -> PanelOver({ opened = null }) { MatchPanel(LiveSport.Match(o.event, emptyList()), solid = true) }
        is Opened.OfClub -> ClubPanel(o.club, season[o.club.key]) { opened = null }
        is Opened.Race -> board?.let { SeasonPanel(it, o.part) { opened = null } }
    }
}

/** The tile the remote goes back to while a panel closes: a row then lets it through instead of sending it to its first tile. */
private val LocalBack = compositionLocalOf<FocusRequester?> { null }

private const val WAIT = 2_500L

/** Above the title of the row at the top. */
private const val ROW_TOP = 6

/** The sports with something to show, in the order of the page. */
private val SHOWN = listOf(SportKind.DARTS, SportKind.FOOTBALL, SportKind.MOTORSPORT) + StatsLeagues.SPORTS.drop(1)

@Composable
private fun StatsRow(title: String, content: @Composable () -> Unit) {
    Column(Modifier.fillMaxWidth().padding(bottom = ROW_PAD_BOTTOM.dp)) {
        Box(Modifier.height(ROW_TITLE_H.dp).padding(start = EDGE), contentAlignment = Alignment.CenterStart) {
            Text(title, style = MaterialTheme.typography.titleLarge.copy(fontSize = ROW_TITLE_SP.sp), color = Ink.Text, maxLines = 1)
        }
        Box(Modifier.padding(top = ROW_PAD_TOP.dp)) { content() }
    }
}

/** A card of the page: the colour of its league, running into the night of the app. */
@Composable
private fun StatsCard(colour: Color, onClick: () -> Unit, modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    Tile(onClick, modifier.size(CARD_W, CARD_H).focusRing(true), scale = 1f, ring = false, color = Color.Transparent, focusedColor = Color.Transparent) {
        Box(Modifier.fillMaxSize().background(Brush.linearGradient(0f to colour, 0.62f to Night)).border(1.dp, Color.White.copy(alpha = 0.08f), RoundedCornerShape(CORNER))
            .padding(horizontal = 14.dp, vertical = 11.dp)) { content() }
    }
}

private val Night = Color(0xFF12123A)

/** The cards of a sport, side by side. Coming in from another row goes to the first one, which is to have the requester. */
@Composable
private fun CardRow(content: LazyListScope.(inner: FocusRequester) -> Unit) {
    val inner = remember { FocusRequester() }
    WithPivot(EDGE) {
        LazyRow(Modifier.fillMaxWidth().focusRestorer(LocalBack.current ?: inner).focusGroup(), contentPadding = PaddingValues(horizontal = EDGE), horizontalArrangement = Arrangement.spacedBy(12.dp)) { content(inner) }
    }
}

@Composable
private fun LeagueCards(kind: SportKind, leagues: List<League>, facts: Map<String, LeagueFacts>, mine: Set<String>, first: Modifier, place: (String) -> Modifier,
                        onOpen: (String, League, Int?) -> Unit, onChoose: (String) -> Unit) {
    val all = StatsLeagues.of(kind)
    // The halves of an American league are a card each: they have a table of their own.
    val cards = leagues.flatMap { l -> if (facts[l.code]?.tables?.size == 2) listOf(l to 0, l to 1) else listOf(l to null) }
    val keyOf = { (l, g): Pair<League, Int?> -> l.code + (g?.takeIf { it > 0 } ?: "") }
    val choose = "choose ${kind.name}"
    CardRow { inner ->
        itemsIndexed(cards, key = { _, it -> keyOf(it) }) { i, card ->
            val (l, g) = card
            StatsCard(colourOf(l), { onOpen(keyOf(card), l, g) }, (if (i == 0) first.focusRequester(inner) else Modifier).then(place(keyOf(card)))) { LeagueCard(l, facts[l.code], g, mine) }
        }
        if (all.size > 1) item(key = choose) {
            Tile({ onChoose(choose) }, (if (cards.isEmpty()) first.focusRequester(inner) else Modifier).then(place(choose)).size(129.dp, CARD_H).focusRing(true), scale = 1f, ring = false, color = CalmTile, focusedColor = CalmTileHi) {
                Column(Modifier.fillMaxSize().padding(horizontal = 8.dp), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
                    Icon(Sym.List.vector(), null, tint = Ink.Soft, modifier = Modifier.size(22.dp))
                    Text(stringResource(R.string.sport_stats_choose), style = small(14), color = Ink.Text, maxLines = 2, textAlign = TextAlign.Center, modifier = Modifier.padding(top = 10.dp))
                    Text(stringResource(R.string.sport_stats_n_on, leagues.size, all.size), style = small(11), color = Ink.Muted, maxLines = 1, modifier = Modifier.padding(top = 3.dp))
                }
            }
        }
    }
}

/** A match of today: its competition and how far it is, the two clubs, and the channel it is on. */
@Composable
private fun MatchCard(e: SportEvent, channel: String?) {
    val shown = scoreShown(e)
    Column(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().height(26.dp), verticalAlignment = Alignment.CenterVertically) {
            LeagueLogo(Leagues.of(e.league), size = 20.dp)
            Text(e.leagueName, style = small(12), color = Ink.Soft, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f).padding(horizontal = 8.dp))
            Text(when (e.state) {
                EventState.PRE -> hm(e.start)
                EventState.LIVE -> e.clock.takeIf { shown && it.isNotEmpty() } ?: stringResource(R.string.live_badge)
                EventState.DONE -> stringResource(R.string.match_done)
            }, style = small(12, FontWeight.SemiBold), color = when (e.state) { EventState.LIVE -> LiveRed; EventState.PRE -> Ink.Text; else -> Ink.Muted }, maxLines = 1)
        }
        Spacer(Modifier.height(8.dp))
        for (t in listOfNotNull(e.home, e.away)) SideLine(t, if (shown && e.state != EventState.PRE) "${t.score ?: 0}" else "")
        Spacer(Modifier.weight(1f))
        if (channel != null) CardFoot(channel)
    }
}

@Composable
private fun SideLine(t: Team, score: String) {
    Row(Modifier.fillMaxWidth().height(32.dp), verticalAlignment = Alignment.CenterVertically) {
        AsyncImage(t.logo, null, contentScale = ContentScale.Fit, modifier = Modifier.size(24.dp))
        Text(t.shortName, style = small(15, FontWeight.SemiBold), color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f).padding(start = 10.dp, end = 6.dp))
        Text(score, style = small(17, FontWeight.Bold), color = Ink.Text, maxLines = 1)
    }
}

/** A followed club: where it stands, its last matches and the next one. */
@Composable
private fun ClubCard(club: Club, facts: ClubFacts?) {
    Column(Modifier.fillMaxSize()) {
        Row(Modifier.height(34.dp), verticalAlignment = Alignment.CenterVertically) {
            AsyncImage(club.logo, null, contentScale = ContentScale.Fit, modifier = Modifier.size(30.dp))
            Column(Modifier.padding(start = 9.dp)) {
                Text(club.name, style = small(14, FontWeight.SemiBold), color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(placeOf(club, facts), style = small(11), color = Ink.Soft, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
        Spacer(Modifier.height(3.dp))
        for (e in Clubs.results(facts?.season.orEmpty()).take(3)) EventLine(e)
        Spacer(Modifier.weight(1f))
        Clubs.coming(facts?.season.orEmpty()).firstOrNull()?.let { CardFoot(stringResource(R.string.sport_stats_next, it.home?.shortName + " – " + it.away?.shortName), " · " + whenOf(it.start)) }
    }
}

/** "NBA East": a half by its short name, a group of a tournament by its own. */
private fun titleOf(l: League, g: TableGroup?): String = if (g == null) l.name else l.name + " " + g.short

@Composable
private fun LeagueCard(l: League, facts: LeagueFacts?, group: Int?, mine: Set<String>) {
    val table = facts?.tables?.let { t -> if (group != null) t.getOrNull(group) else t.firstOrNull { g -> g.rows.any { isMine(l, it, mine) } } ?: t.firstOrNull() }
    Column(Modifier.fillMaxSize()) {
        Row(Modifier.height(26.dp), verticalAlignment = Alignment.CenterVertically) {
            LeagueLogo(l, size = 24.dp)
            Text(titleOf(l, table?.takeIf { group != null }), style = small(14, FontWeight.SemiBold), color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(start = 8.dp))
        }
        Spacer(Modifier.height(4.dp))
        when {
            facts == null -> Unit
            table != null -> for (r in top(table.rows, l, mine)) TableLine(r.rank, r.logo, r.shortName, figure(l.kind, r), isMine(l, r, mine))
            facts.round.isNotEmpty() -> for (e in facts.round.take(3)) EventLine(e)
            else -> Text(stringResource(R.string.sport_stats_nothing), style = small(12), color = Ink.Muted, maxLines = 3)
        }
        Spacer(Modifier.weight(1f))
        when {
            table == null -> Unit
            wonLost(l.kind) -> CardFoot(stringResource(R.string.sport_stats_won_lost))
            else -> next(facts.round, l, mine)?.let { CardFoot(stringResource(R.string.sport_stats_next, it.home?.shortName + " – " + it.away?.shortName), " · " + whenOf(it.start)) }
        }
    }
}

/** [end] stays when [text] is too long. */
@Composable
private fun CardFoot(text: String, end: String = "") {
    Box(Modifier.fillMaxWidth().height(1.dp).background(Color.White.copy(alpha = 0.08f)))
    Row(Modifier.padding(top = 5.dp)) {
        Text(text, style = small(11), color = Ink.Muted, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
        Text(end, style = small(11), color = Ink.Muted, maxLines = 1)
    }
}

/** The first three, with a followed club further down in place of the third. */
private fun top(rows: List<TableRow>, l: League, mine: Set<String>): List<TableRow> {
    val own = rows.drop(3).firstOrNull { isMine(l, it, mine) } ?: return rows.take(3)
    return if (rows.take(3).any { isMine(l, it, mine) }) rows.take(3) else rows.take(2) + own
}

private fun isMine(l: League, r: TableRow, mine: Set<String>): Boolean = "${l.kind.name}:${r.teamId}" in mine

/** The match to come: that of a followed club when there is one. */
private fun next(round: List<SportEvent>, l: League, mine: Set<String>): SportEvent? {
    val coming = round.filter { it.state == EventState.PRE && it.home != null && it.away != null }.sortedBy { it.start }
    return coming.firstOrNull { e -> listOfNotNull(e.home, e.away).any { Follows.key(l.kind, it) in mine } } ?: coming.firstOrNull()
}

/** Basketball and American football are told by matches won and lost, not by points. */
private fun wonLost(k: SportKind): Boolean = k == SportKind.BASKETBALL || k == SportKind.AMERICAN_FOOTBALL

private fun figure(k: SportKind, r: TableRow): String = if (wonLost(k)) "${r.won}–${r.lost}" else "${r.points}"

@Composable
private fun TableLine(rank: Int, logo: String?, name: String, figure: String, mine: Boolean, picture: (@Composable () -> Unit)? = null) {
    Row(Modifier.fillMaxWidth().height(25.dp), verticalAlignment = Alignment.CenterVertically) {
        Text("$rank", style = small(12), color = Ink.Muted, maxLines = 1, modifier = Modifier.width(17.dp))
        if (picture != null) picture() else AsyncImage(logo, null, contentScale = ContentScale.Fit, modifier = Modifier.size(18.dp))
        Text(name, style = small(12, if (mine) FontWeight.Bold else FontWeight.Normal), color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f).padding(start = 8.dp, end = 6.dp))
        Text(figure, style = small(12, FontWeight.SemiBold), color = Ink.Text, maxLines = 1)
    }
}

/** A match of a cup, which has no table. */
@Composable
private fun EventLine(e: SportEvent) {
    Row(Modifier.fillMaxWidth().height(25.dp), verticalAlignment = Alignment.CenterVertically) {
        Text("${e.home?.shortName.orEmpty()} – ${e.away?.shortName.orEmpty()}", style = small(12), color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f).padding(end = 6.dp))
        Text(outcome(e) ?: whenOf(e.start), style = small(11), color = Ink.Muted, maxLines = 1)
    }
}

/** "2 – 1" once it may be seen, "Full time" when it may not; null before the start. */
@Composable
private fun outcome(e: SportEvent): String? = when {
    e.state == EventState.PRE -> null
    scoreShown(e) -> "${e.home?.score ?: 0} – ${e.away?.score ?: 0}"
    e.state == EventState.LIVE -> stringResource(R.string.live_badge)
    else -> stringResource(R.string.match_done)
}

private val zone = ZoneId.systemDefault()
internal fun dateOf(ms: Long): LocalDate = Instant.ofEpochMilli(ms).atZone(zone).toLocalDate()

/** "today", "tomorrow", "Fri 8 Jan". */
@Composable
internal fun dayName(ms: Long): String {
    val day = dateOf(ms)
    val today = LocalDate.now(zone)
    return when (day) {
        today -> stringResource(R.string.today)
        today.plusDays(1) -> stringResource(R.string.tomorrow).trim()
        today.minusDays(1) -> stringResource(R.string.yesterday).trim()
        else -> shortDate(day)
    }
}

/** When on a card, which has room for little: the time for today, the day for later. */
@Composable
private fun whenOf(ms: Long): String = if (dateOf(ms) == LocalDate.now(zone)) hm(ms) else dayName(ms)

/** The colour a league is known by. */
internal fun colourOf(l: League): Color = when (l.code) {
    "ned.1" -> Color(0xFF3B1A52)
    "ned.2" -> Color(0xFF4A2A14)
    "ned.cup" -> Color(0xFF5A2A10)
    "eng.1" -> Color(0xFF3A1550)
    "esp.1" -> Color(0xFF52201E)
    "ger.1" -> Color(0xFF521420)
    "ita.1" -> Color(0xFF12405E)
    "fra.1" -> Color(0xFF1C3A4A)
    "uefa.champions" -> Color(0xFF16306E)
    "uefa.europa" -> Color(0xFF5A3210)
    "uefa.europa.conf" -> Color(0xFF12482E)
    "uefa.nations" -> Color(0xFF1E3A5E)
    "f1" -> Color(0xFF4A1420)
    "nba" -> Color(0xFF1B2F63)
    "nfl" -> Color(0xFF14294E)
    "nhl" -> Color(0xFF2A3440)
    else -> Color(0xFF173F34)
}

// Darts

/** Its matches with both players known, in the order they are played. */
private fun pairs(t: Tournament): List<Bout> = t.sessions.flatMap { it.bouts }.filter { it.one != null && it.two != null }.sortedBy { it.start }

/** The world championship across the page: the matches around now, with the players. Each is a button; coming in goes to the one played now or next. */
@Composable
private fun DartsCard(t: Tournament, first: Modifier, place: (String) -> Modifier, onOpen: (String, Bout) -> Unit) {
    val c = rememberContainer()
    val all = pairs(t)
    val next = all.indexOfFirst { it.state != EventState.DONE }
    val shown = if (next < 0) all.takeLast(4) else all.drop((next - 2).coerceIn(0, (all.size - 4).coerceAtLeast(0))).take(4)
    val names = shown.flatMap { b -> b.sides.map { it.name } }
    val faces by produceState(emptyMap<String, Face>(), names) { value = c.sport.faces(names) }
    val inner = remember { FocusRequester() }
    val start = all.getOrNull(next) ?: shown.lastOrNull()
    Box(Modifier.padding(horizontal = EDGE).fillMaxWidth().height(160.dp).scrollsWhole()) {
        Column(Modifier.fillMaxSize().clip(RoundedCornerShape(CORNER)).background(HeaderGreen).border(1.dp, Color.White.copy(alpha = 0.08f), RoundedCornerShape(CORNER)).padding(14.dp)) {
            Row(Modifier.fillMaxWidth().height(28.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(t.name, style = small(18, FontWeight.SemiBold), color = Ink.Text, maxLines = 1)
                all.getOrNull(next)?.let { b ->
                    Text(stageName(b) + " · " + if (b.state == EventState.LIVE) stringResource(R.string.live_badge) else startText(t, b), style = small(12), color = Ink.Soft, maxLines = 1, modifier = Modifier.padding(start = 12.dp))
                }
            }
            Row(Modifier.fillMaxWidth().weight(1f).padding(top = 8.dp).focusRestorer(LocalBack.current ?: inner).focusGroup(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                for (b in shown) {
                    val key = "darts ${b.id}"
                    Tile({ onOpen(key, b) }, (if (b === start) first.focusRequester(inner) else Modifier).then(place(key)).weight(1f).fillMaxHeight().focusRing(true, 10.dp),
                        shape = RoundedCornerShape(10.dp), scale = 1f, ring = false, color = Color.Black.copy(alpha = 0.24f), focusedColor = Color.Black.copy(alpha = 0.4f)) { BoutBox(b, t, faces) }
                }
            }
        }
    }
}

@Composable
private fun BoutBox(b: Bout, t: Tournament, faces: Map<String, Face>) {
    val one = b.one ?: return
    val two = b.two ?: return
    Row(Modifier.fillMaxSize().padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Thrower(one, faces[one.name], b.state == EventState.DONE && two.winner)
        Column(Modifier.weight(1f), horizontalAlignment = Alignment.CenterHorizontally) {
            Text(if (b.state == EventState.PRE) stringResource(R.string.versus) else "${one.score ?: 0} – ${two.score ?: 0}", style = small(16, FontWeight.Bold), color = Ink.Text, maxLines = 1)
            Text(when (b.state) {
                EventState.PRE -> startText(t, b)
                EventState.LIVE -> stringResource(R.string.live_badge)
                EventState.DONE -> stringResource(R.string.match_done)
            }, style = small(10), color = Ink.Soft, maxLines = 2, textAlign = TextAlign.Center, overflow = TextOverflow.Ellipsis)
        }
        Thrower(two, faces[two.name], b.state == EventState.DONE && one.winner)
    }
}

@Composable
private fun Thrower(s: Side, face: Face?, lost: Boolean) {
    Column(Modifier.width(62.dp).alpha(if (lost) 0.5f else 1f), horizontalAlignment = Alignment.CenterHorizontally) {
        Box(Modifier.size(46.dp).clip(CircleShape).background(Color.White.copy(alpha = 0.10f)), contentAlignment = Alignment.Center) {
            if (face != null) AsyncImage(face.url, null, contentScale = ContentScale.Crop, alignment = BiasAlignment(0f, -0.76f), modifier = Modifier.fillMaxSize())
            else Text(s.last.take(1), style = small(18, FontWeight.Bold), color = Ink.Soft)
        }
        Text(s.last, style = small(11, FontWeight.Medium), color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 4.dp))
    }
}

// Formula 1

@Composable
private fun RaceCards(board: RaceBoard?, first: Modifier, place: (String) -> Modifier, onOpen: (String, RacePart) -> Unit) {
    val red = Color(0xFF4A1420)
    val race = board?.race
    val foot = if (board?.over == true) stringResource(R.string.sport_stats_final) else null
    CardRow { inner ->
        item(key = "drivers") { StatsCard(red, { onOpen("drivers", RacePart.DRIVERS) }, first.focusRequester(inner).then(place("drivers"))) {
            RaceCard(stringResource(R.string.sport_stats_drivers), foot) {
                for (d in board?.standings?.drivers.orEmpty().take(3)) TableLine(d.rank, null, d.name, "${d.points}", false) { DriverDot(d.name, board?.team(d.name)?.colour?.let { Color(it) } ?: Ink.Muted) }
            }
        } }
        item(key = "teams") { StatsCard(red, { onOpen("teams", RacePart.TEAMS) }, place("teams")) {
            RaceCard(stringResource(R.string.sport_stats_teams), foot) {
                for (d in board?.standings?.constructors.orEmpty().take(3)) TableLine(d.rank, null, d.name, "${d.points}", false) {
                    Box(Modifier.padding(horizontal = 4.dp).size(10.dp).clip(CircleShape).background(RaceTeam.of(d.name)?.colour?.let { Color(it) } ?: Ink.Muted))
                }
            }
        } }
        if (race != null) item(key = "next") { StatsCard(red, { onOpen("next", RacePart.WEEKEND) }, place("next")) {
            val days = board.weekend
            RaceCard(stringResource(if (race.state == EventState.DONE) R.string.sport_stats_last_race else R.string.sport_stats_next_race), span(days.minOf { it.start }, days.maxOf { it.start })) {
                Text(race.f1?.grandPrix.orEmpty(), style = small(17, FontWeight.SemiBold), color = Ink.Text, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 4.dp))
                race.f1?.circuit?.let { Text(it, style = small(12), color = Ink.Soft, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 3.dp)) }
                Text(dayName(race.start) + " · " + hm(race.start), style = small(13, FontWeight.SemiBold), color = Ink.Text, maxLines = 1, modifier = Modifier.padding(top = 4.dp))
            }
        } }
    }
}

@Composable
private fun RaceCard(title: String, foot: String?, content: @Composable () -> Unit) {
    Column(Modifier.fillMaxSize()) {
        Row(Modifier.height(26.dp), verticalAlignment = Alignment.CenterVertically) {
            LeagueLogo(Leagues.f1, size = 24.dp)
            Text(title, style = small(14, FontWeight.SemiBold), color = Ink.Text, maxLines = 1, modifier = Modifier.padding(start = 8.dp))
        }
        Spacer(Modifier.height(4.dp))
        content()
        Spacer(Modifier.weight(1f))
        if (foot != null) CardFoot(foot)
    }
}

/** "12 – 14 March". */
private fun span(from: Long, to: Long): String {
    val a = dateOf(from)
    val b = dateOf(to)
    val full = DateTimeFormatter.ofPattern("d MMMM", AppLanguage.locale)
    return if (a == b) b.format(full) else if (a.month == b.month) "${a.dayOfMonth} – ${b.format(full)}" else "${a.format(full)} – ${b.format(full)}"
}

// Which leagues

/** Every league of [kind] with a switch: what the page shows of it. [clubs]: the followed club that plays in one. */
@Composable
private fun ChooseLeagues(kind: SportKind, on: Set<String>, clubs: Map<String, String>, onDone: () -> Unit) {
    val c = rememberContainer()
    val scope = androidx.compose.runtime.rememberCoroutineScope()
    val follows by c.follows.mine.collectAsState()
    val first = remember { FocusRequester() }
    LaunchedEffect(Unit) { delay(80); runCatching { first.requestFocus() } }
    val all = StatsLeagues.of(kind)
    val parts = if (kind != SportKind.FOOTBALL) listOf(null to all) else listOf(
        R.string.sport_stats_netherlands to all.filter { it.code.startsWith("ned.") },
        R.string.sport_stats_europe to all.filter { it.code.startsWith("uefa.") },
        R.string.sport_stats_countries to all.filterNot { it.code.startsWith("ned.") || it.code.startsWith("uefa.") },
    )
    PanelOver(onDone) {
        LazyColumn(Modifier.floatingPanel(400.dp, solid = true), contentPadding = PaddingValues(18.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            item { PanelHeader(stringResource(R.string.sport_stats_choose), stringResource(R.string.sport_stats_choose_line)) }
            for ((name, leagues) in parts) {
                if (name != null) item { PanelSection(stringResource(name)) }
                items(leagues, key = { it.code }) { l ->
                    val followed = follows.any { Follows.leagueOf(it)?.code == l.code }
                    ChoiceRow(l.name, false, { scope.launch { c.statsLeagues.set(l.code, l.code !in on) } },
                        if (l == parts.first().second.first()) Modifier.focusRequester(first) else Modifier,
                        value = if (followed) stringResource(R.string.sport_stats_following) else clubs[l.code]?.let { stringResource(R.string.sport_stats_follow, it) }, toggle = l.code in on, leading = { LeagueLogo(l, size = 22.dp) })
                }
            }
        }
    }
}
