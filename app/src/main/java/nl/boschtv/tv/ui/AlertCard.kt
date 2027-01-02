package nl.boschtv.tv.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.tv.material3.Icon
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import coil.compose.AsyncImage
import nl.boschtv.tv.R
import nl.boschtv.tv.data.sport.Bout
import nl.boschtv.tv.data.sport.Circuits
import nl.boschtv.tv.data.sport.EventState
import nl.boschtv.tv.data.sport.Face
import nl.boschtv.tv.data.sport.Goal
import nl.boschtv.tv.data.sport.Leagues
import nl.boschtv.tv.data.sport.MatchAlerts
import nl.boschtv.tv.data.sport.MatchAlerts.Change
import nl.boschtv.tv.data.sport.RaceBoard
import nl.boschtv.tv.data.sport.Scores
import nl.boschtv.tv.data.sport.SportEvent
import nl.boschtv.tv.data.sport.SportKind
import nl.boschtv.tv.data.sport.SportTile
import nl.boschtv.tv.data.sport.Team
import nl.boschtv.tv.player.hm

/* A match alert on screen, looking like the top of the match's own panel: as a card, or as one small line. */

/** An alert in the words of its card: what happened ("⚽ Goal"), and who or what it is about ("23' Bakker"). */
internal fun alertWords(a: MatchAlerts.Alert): Pair<String, String> {
    val e = a.event
    return when (val c = a.change) {
        Change.Soon -> Texts.get(R.string.reminder_now, hm(e.start)) to about(e)
        Change.KickOff -> Texts.get(if (e.f1 != null || e.tournament != null) R.string.alert_started else R.string.alert_kickoff) to about(e)
        // Who, when ESPN has said; until then whose goal it is.
        is Change.Scored -> "⚽ ${Texts.get(R.string.alert_goal)}" to
            if (c.moment.player.isNotBlank()) goalText(Goal(c.moment.minute, c.moment.player, c.moment.home, c.moment.penalty, c.moment.ownGoal))
            else (if (c.moment.home) e.home else e.away)?.name ?: about(e)
        is Change.SentOff -> "🟥 ${Texts.get(R.string.alert_red_card)}" to
            listOf(c.moment.minute, c.moment.player.ifBlank { (if (c.moment.home) e.home else e.away)?.name.orEmpty() }).filter { it.isNotBlank() }.joinToString(" ")
        Change.HalfTime -> Texts.get(R.string.break_half_time) to about(e)
        Change.Resumed -> Texts.get(R.string.alert_second_half) to about(e)
        Change.FullTime -> Texts.get(R.string.break_full_time) to about(e)
        is Change.Finished -> (c.winner?.let { Texts.get(R.string.alert_won, it.name) } ?: Texts.get(R.string.break_full_time)) to about(e)
    }
}

/** The darts match an evening is about, whose players are on the card. */
internal fun boutOf(e: SportEvent): Bout? = e.tournament?.takeIf { it.kind == SportKind.DARTS }?.featured(System.currentTimeMillis())?.takeIf { it.one != null && it.two != null }

private fun about(e: SportEvent): String = boutOf(e)?.let { b -> b.sides.joinToString(" - ") { it.name } } ?: e.title

/** What stands between the two sides: their score, or "vs" before the start and when it was asked for without the score. */
private fun scoreOf(a: MatchAlerts.Alert): Pair<String, String>? {
    val e = a.event
    if (!a.score || a.change == Change.Soon || a.change == Change.KickOff || !Scores.visible(e)) return null
    val b = boutOf(e)
    val (one, two) = if (b != null) b.one?.score to b.two?.score else e.home?.score to e.away?.score
    return if (one == null || two == null) null else "$one" to "$two"
}

/** True: it happened to the home side; null when it is about both. */
private fun sideOf(a: MatchAlerts.Alert): Boolean? = MatchAlerts.momentOf(a.change)?.home

