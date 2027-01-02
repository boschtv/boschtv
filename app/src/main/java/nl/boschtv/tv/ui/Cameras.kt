package nl.boschtv.tv.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.tv.material3.ClickableSurfaceDefaults
import androidx.tv.material3.Icon
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Surface
import androidx.tv.material3.Text
import coil.compose.AsyncImage
import kotlinx.coroutines.delay
import nl.boschtv.tv.R
import nl.boschtv.tv.core.CameraKind
import nl.boschtv.tv.core.CameraSet
import nl.boschtv.tv.core.Cameras
import nl.boschtv.tv.core.RaceCamera
import nl.boschtv.tv.core.Voice
import nl.boschtv.tv.core.VoiceKind
import nl.boschtv.tv.data.LiveChannel
import nl.boschtv.tv.data.sport.Circuit
import nl.boschtv.tv.data.sport.Circuits
import nl.boschtv.tv.data.sport.EventState
import nl.boschtv.tv.data.sport.RaceBoard
import nl.boschtv.tv.data.sport.RaceSpot
import nl.boschtv.tv.data.sport.SportEvent
import nl.boschtv.tv.player.dayTime

/** What a camera is called: its driver, or what it shows. */
@Composable
fun cameraTitle(camera: RaceCamera): String = when (camera.kind) {
    CameraKind.DRIVER -> camera.driver
    CameraKind.MAIN -> stringResource(R.string.camera_broadcast)
    CameraKind.MAP -> stringResource(R.string.camera_map)
    CameraKind.DATA -> stringResource(R.string.camera_data)
    CameraKind.ONBOARDS -> stringResource(R.string.camera_onboards)
}

fun cameraIcon(kind: CameraKind): Sym = when (kind) {
    CameraKind.MAP -> Sym.Map
    CameraKind.DATA -> Sym.Timer
    CameraKind.MAIN -> Sym.LiveTv
    CameraKind.ONBOARDS, CameraKind.DRIVER -> Sym.Videocam
}

/** How long the panel stays after a camera was picked and no key follows: long enough to pick another one. */
private const val STAY_MS = 5_000L

/** The commentary of a broadcast, in the viewer's own words: "Nederlands", "International", "Olav Mol". */
@Composable
private fun voiceTitle(voice: Voice): String = when (voice.kind) {
    VoiceKind.LANGUAGE -> java.util.Locale.forLanguageTag(voice.said).getDisplayLanguage(androidx.compose.ui.platform.LocalConfiguration.current.locales[0]).replaceFirstChar(Char::uppercase)
    VoiceKind.INTERNATIONAL -> stringResource(R.string.voice_international)
    VoiceKind.NONE -> stringResource(R.string.voice_none)
    VoiceKind.NAME -> voice.said
}

/** "P3 · 421 pts": where a driver is, in the session and in the championship. */
@Composable
fun spotLine(board: RaceBoard?, spot: RaceSpot?): String? = spot?.let {
    listOfNotNull(it.position?.takeIf { _ -> board?.running == true }?.let { p -> "P$p" }, it.points?.let { p -> stringResource(R.string.points_short, p) }).joinToString(" · ").ifEmpty { null }
}

/** "Race · Lap 34", "Qualifying · Sun 15:00", "Race · Finished". */
@Composable
fun sessionLine(e: SportEvent): String = listOf(e.f1?.name ?: e.leagueName, when (e.state) {
    EventState.LIVE -> e.f1?.lap?.let { stringResource(R.string.race_lap, it) } ?: stringResource(R.string.live_badge)
    EventState.PRE -> dayTime(e.start)
    EventState.DONE -> stringResource(R.string.race_done)
}).joinToString(" · ")

/**
 * The cameras of the race on this channel: the broadcasts to choose from on top (other commentary, other
 * stations), the track map and the times, then the drivers with their photo on a starting grid, in the order
 * they drive in. OK switches at once and the panel stays, to go from car to car; it leaves by itself when
 * nothing more is picked, and OK on the camera that is on closes it. One picture at a time: the camera takes
 * the place of the broadcast ([current]: the family of the channel on now).
 */
