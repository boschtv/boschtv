package nl.boschtv.tv.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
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
import nl.boschtv.tv.data.sport.Club
import nl.boschtv.tv.data.sport.ClubPlace
import nl.boschtv.tv.data.sport.Clubs
import nl.boschtv.tv.data.sport.EventState
import nl.boschtv.tv.data.sport.Game
import nl.boschtv.tv.data.sport.LiveSport
import nl.boschtv.tv.data.sport.Member
import nl.boschtv.tv.data.sport.Role
import nl.boschtv.tv.data.sport.Scores
import nl.boschtv.tv.data.sport.SportEvent
import nl.boschtv.tv.data.sport.SportKind

private enum class ClubTab { RESULTS, COMING, SQUAD }

/** What the page knows of a club: where it stands and its season. */
internal class ClubFacts(val place: ClubPlace?, val season: List<SportEvent>)

internal fun colourOf(club: Club): Color = Color(android.graphics.Color.parseColor(club.color))

/** "No. 2 · Eredivisie"; only the league for a club without a place yet. */
@Composable
internal fun placeOf(club: Club, facts: ClubFacts?): String =
    facts?.place?.let { stringResource(R.string.sport_stats_place, it.row.rank, it.league.name) } ?: club.leagues.firstOrNull()?.name.orEmpty()

/** All of one followed club: what it played, what it plays next and who plays there. */
@Composable
internal fun ClubPanel(club: Club, facts: ClubFacts?, onDone: () -> Unit) {
    val c = rememberContainer()
    val season by produceState(facts?.season?.ifEmpty { null }, club) {
        while (true) {
            value = c.sport.season(club)
            if (value.orEmpty().none { it.state == EventState.LIVE }) break
            delay(60_000)
        }
    }
    val squad by produceState(emptyList<Member>(), club) { value = c.sport.squad(club) }
    val tabs = listOfNotNull(
        ClubTab.RESULTS to stringResource(R.string.sport_stats_results),
        ClubTab.COMING to stringResource(R.string.sport_stats_coming),
        (ClubTab.SQUAD to stringResource(R.string.sport_stats_squad)).takeIf { squad.isNotEmpty() },
    )
    var tab by remember { mutableStateOf(ClubTab.RESULTS) }
    var onTabs by remember { mutableStateOf(true) }
    val chip = remember { FocusRequester() }
    var match by remember { mutableStateOf<SportEvent?>(null) }
    var left by remember { mutableStateOf<String?>(null) }
    val line = remember { FocusRequester() }
    LaunchedEffect(match) {
        if (match != null) return@LaunchedEffect
        delay(80)
        runCatching { (if (left != null) line else chip).requestFocus() }
    }
    val lists = remember { ClubTab.entries.associateWith { LazyListState() } }
    val list = lists.getValue(tab)
    val hiding by Scores.hide.collectAsState()
    val opens = club.kind == SportKind.FOOTBALL || Game.has(club.kind)
    val picks = tab != ClubTab.SQUAD && (opens || (tab == ClubTab.RESULTS && hiding))
    PanelOver({ if (match == null) onDone() else match = null }) {
        val open = match
        if (open != null) MatchPanel(LiveSport.Match(open, emptyList()), solid = true)
        else Column(Modifier.floatingPanel(460.dp, solid = true).fillMaxHeight().readsOn(list) { onTabs && !picks }) {
            PanelHead(colourOf(club), club.logo, club.name, placeOf(club, facts)) { AsyncImage(club.logo, null, contentScale = ContentScale.Fit, modifier = Modifier.size(40.dp)) }
            PanelTabs(tabs, tab, chip, { onTabs = it }) { if (tab != it) { tab = it; left = null } }
            LazyColumn(Modifier.fillMaxWidth().weight(1f), state = list, contentPadding = PaddingValues(bottom = 14.dp)) {
                if (tab == ClubTab.SQUAD) {
                    val photos = squad.any { it.photo != null }
                    val scorers = Clubs.scorers(squad)
                    if (scorers.isNotEmpty()) {
                        item(key = "scorers") { MatchSection(stringResource(R.string.sport_stats_scorers)) }
                        items(scorers, key = { "goals ${it.id}" }) { MemberLine(it, photos, "${it.goals}") }
                    }
                    for ((role, members) in squad.groupBy { it.role }.toSortedMap(nullsLast())) {
                        item(key = "role $role") { MatchSection(stringResource(nameOf(role))) }
                        items(members, key = { it.id }) { MemberLine(it, photos, if (role == null) it.position.orEmpty() else "") }
                    }
                } else {
                    val shown = season?.let { if (tab == ClubTab.RESULTS) Clubs.results(it) else Clubs.coming(it) }
                    if (shown != null && shown.isEmpty()) item { Text(stringResource(R.string.sport_stats_nothing), style = small(13), color = Ink.Muted, modifier = Modifier.padding(MatchSide)) }
                    for (e in shown.orEmpty()) {
                        item(key = "day ${e.id}") { MatchSection(dayName(e.start), e.leagueName) }
                        item(key = e.id) {
                            ScoreLine(e, picks, false, if (e.id == left) Modifier.focusRequester(line) else Modifier) { if (opens) { left = e.id; match = e } else Scores.toggle(e) }
                        }
                    }
                }
            }
        }
    }
}

private fun nameOf(role: Role?): Int = when (role) {
    Role.KEEPER -> R.string.sport_stats_keepers
    Role.DEFENDER -> R.string.sport_stats_defenders
    Role.MIDFIELDER -> R.string.sport_stats_midfielders
    Role.FORWARD -> R.string.sport_stats_forwards
    null -> R.string.sport_stats_players
}

/** A player: the number, the photo ([photos]: the club has them) and the name, with [end] at the right. */
@Composable
private fun MemberLine(m: Member, photos: Boolean, end: String) {
    Row(Modifier.fillMaxWidth().height(36.dp).padding(horizontal = MatchSide), verticalAlignment = Alignment.CenterVertically) {
        Text(m.number.orEmpty(), style = small(12), color = Ink.Muted, maxLines = 1, modifier = Modifier.width(26.dp))
        if (photos) Box(Modifier.padding(end = 10.dp).size(28.dp).clip(CircleShape).background(Color.White.copy(alpha = 0.10f)), contentAlignment = Alignment.Center) {
            if (m.photo != null) AsyncImage(m.photo, null, contentScale = ContentScale.Crop, alignment = Alignment.TopCenter, modifier = Modifier.fillMaxSize())
            else Text(m.name.substringAfterLast(' ').take(1), style = small(12, FontWeight.Bold), color = Ink.Soft)
        }
        Text(m.name, style = small(13), color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
        Text(end, style = small(13, FontWeight.SemiBold), color = Ink.Soft, maxLines = 1, textAlign = TextAlign.End, modifier = Modifier.padding(start = 10.dp))
    }
}