/** An alert as a card: the match with its score on top, and who, where and what OK does ([opens]) underneath. */
@Composable
fun AlertCard(a: MatchAlerts.Alert, opens: Boolean, modifier: Modifier = Modifier) {
    val (what, who) = alertWords(a)
    val e = a.event
    val league = remember(e.league) { Leagues.of(e.league) }
    val bout = remember(a) { boutOf(e) }
    val c = rememberContainer()
    val faces by produceState(emptyMap<String, Face>(), bout) { if (bout != null) value = c.sport.faces(bout.sides.map { it.name }) }
    Column(modifier.padding(28.dp).width(400.dp).clip(RoundedCornerShape(12.dp)).background(Ink.Bg.copy(alpha = 0.95f))) {
        Box(Modifier.fillMaxWidth().height(104.dp).clipToBounds()) {
            when {
                e.home != null && e.away != null -> ClubsBehind(e.home, e.away, sideOf(a))
                bout != null -> {
                    Box(Modifier.fillMaxSize().background(look(SportKind.DARTS)))
                    PlayerPhoto(bout.one!!, faces[bout.one.name], right = false, lost = false, Modifier.align(Alignment.CenterStart).width(112.dp).fillMaxHeight(), foot = false)
                    PlayerPhoto(bout.two!!, faces[bout.two.name], right = true, lost = false, Modifier.align(Alignment.CenterEnd).width(112.dp).fillMaxHeight(), foot = false)
                }
                else -> return@Box Alone(a, what)
            }
            // A goal changes one of the two numbers; a red card neither.
            Middle(what, scoreOf(a), sideOf(a).takeIf { a.change is Change.Scored }, Modifier.align(Alignment.Center))
        }
        Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 11.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text(who, style = MaterialTheme.typography.titleSmall, color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    LeagueLogo(league, SportTile.kindOf(e), 20.dp)
                    Text(listOfNotNull(sportLabel(e).takeIf { it.isNotBlank() }, a.channel?.name?.takeIf { a.sure }).joinToString(" · "),
                        style = MaterialTheme.typography.bodySmall, color = Ink.Soft, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                // A photo that is free to use names who made it.
                if (faces.isNotEmpty()) Text(stringResource(R.string.photos_by, faces.values.map { "${it.by} (${it.licence})" }.distinct().joinToString(", ")),
                    style = small(8), color = Ink.Muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            if (opens) OkHint(stringResource(if (MatchAlerts.momentOf(a.change) != null && a.channel?.archive == true) R.string.match_moments else R.string.watch_now))
        }
    }
}

/** What happened, over the score; the number of the side that scored ([home]) stands out. */
@Composable
private fun Middle(what: String, score: Pair<String, String>?, home: Boolean?, modifier: Modifier) {
    Column(modifier.width(168.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Text(what, style = small(13, FontWeight.SemiBold), color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis)
        if (score == null) Text(stringResource(R.string.versus), style = small(30, FontWeight.Bold), color = Ink.Text, maxLines = 1)
        else Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(score.first, style = small(42, FontWeight.Bold), color = Ink.Text.copy(alpha = if (home == false) 0.5f else 1f), maxLines = 1)
            Text("–", style = small(42, FontWeight.Bold), color = Ink.Text.copy(alpha = 0.5f), maxLines = 1)
            Text(score.second, style = small(42, FontWeight.Bold), color = Ink.Text.copy(alpha = if (home == true) 0.5f else 1f), maxLines = 1)
        }
    }
}

/** Both clubs in their own colours; when it is about one of them ([home]), the other one steps back. */
@Composable
private fun BoxScope.ClubsBehind(one: Team, two: Team, home: Boolean?, /** Their colours run out at the bottom, into what is under it. */ fades: Boolean = false) {
    val (left, right) = remember(one, two, home) { clubColours(one, two, home) }
    Box(Modifier.fillMaxSize().then(if (fades) Modifier.fadesDown(0.45f) else Modifier)) {
        Box(Modifier.fillMaxSize().halves(left, right, line = false))
        if (home != false) FaintCrest(one, Modifier.align(Alignment.CenterStart).offset(x = (-58).dp))
        if (home != true) FaintCrest(two, Modifier.align(Alignment.CenterEnd).offset(x = 58.dp))
    }
    Club(one, home == false, Modifier.align(Alignment.CenterStart).padding(start = 10.dp))
    Club(two, home == true, Modifier.align(Alignment.CenterEnd).padding(end = 10.dp))
}

/** The top of a panel about a match: both clubs on their own colours, with [large] (when it starts, or the score) and [line] between them. */
@Composable
internal fun ClubsHeader(one: Team, two: Team, large: String, line: String?, side: Dp = 18.dp) {
    Box(Modifier.edgeToEdge(side).fillMaxWidth().padding(bottom = 6.dp).height(124.dp).clipToBounds()) {
        ClubsBehind(one, two, null, fades = true)
        Column(Modifier.align(Alignment.Center).width(140.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Text(large, style = small(30, FontWeight.Bold), color = Ink.Text, maxLines = 1)
            if (!line.isNullOrBlank()) Text(line, style = small(12), color = Ink.Text.copy(alpha = 0.85f), textAlign = TextAlign.Center, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
    }
}

/** When [e] starts; once it is on its score, unless scores are hidden. */
@Composable
internal fun startOrScore(e: SportEvent): String {
    val one = e.home?.score
    val two = e.away?.score
    return when {
        e.state == EventState.PRE || e.start > System.currentTimeMillis() -> hm(e.start)
        one != null && two != null && Scores.visible(e) -> "$one – $two"
        else -> stringResource(R.string.versus)
    }
}

internal fun clubColours(one: Team, two: Team, home: Boolean?): Pair<Color, Color> {
    val (h, a) = SportTile.colours(one, two)
    return colourOf(if (home == false) SportTile.faded(h) else h) to colourOf(if (home == true) SportTile.faded(a) else a)
}

/** A crest on a soft light patch, so a dark one stands out on a dark half too, with the club's short name under it. */
@Composable
private fun Club(t: Team, back: Boolean, modifier: Modifier) {
    Column(modifier.width(100.dp).alpha(if (back) 0.5f else 1f), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(5.dp)) {
        if (t.logo != null) Box(Modifier.size(56.dp), contentAlignment = Alignment.Center) {
            Box(Modifier.requiredSize(84.dp).background(Brush.radialGradient(listOf(Color(0x3DFFFFFF), Color(0x00FFFFFF)))))
            AsyncImage(t.logo, null, contentScale = ContentScale.Fit, modifier = Modifier.size(56.dp))
        }
        Text(t.shortName.ifBlank { t.name }, style = small(11, FontWeight.Medium), color = Ink.Text, textAlign = TextAlign.Center, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

/** A race, or a day without two sides to show: what happened large, beside the winner or the sport's own design. */
@Composable
private fun BoxScope.Alone(a: MatchAlerts.Alert, what: String) {
    val e = a.event
    val kind = SportTile.kindOf(e)
    val circuit = remember(e.f1?.circuit, e.f1?.grandPrix) { e.f1?.let { Circuits.of(it.circuit, it.grandPrix) } }
    val photo = remember(a) { (a.change as? Change.Finished)?.winner?.let { RaceBoard.photo(it.name) } }
    Box(Modifier.fillMaxSize().background(look(kind)))
    if (circuit != null) CircuitLine(circuit, Modifier.align(Alignment.CenterEnd).offset(x = (-14).dp).size(if (photo != null) 72.dp else 130.dp, 80.dp), Color(0x4DFFFFFF), 2.dp)
    else Icon(signOf(kind).vector(true), null, Modifier.align(Alignment.CenterEnd).offset(x = 14.dp).requiredSize(130.dp), tint = Color(0x26FFFFFF))
    if (photo != null) DriverPhoto(photo, Modifier.align(Alignment.BottomStart).padding(start = 8.dp).size(104.dp))
    Text(what, style = small(22, FontWeight.Bold), color = Ink.Text, maxLines = 2, overflow = TextOverflow.Ellipsis,
        modifier = Modifier.align(Alignment.CenterStart).padding(start = if (photo != null) 124.dp else 18.dp).width(if (photo != null) 190.dp else 230.dp))
}

/** An alert as one small line: the two crests with the score on their own colours, what happened and who. Nothing to press. */
@Composable
fun AlertLine(a: MatchAlerts.Alert, modifier: Modifier = Modifier) {
    val (what, who) = alertWords(a)
    val e = a.event
    val home = sideOf(a)
    Row(modifier.padding(16.dp).widthIn(max = 560.dp).height(36.dp).clip(RoundedCornerShape(10.dp)).background(Ink.Bg.copy(alpha = 0.94f)), verticalAlignment = Alignment.CenterVertically) {
        if (e.home != null && e.away != null) {
            val (left, right) = remember(e, home) { clubColours(e.home, e.away, home) }
            Row(Modifier.fillMaxHeight().halves(left, right, line = false).padding(horizontal = 12.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                SmallCrest(e.home, home == false)
                val s = scoreOf(a)
                Text(if (s == null) stringResource(R.string.versus) else "${s.first} – ${s.second}", style = small(16, FontWeight.Bold), color = Ink.Text, maxLines = 1)
                SmallCrest(e.away, home == true)
            }
        } else Box(Modifier.fillMaxHeight().width(44.dp).background(look(SportTile.kindOf(e))), contentAlignment = Alignment.Center) {
            val photo = remember(a) { (a.change as? Change.Finished)?.winner?.let { RaceBoard.photo(it.name) } }
            if (photo != null) DriverPhoto(photo, Modifier.size(28.dp).clip(CircleShape)) else LeagueLogo(Leagues.of(e.league), SportTile.kindOf(e), 24.dp)
        }
        Row(Modifier.weight(1f, fill = false).padding(horizontal = 14.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(what, style = MaterialTheme.typography.labelLarge, color = Ink.Text, maxLines = 1)
            Text(who, style = MaterialTheme.typography.labelMedium, color = Ink.Soft, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
        }
    }
}

@Composable
private fun SmallCrest(t: Team, back: Boolean, size: Dp = 24.dp) {
    if (t.logo != null) AsyncImage(t.logo, t.name, contentScale = ContentScale.Fit, modifier = Modifier.size(size).alpha(if (back) 0.5f else 1f))
    else Text(t.abbreviation.ifBlank { t.shortName }, style = small(12, FontWeight.SemiBold), color = Ink.Text, maxLines = 1, modifier = Modifier.alpha(if (back) 0.5f else 1f))
}