@Composable
fun CamerasPanel(set: CameraSet<LiveChannel>, board: RaceBoard?, current: String?, onPick: (LiveChannel) -> Unit, onDone: () -> Unit, solid: Boolean = false) {
    val on = remember { FocusRequester() }
    var picked by remember { mutableStateOf(false) }
    /** Counts picks and moves: each one gives the panel its full time again. */
    var touched by remember { mutableIntStateOf(0) }
    LaunchedEffect(Unit) { delay(80); runCatching { on.requestFocus() } }
    LaunchedEffect(picked, touched) { if (picked) { delay(STAY_MS); onDone() } }
    // Where everyone stands is settled when the panel opens: a card that moves under the remote is picked by mistake.
    val families = set.drivers.map { it.channel.family }
    val grid = remember(families, board != null) { board?.grid(set.drivers) ?: set.drivers.map { it to null } }
    val running = remember(families, board != null) { board?.running == true }
    // Where the remote starts: on the camera that is on, else on the first there is.
    val every = set.feeds + set.all
    val start = every.firstOrNull { it.family == current } ?: every.firstOrNull()
    fun at(ch: LiveChannel): Modifier = (if (ch.family == start?.family) Modifier.focusRequester(on) else Modifier).onFocusChanged { if (it.isFocused) touched++ }
    fun pick(ch: LiveChannel) { if (ch.family == current) onDone() else { picked = true; touched++; onPick(ch) } }

    Column(Modifier.floatingPanel(388.dp, solid).padding(start = 14.dp, end = 14.dp, top = 16.dp)) {
        val shown = board?.shown
        Row(verticalAlignment = Alignment.CenterVertically) {
            PanelHeader(shown?.f1?.grandPrix ?: stringResource(R.string.cameras),
                shown?.let { sessionLine(it) } ?: if (set.drivers.isEmpty()) set.broadcast?.name else stringResource(R.string.cameras_detail, set.drivers.size),
                Modifier.weight(1f), line = false)
            shown?.f1?.let { f -> Circuits.of(f.circuit, f.grandPrix) }?.let { CircuitLine(it, Modifier.padding(end = 12.dp, bottom = 10.dp).size(76.dp, 44.dp)) }
        }
        Column(Modifier.verticalScroll(rememberScrollState()).padding(bottom = 16.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
            if (set.feeds.size > 1) PanelSection(stringResource(R.string.camera_feeds), Modifier.padding(bottom = 1.dp))
            for (pair in set.feeds.chunked(if (set.feeds.size > 1) 2 else 1)) Row(horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                for (ch in pair) CameraTile(ch.family == current, { pick(ch) }, at(ch).weight(1f), height = 42.dp) { focused ->
                    Box(Modifier.width(34.dp).height(24.dp), contentAlignment = Alignment.Center) {
                        if (ch.logo.isNullOrBlank()) Icon(Sym.LiveTv.vector(), null, Modifier.size(18.dp))
                        else AsyncImage(ch.logo, null, contentScale = ContentScale.Fit, modifier = Modifier.width(34.dp).height(24.dp))
                    }
                    Spacer(Modifier.width(9.dp))
                    val voice = Cameras.voice(ch.name)
                    CameraWords(
                        voice?.let { voiceTitle(it) } ?: if (set.feeds.size > 1) ch.name else stringResource(R.string.camera_broadcast),
                        if (voice != null) ch.name.substringBefore(" · ") else ch.name.takeIf { set.feeds.size == 1 },
                        focused, ch.family == current, Modifier.weight(1f),
                    )
                }
                if (pair.size == 1 && set.feeds.size > 1) Spacer(Modifier.weight(1f))
            }
            if (set.extras.isNotEmpty()) Row(Modifier.padding(top = if (set.feeds.size > 1) 6.dp else 0.dp), horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                for (e in set.extras) CameraTile(e.channel.family == current, { pick(e.channel) }, at(e.channel).weight(1f), tick = set.extras.size < 3) { focused ->
                    Icon(cameraIcon(e.camera.kind).vector(), null, Modifier.size(16.dp))
                    Spacer(Modifier.width(8.dp))
                    CameraWords(cameraTitle(e.camera), null, focused, e.channel.family == current, Modifier.weight(1f))
                }
            }
            if (grid.isNotEmpty()) {
                PanelSection(listOfNotNull(stringResource(R.string.camera_drivers), when { board == null || grid.all { it.second == null } -> null; running -> stringResource(R.string.race_order); else -> stringResource(R.string.championship) }).joinToString(" · "))
                // Two by two with the right one half a place back, as they line up for the start.
                Row(horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                    for (side in 0..1) Column(Modifier.weight(1f).padding(top = if (side == 0) 0.dp else 20.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
                        grid.forEachIndexed { i, (d, spot) ->
                            if (i % 2 == side) DriverCard(d.camera, spot, if (running) spot?.position else spot?.rank, d.channel.family == current, { pick(d.channel) }, at(d.channel))
                        }
                    }
                }
            }
        }
    }
}

/** A driver on the grid: the place, the code as on the timing tower, name and points, and the driver in front of the team's colour. */
@Composable
private fun DriverCard(camera: RaceCamera, spot: RaceSpot?, place: Int?, on: Boolean, onClick: () -> Unit, modifier: Modifier) {
    val team = camera.team?.let { Color(it.colour) } ?: Ink.Muted
    CameraTile(on, onClick, modifier.fillMaxWidth(), height = 60.dp, tick = false, padding = 0.dp) { focused ->
        Box(Modifier.fillMaxWidth().height(60.dp)) {
            Box(Modifier.align(Alignment.CenterEnd).width(110.dp).height(60.dp).background(Brush.horizontalGradient(listOf(Color.Transparent, team.copy(alpha = if (focused) 0.55f else 0.38f)))))
            DriverPhoto(spot?.photo, Modifier.align(Alignment.BottomEnd).padding(end = 4.dp).size(70.dp, 57.dp))
            Row(Modifier.height(60.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(place?.toString() ?: "", style = MaterialTheme.typography.titleSmall.copy(fontSize = 15.sp, fontWeight = FontWeight.Bold), textAlign = androidx.compose.ui.text.style.TextAlign.Center,
                    maxLines = 1, modifier = Modifier.width(35.dp).graphicsLayer { alpha = if (focused) 0.75f else 0.6f })
                Column {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(camera.code, style = MaterialTheme.typography.titleSmall.copy(fontSize = 15.sp, lineHeight = 18.sp, fontWeight = FontWeight.Bold, letterSpacing = 0.4.sp), maxLines = 1)
                        if (on) Icon(Sym.Check.vector(), null, Modifier.padding(start = 5.dp).size(14.dp), tint = if (focused) Ink.Accent else Ink.AccentSoft)
                    }
                    Text(camera.driver, style = MaterialTheme.typography.bodyMedium.copy(fontSize = 10.sp, lineHeight = 12.sp), maxLines = 1, overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.width(74.dp).graphicsLayer { alpha = 0.85f })
                    spot?.points?.let { Text(stringResource(R.string.points_short, it), style = MaterialTheme.typography.bodyMedium.copy(fontSize = 9.sp, lineHeight = 12.sp), maxLines = 1, modifier = Modifier.graphicsLayer { alpha = 0.6f }) }
                }
            }
        }
    }
}

/** A driver, cut out: head and shoulders, on nothing. Nothing at all when there is no picture. */
@Composable
fun DriverPhoto(url: String?, modifier: Modifier) {
    if (url != null) AsyncImage(url, null, contentScale = ContentScale.Crop, alignment = Alignment.TopCenter, modifier = modifier)
}

/** The outline of a circuit, as one thin line. */
@Composable
fun CircuitLine(circuit: Circuit, modifier: Modifier, colour: Color = Ink.Soft, width: androidx.compose.ui.unit.Dp = 1.75.dp) {
    androidx.compose.foundation.Canvas(modifier) {
        val line = width.toPx()
        val scale = minOf((size.width - line) / circuit.width, (size.height - line) / circuit.height)
        val left = (size.width - circuit.width * scale) / 2
        val top = (size.height - circuit.height * scale) / 2
        val path = androidx.compose.ui.graphics.Path()
        circuit.points.forEachIndexed { i, (x, y) -> if (i == 0) path.moveTo(left + x * scale, top + y * scale) else path.lineTo(left + x * scale, top + y * scale) }
        path.close()
        drawPath(path, colour, style = androidx.compose.ui.graphics.drawscope.Stroke(line, cap = androidx.compose.ui.graphics.StrokeCap.Round, join = androidx.compose.ui.graphics.StrokeJoin.Round))
    }
}

/** A driver in a line of text: the face, small and round, on the colour of the team. */
@Composable
fun DriverDot(name: String, team: Color, modifier: Modifier = Modifier) {
    Box(modifier.size(20.dp).clip(androidx.compose.foundation.shape.CircleShape).background(team.copy(alpha = 0.55f))) {
        DriverPhoto(nl.boschtv.tv.data.sport.RaceBoard.photo(name), Modifier.size(20.dp))
    }
}

@Composable
private fun CameraWords(title: String, detail: String?, focused: Boolean, on: Boolean, modifier: Modifier) {
    Column(modifier) {
        Text(title, style = MaterialTheme.typography.bodyMedium.copy(fontSize = 12.sp, lineHeight = 15.sp, fontWeight = if (on) FontWeight.SemiBold else FontWeight.Medium),
            maxLines = 1, overflow = TextOverflow.Ellipsis)
        if (!detail.isNullOrBlank()) Text(detail, style = MaterialTheme.typography.bodyMedium.copy(fontSize = 10.sp, lineHeight = 12.sp), maxLines = 1, overflow = TextOverflow.Ellipsis,
            modifier = Modifier.graphicsLayer { alpha = if (focused) 0.7f else 0.6f })
    }
}

/** One camera: a [ChoiceRow] small enough for two on a line; the one that is on has the tick. */
@Composable
private fun CameraTile(on: Boolean, onClick: () -> Unit, modifier: Modifier, height: androidx.compose.ui.unit.Dp = 37.dp, tick: Boolean = true, padding: androidx.compose.ui.unit.Dp = 10.dp,
                       content: @Composable androidx.compose.foundation.layout.RowScope.(focused: Boolean) -> Unit) {
    var focused by remember { mutableStateOf(false) }
    Surface(
        onClick = onClick,
        modifier = modifier.height(height).onFocusChanged { focused = it.isFocused },
        shape = ClickableSurfaceDefaults.shape(RoundedCornerShape(10.dp)),
        scale = ClickableSurfaceDefaults.scale(focusedScale = 1f),
        colors = ClickableSurfaceDefaults.colors(
            containerColor = Color.White.copy(alpha = if (on) 0.14f else 0.05f), focusedContainerColor = Ink.Text, pressedContainerColor = Ink.Text,
            contentColor = Ink.Text, focusedContentColor = Ink.Bg,
        ),
    ) {
        Row(Modifier.fillMaxWidth().height(height).padding(horizontal = padding), verticalAlignment = Alignment.CenterVertically) {
            content(focused)
            if (on && tick) Icon(Sym.Check.vector(), null, Modifier.padding(start = 6.dp).size(16.dp), tint = if (focused) Ink.Accent else Ink.AccentSoft)
        }
    }
}
