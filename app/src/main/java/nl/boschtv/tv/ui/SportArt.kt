package nl.boschtv.tv.ui

import androidx.annotation.DrawableRes
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.tv.material3.Icon
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import coil.compose.AsyncImage
import nl.boschtv.tv.R
import nl.boschtv.tv.core.GuideGenre
import nl.boschtv.tv.data.db.Airing
import nl.boschtv.tv.data.sport.Circuits
import nl.boschtv.tv.data.sport.EventState
import nl.boschtv.tv.data.sport.LiveSport
import nl.boschtv.tv.data.sport.RaceBoard
import nl.boschtv.tv.data.sport.Side
import nl.boschtv.tv.data.sport.SportEvent
import nl.boschtv.tv.data.sport.SportKind
import nl.boschtv.tv.data.sport.SportTile
import nl.boschtv.tv.data.sport.Team
import nl.boschtv.tv.data.sport.Tournament
import nl.boschtv.tv.player.hm

/**
 * What a sport tile on the Live TV page shows when the guide has no picture: the two clubs in their own
 * colours, the drivers in front, or the sport's own design. The rules (which colours, which sport) are in
 * [SportTile]. Drawn for a tile of [WIDE_W] by [WIDE_H].
 */

/** The sport a programme is about, for its own design; null for anything that is not sport. */
fun sportOf(a: Airing): SportKind? =
    if (!GuideGenre.any(a.genres, GuideGenre.SPORT) || GuideGenre.any(a.genres, GuideGenre.FILM)) null
    else SportTile.kindOf(a.categories.orEmpty().split('|'), a.title, a.subtitle) ?: SportKind.OTHER

/** A match or a session, as a picture. [picture]: the guide's own of a tournament, over the drawn one, which stays when it does not come. */
@Composable
fun SportArt(e: SportEvent, picture: String? = null) {
    if (e.home != null && e.away != null) ClubsArt(e.home, e.away) else if (e.tournament != null) TournamentArt(e.tournament) else RaceArt(e)
    if (picture != null) {
        GuideImage(picture, wide = true, width = 640, modifier = Modifier.fillMaxSize(), contentDescription = e.title)
        Shade(0.55f, 0.75f)
    }
}

/** A tournament or fight night as its poster: the two who meet, large, over the sport's own design. */
@Composable
private fun TournamentArt(t: Tournament) {
    val b = t.featured(System.currentTimeMillis())
    val one = b?.one ?: return KindArt(t.kind)
    val two = b.two ?: return KindArt(t.kind)
    Box(Modifier.fillMaxSize().clipToBounds().background(look(t.kind))) {
        Box(Modifier.fillMaxSize().background(DEEPER))
        FieldLines(t.kind, poster = true)
        Shade(0.55f, 0.5f)
        Column(Modifier.align(Alignment.CenterStart).padding(start = 14.dp, end = 14.dp, top = 12.dp), verticalArrangement = Arrangement.spacedBy(1.dp)) {
            PosterName(one)
            PosterName(two)
        }
    }
}

