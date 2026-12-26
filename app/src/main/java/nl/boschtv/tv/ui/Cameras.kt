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
import nl.boschtv.tv.core.RaceCamera
import nl.boschtv.tv.data.LiveChannel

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

/**
 * The cameras of the race on this channel: the main broadcast on top, the track map and the times, then the
 * drivers, a team on a line. OK switches at once and the panel stays, to go from car to car; it leaves by
 * itself when nothing more is picked, and OK on the camera that is on closes it. One picture at a time: the
 * camera takes the place of the broadcast ([current]: the family of the channel on now).
 */
@Composable
fun CamerasPanel(set: CameraSet<LiveChannel>, current: String?, onPick: (LiveChannel) -> Unit, onDone: () -> Unit) {
    val on = remember { FocusRequester() }
    var picked by remember { mutableStateOf(false) }
    /** Counts picks and moves: each one gives the panel its full time again. */
    var touched by remember { mutableIntStateOf(0) }
    LaunchedEffect(Unit) { delay(80); runCatching { on.requestFocus() } }
    LaunchedEffect(picked, touched) { if (picked) { delay(STAY_MS); onDone() } }
    // Where the remote starts: on the camera that is on, else on the first there is.
    val start = set.all.firstOrNull { it.family == current } ?: set.all.firstOrNull()
    fun at(ch: LiveChannel): Modifier = (if (ch.family == start?.family) Modifier.focusRequester(on) else Modifier).onFocusChanged { if (it.isFocused) touched++ }
    fun pick(ch: LiveChannel) { if (ch.family == current) onDone() else { picked = true; touched++; onPick(ch) } }

    Column(Modifier.floatingPanel(388.dp).padding(start = 14.dp, end = 14.dp, top = 16.dp)) {
        PanelHeader(stringResource(R.string.cameras), if (set.drivers.isEmpty()) set.broadcast?.name else stringResource(R.string.cameras_detail, set.drivers.size), line = false)
        Column(Modifier.verticalScroll(rememberScrollState()).padding(bottom = 16.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
            set.broadcast?.let { ch ->
                CameraTile(ch.family == current, { pick(ch) }, at(ch).fillMaxWidth(), height = 44.dp) { focused ->
                    Box(Modifier.width(44.dp).height(28.dp), contentAlignment = Alignment.Center) {
                        if (ch.logo.isNullOrBlank()) Icon(Sym.LiveTv.vector(), null, Modifier.size(20.dp))
                        else AsyncImage(ch.logo, null, contentScale = ContentScale.Fit, modifier = Modifier.width(44.dp).height(28.dp))
                    }
                    Spacer(Modifier.width(12.dp))
                    CameraWords(stringResource(R.string.camera_broadcast), ch.name, focused, ch.family == current, Modifier.weight(1f))
                }
            }
            if (set.extras.isNotEmpty()) Row(horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                for (e in set.extras) CameraTile(e.channel.family == current, { pick(e.channel) }, at(e.channel).weight(1f), tick = set.extras.size < 3) { focused ->
                    Icon(cameraIcon(e.camera.kind).vector(), null, Modifier.size(16.dp))
                    Spacer(Modifier.width(8.dp))
                    CameraWords(cameraTitle(e.camera), null, focused, e.channel.family == current, Modifier.weight(1f))
                }
            }
            if (set.drivers.isNotEmpty()) PanelSection(stringResource(R.string.camera_drivers))
            for (team in set.teams) for (pair in team.chunked(2)) Row(horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                for (d in pair) CameraTile(d.channel.family == current, { pick(d.channel) }, at(d.channel).weight(1f)) { focused ->
                    TeamBar(d.camera, 24.dp)
                    // The code as on the timing tower: it is what you look for.
                    Text(d.camera.code, style = MaterialTheme.typography.titleSmall.copy(fontSize = 14.sp, fontWeight = FontWeight.Bold, letterSpacing = 0.4.sp),
                        maxLines = 1, modifier = Modifier.padding(start = 9.dp).width(43.dp))
                    CameraWords(d.camera.driver, d.camera.team?.title, focused, d.channel.family == current, Modifier.weight(1f))
                }
                // A driver without a team mate in the list keeps to the left column.
                if (pair.size == 1) Spacer(Modifier.weight(1f))
            }
        }
    }
}

/** The team's colour, as a thin upright line. */
@Composable
fun TeamBar(camera: RaceCamera, height: androidx.compose.ui.unit.Dp, width: androidx.compose.ui.unit.Dp = 3.dp) {
    Box(Modifier.width(width).height(height).clip(RoundedCornerShape(2.dp)).background(camera.team?.let { Color(it.colour) } ?: Ink.Muted))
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
private fun CameraTile(on: Boolean, onClick: () -> Unit, modifier: Modifier, height: androidx.compose.ui.unit.Dp = 37.dp, tick: Boolean = true,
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
        Row(Modifier.fillMaxWidth().height(height).padding(horizontal = 10.dp), verticalAlignment = Alignment.CenterVertically) {
            content(focused)
            if (on && tick) Icon(Sym.Check.vector(), null, Modifier.padding(start = 6.dp).size(16.dp), tint = if (focused) Ink.Accent else Ink.AccentSoft)
        }
    }
}