@Composable
private fun PosterName(s: Side) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(9.dp)) {
        if (s.flag != null) AsyncImage(s.flag, s.country, contentScale = ContentScale.Crop, modifier = Modifier.size(24.dp, 16.dp).clip(RoundedCornerShape(3.dp)))
        Text(s.last.uppercase(), style = MaterialTheme.typography.titleLarge.copy(fontSize = 20.sp, lineHeight = 25.sp, fontWeight = FontWeight.ExtraBold), color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

/** Two halves behind what is in front, leaning over a little: 102 degrees, measured as CSS does. [line]: a light one between them. */
internal fun Modifier.halves(left: Color, right: Color, line: Boolean = true): Modifier = drawBehind {
    val x = 0.9781f
    val y = 0.2079f
    val half = (size.width * x + size.height * y) / 2
    drawRect(Brush.linearGradient(
        0f to left, 0.496f to left, 0.497f to (if (line) HALVES else left), 0.502f to (if (line) HALVES else right), 0.503f to right, 1f to right,
        start = Offset(size.width / 2 - x * half, size.height / 2 - y * half), end = Offset(size.width / 2 + x * half, size.height / 2 + y * half),
    ))
}

/** Each club's half in its own colour, with its crest: large, and once more faint behind it. */
@Composable
private fun ClubsArt(home: Team, away: Team) {
    val (left, right) = remember(home, away) { SportTile.colours(home, away).let { (h, a) -> colourOf(h) to colourOf(a) } }
    Box(Modifier.fillMaxSize().clipToBounds().halves(left, right)) {
        FaintCrest(home, Modifier.align(Alignment.CenterStart).offset(x = (-62).dp))
        FaintCrest(away, Modifier.align(Alignment.CenterEnd).offset(x = 62.dp))
        TileCrest(home, Modifier.align(Alignment.TopStart).offset(x = 6.dp, y = 7.dp))
        TileCrest(away, Modifier.align(Alignment.TopEnd).offset(x = (-6).dp, y = 7.dp))
        Shade(0.45f, 0.72f)
    }
}

/** What the event belongs to: its league or tournament; a night known by its two fighters says what kind of night it is. */
fun sportLabel(e: SportEvent): String = if (e.tournament?.known == false) Texts.get(R.string.fight_night) else e.leagueName

/**
 * A match or session as the big picture at the top of the Live TV page: the clubs' halves with their crests large,
 * a race's circuit, a sport's sign. The left of it fades into the page and carries the text, so all of it stands right.
 * [picture]: as in [SportArt].
 */
@Composable
fun SportWide(e: SportEvent, picture: String? = null) {
    if (e.home != null && e.away != null) {
        val (left, right) = remember(e.home, e.away) { SportTile.colours(e.home, e.away).let { (h, a) -> colourOf(h) to colourOf(a) } }
        BoxWithConstraints(Modifier.fillMaxSize().clipToBounds().drawBehind {
            // Leans over as on the tile, where the part you see is in the middle: two thirds along.
            val lean = size.height * 0.21f
            val mid = size.width * 0.69f
            drawRect(left)
            drawPath(Path().apply { moveTo(mid + lean / 2, 0f); lineTo(size.width, 0f); lineTo(size.width, size.height); lineTo(mid - lean / 2, size.height); close() }, right)
            drawLine(HALVES, Offset(mid + lean / 2, 0f), Offset(mid - lean / 2, size.height), 1.5.dp.toPx())
        }) {
            WideCrest(e.home, maxWidth * 0.53f)
            WideCrest(e.away, maxWidth * 0.85f)
        }
        return
    }
    val kind = e.tournament?.kind ?: SportKind.MOTORSPORT
    val circuit = remember(e.f1?.circuit, e.f1?.grandPrix) { e.f1?.let { Circuits.of(it.circuit, it.grandPrix) } }
    BoxWithConstraints(Modifier.fillMaxSize().clipToBounds().background(look(kind))) {
        if (circuit != null) CircuitLine(circuit, Modifier.align(Alignment.CenterEnd).offset(x = (-50).dp).size(300.dp, 200.dp), Ink.Text, 3.dp)
        else {
            // Its middle where the middle of the two halves is for a match: the left is for the text.
            // A hill or a road would begin with a hard edge in the middle of the picture: the lines come up from the left.
            FieldLines(kind, Modifier.fillMaxSize().offset(x = maxWidth * 0.19f).graphicsLayer { compositingStrategy = CompositingStrategy.Offscreen }.drawWithContent {
                drawContent()
                drawRect(Brush.horizontalGradient(0f to Color.Transparent, 0.22f to Color.Black), blendMode = BlendMode.DstIn)
            })
            Icon(signOf(kind).vector(true), null, Modifier.align(Alignment.Center).offset(x = maxWidth * 0.19f).size(200.dp), tint = Color(0xE6FFFFFF))
        }
        if (picture != null) GuideImage(picture, wide = true, width = 1280, modifier = Modifier.fillMaxSize())
    }
}

/** A crest of 126 dp with its middle [at] so far from the left, and once more faint behind it. */
@Composable
private fun BoxScope.WideCrest(t: Team, at: Dp) {
    if (t.logo != null) AsyncImage(t.logo, null, contentScale = ContentScale.Fit, modifier = Modifier.align(Alignment.CenterStart).offset(x = at - 170.dp).requiredSize(340.dp).alpha(0.08f))
    Box(Modifier.align(Alignment.CenterStart).offset(x = at - 95.dp).size(190.dp).background(Brush.radialGradient(listOf(Color(0x3DFFFFFF), Color(0x00FFFFFF)))), contentAlignment = Alignment.Center) {
        if (t.logo != null) AsyncImage(t.logo, t.name, contentScale = ContentScale.Fit, modifier = Modifier.size(126.dp))
        else Text(t.abbreviation.ifBlank { t.shortName }, style = MaterialTheme.typography.displayMedium, color = Ink.Text, maxLines = 1)
    }
}

/** The line between two clubs. */
private val HALVES = Color(0x59FFFFFF)

@Composable
internal fun FaintCrest(t: Team, modifier: Modifier) {
    if (t.logo != null) AsyncImage(t.logo, null, contentScale = ContentScale.Fit, modifier = modifier.requiredSize(190.dp).alpha(0.1f))
}

/** A crest of 74 dp on a soft light patch, so a dark one stands out on a dark half too; without a crest the club's short name. */
@Composable
private fun TileCrest(t: Team, modifier: Modifier) {
    Box(modifier.size(110.dp).background(Brush.radialGradient(listOf(Color(0x3DFFFFFF), Color(0x00FFFFFF)))), contentAlignment = Alignment.Center) {
        if (t.logo != null) AsyncImage(t.logo, t.name, contentScale = ContentScale.Fit, modifier = Modifier.size(74.dp))
        else Text(t.abbreviation.ifBlank { t.shortName }, style = MaterialTheme.typography.headlineMedium.copy(fontWeight = FontWeight.Bold), color = Ink.Text, maxLines = 1)
    }
}

/** A Formula 1 session: the first three in front of the circuit; before the start the circuit alone. */
@Composable
private fun RaceArt(e: SportEvent) {
    val f = e.f1
    val circuit = remember(f?.circuit, f?.grandPrix) { f?.let { Circuits.of(it.circuit, it.grandPrix) } }
    val top = f?.top.orEmpty()
    if (circuit == null && top.isEmpty()) return KindArt(SportKind.MOTORSPORT)
    Box(Modifier.fillMaxSize().clipToBounds().background(look(SportKind.MOTORSPORT))) {
        if (top.isEmpty()) {
            if (circuit != null) CircuitLine(circuit, Modifier.align(Alignment.TopCenter).offset(y = 14.dp).size(150.dp, 86.dp), Ink.Text, 2.5.dp)
        } else {
            if (circuit != null) CircuitLine(circuit, Modifier.align(Alignment.CenterEnd).offset(x = (-6).dp).requiredSize(150.dp).rotate(28f), Color(0x4DFFFFFF), 2.5.dp)
            top.getOrNull(1)?.let { DriverPhoto(RaceBoard.photo(it.name), Modifier.align(Alignment.BottomStart).offset(x = 8.dp).size(84.dp)) }
            top.getOrNull(2)?.let { DriverPhoto(RaceBoard.photo(it.name), Modifier.align(Alignment.BottomEnd).offset(x = (-8).dp).size(84.dp)) }
            DriverPhoto(RaceBoard.photo(top[0].name), Modifier.align(Alignment.BottomCenter).size(104.dp))
        }
        Shade(0.65f, 0.6f)
    }
}

/** A sport's own design: its colours, the lines of its field and its sign, for a programme without a picture. */
@Composable
fun KindArt(kind: SportKind) {
    Box(Modifier.fillMaxSize().clipToBounds().background(look(kind))) {
        Box(Modifier.fillMaxSize().background(DEEPER))
        FieldLines(kind)
        Shade(0.55f, 0.5f)
        Icon(signOf(kind).vector(true), null, Modifier.align(Alignment.Center).size(89.dp), tint = Color.White)
    }
}

/** One of the cards on the tile of all sports ([FanTile]): the sport's colours, the lines of its field and its sign. */
@Composable
internal fun SportCard(kind: SportKind) {
    Box(Modifier.fillMaxSize().background(look(kind)), contentAlignment = Alignment.Center) {
        FieldLines(kind)
        Icon(signOf(kind).vector(true), null, Modifier.size(34.dp), tint = Color.White)
    }
}

/** Behind those cards: the colours of the sports on them, much darker. */
internal fun sportsLook(kinds: List<SportKind>): Brush {
    val dark = kinds.map { androidx.compose.ui.graphics.lerp(colourOf(SportTile.look(it).first), Color(0xFF08081A), 0.55f) }
    return Brush.linearGradient(if (dark.size == 1) dark + Color(0xFF14142A) else dark)
}

internal fun signOf(kind: SportKind): Sym = when (kind) {
    SportKind.FOOTBALL -> Sym.SportFootball
    SportKind.MOTORSPORT -> Sym.SportMotor
    SportKind.TENNIS -> Sym.SportTennis
    SportKind.DARTS -> Sym.SportDarts
    SportKind.CYCLING -> Sym.SportCycling
    SportKind.GOLF -> Sym.SportGolf
    SportKind.BASKETBALL -> Sym.SportBasketball
    SportKind.ICE_HOCKEY -> Sym.SportIceHockey
    SportKind.HOCKEY -> Sym.SportHockey
    SportKind.RUGBY -> Sym.SportRugby
    SportKind.AMERICAN_FOOTBALL -> Sym.SportGridiron
    SportKind.FIGHTING -> Sym.SportFighting
    SportKind.WINTER -> Sym.SportSkiing
    SportKind.ATHLETICS -> Sym.SportRunning
    SportKind.SNOOKER -> Sym.SportSnooker
    SportKind.OTHER -> Sym.SportOther
}

/** The lines of the sport's own field, track or table: thin and faint, and gone in the middle, where the sign stands. */
@DrawableRes
private fun fieldOf(kind: SportKind): Int = when (kind) {
    SportKind.FOOTBALL -> R.drawable.field_football
    SportKind.MOTORSPORT -> R.drawable.field_motor
    SportKind.TENNIS -> R.drawable.field_tennis
    SportKind.DARTS -> R.drawable.field_darts
    SportKind.CYCLING -> R.drawable.field_cycling
    SportKind.GOLF -> R.drawable.field_golf
    SportKind.BASKETBALL -> R.drawable.field_basketball
    SportKind.ICE_HOCKEY -> R.drawable.field_ice_hockey
    SportKind.HOCKEY -> R.drawable.field_hockey
    SportKind.RUGBY -> R.drawable.field_rugby
    SportKind.AMERICAN_FOOTBALL -> R.drawable.field_gridiron
    SportKind.FIGHTING -> R.drawable.field_fighting
    SportKind.WINTER -> R.drawable.field_skiing
    SportKind.ATHLETICS -> R.drawable.field_running
    SportKind.SNOOKER -> R.drawable.field_snooker
    SportKind.OTHER -> R.drawable.field_other
}

/** The same lines whole, for the poster of two players: no sign stands in the middle of it. */
@DrawableRes
private fun posterOf(kind: SportKind): Int = when (kind) {
    SportKind.DARTS -> R.drawable.poster_darts
    SportKind.TENNIS -> R.drawable.poster_tennis
    SportKind.FIGHTING -> R.drawable.poster_fighting
    else -> fieldOf(kind)
}

/** Over the colours of a sport, so its lines and its white sign stand out. */
private val DEEPER = Color(0x3306061A)

/** [fieldOf] over the whole picture, or [posterOf]. */
@Composable
internal fun FieldLines(kind: SportKind, modifier: Modifier = Modifier.fillMaxSize(), poster: Boolean = false) =
    Image(painterResource(if (poster) posterOf(kind) else fieldOf(kind)), null, modifier, contentScale = ContentScale.Crop)

/**
 * The score (or kick-off) in the middle at the bottom of a [SportArt]. [clock]: with the minute, where no
 * tag above says it. [raised]: above the bar that shows how far the programme is.
 */
@Composable
fun BoxScope.SportScore(m: LiveSport.Match, clock: Boolean, raised: Boolean) {
    val e = m.event
    val said = when {
        e.teams -> scoreLine(m)
        e.state == EventState.PRE -> hm(e.start)
        else -> null
    }
    // Two names fill the middle of a tournament's tile: above the bar the time goes in the corner, clear of them.
    val corner = raised && e.tournament != null
    Row(Modifier.align(if (corner) Alignment.BottomEnd else Alignment.BottomCenter).padding(bottom = if (raised) 8.dp else 7.dp, end = if (corner) 12.dp else 0.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        if (said != null) Text(said, style = MaterialTheme.typography.titleLarge.copy(fontSize = 19.sp, lineHeight = 23.sp, fontWeight = FontWeight.Bold), color = Ink.Text, maxLines = 1)
        if (clock && e.state == EventState.LIVE && e.clock.isNotBlank()) Text(e.clock, style = MaterialTheme.typography.labelLarge, color = Ink.Text, maxLines = 1)
        if (e.state == EventState.DONE) Text(Texts.get(R.string.match_done), style = MaterialTheme.typography.labelMedium, color = Ink.Soft, maxLines = 1)
    }
}

/** Darker towards the bottom, from [from] of the height down to [to] dark: what is written there stays readable. */
@Composable
private fun Shade(from: Float, to: Float) {
    Box(Modifier.fillMaxSize().background(Brush.verticalGradient(from to Color(0x00050514), 1f to Color(0xFF050514).copy(alpha = to))))
}

internal fun look(kind: SportKind): Brush = SportTile.look(kind).let { (a, b) -> Brush.linearGradient(listOf(colourOf(a), colourOf(b))) }

/** "#rrggbb" as a colour. */
internal fun colourOf(hex: String): Color = Color(0xFF000000 or hex.removePrefix("#").toLong(16))
