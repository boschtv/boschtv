package nl.boschtv.tv.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import kotlinx.coroutines.delay
import nl.boschtv.tv.R
import nl.boschtv.tv.core.CameraSet
import nl.boschtv.tv.data.LiveChannel
import nl.boschtv.tv.data.sport.EventState
import nl.boschtv.tv.data.sport.LiveSport
import nl.boschtv.tv.data.sport.RaceBoard
import nl.boschtv.tv.player.dayTime
import nl.boschtv.tv.player.hm

private enum class WeekendPage { WEEKEND, CAMERAS, STANDINGS }

/**
 * A Grand Prix weekend, behind its one tile: the channels of the session that is on or next, the cameras once it
 * is on, the sessions before it to watch again, and what is still to come. The results have a line of their own:
 * who still wants to watch qualifying back does not see here who was fastest.
 */
@Composable
fun WeekendPanel(m: LiveSport.Match, onDone: () -> Unit, onWatch: (LiveSport.Version) -> Unit, onCamera: (LiveChannel) -> Unit, onReplay: (LiveSport.Version) -> Unit) {
    val c = rememberContainer()
    var page by remember { mutableStateOf(WeekendPage.WEEKEND) }
    val board by produceState<RaceBoard?>(null) { value = c.sport.race() }
    // Only while it is on: before the start the cameras show nothing, or the last race.
    val cameras by produceState<CameraSet<LiveChannel>?>(null) {
        if (m.onAir()) value = runCatching { c.live.cameras(m.best.channel, race = true, showing = m.versions.map { it.channel }) }.getOrNull()?.takeIf { it.drivers.isNotEmpty() || it.extras.isNotEmpty() }
    }
    PanelOver({ if (page == WeekendPage.WEEKEND) onDone() else page = WeekendPage.WEEKEND }) {
        val set = cameras
        val b = board
        when {
            page == WeekendPage.CAMERAS && set != null -> CamerasPanel(set, b, null, onCamera, onDone, solid = true)
            page == WeekendPage.STANDINGS && b != null -> RacePanel(b, set?.drivers.orEmpty(), solid = true)
            else -> Weekend(m, b, set, page, { page = it }, onWatch, onReplay)
        }
    }
}

@Composable
private fun Weekend(m: LiveSport.Match, board: RaceBoard?, cameras: CameraSet<LiveChannel>?, from: WeekendPage, onPage: (WeekendPage) -> Unit,
                    onWatch: (LiveSport.Version) -> Unit, onReplay: (LiveSport.Version) -> Unit) {
    val first = remember { FocusRequester() }
    LaunchedEffect(Unit) { delay(80); runCatching { first.requestFocus() } }
    val e = m.event
    LazyColumn(Modifier.floatingPanel(460.dp, solid = true), contentPadding = PaddingValues(horizontal = 24.dp, vertical = 22.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
        item { Column(Modifier.padding(bottom = 8.dp)) { RaceHeader(e) } }
        // A session that is over is watched from its start, on the channel that still has it.
        val versions = if (m.over) listOfNotNull(m.again) else m.versions
        versions.forEachIndexed { i, v ->
            item(key = "v/${v.channel.family}") {
                ChoiceRow(if (m.over) stringResource(R.string.watch_from_start) else v.name, false, { if (m.over) onReplay(v) else onWatch(v) },
                    if (i == 0) Modifier.focusRequester(first) else Modifier, icon = (if (m.over) Sym.Replay else Sym.PlayArrow).vector(), opens = true,
                    detail = listOfNotNull(v.name.takeIf { _ -> m.over }, languageName(v.language)?.trim('(', ')'), "${hm(v.start)} – ${hm(v.stop)}").joinToString(" · "))
            }
        }
        if (cameras != null) item(key = "cameras") {
            ChoiceRow(stringResource(R.string.cameras), false, { onPage(WeekendPage.CAMERAS) }, icon = Sym.Videocam.vector(), opens = true,
                detail = cameras.drivers.size.takeIf { it > 0 }?.let { stringResource(R.string.cameras_detail, it) })
        }
        if (board != null && (board.weekend.isNotEmpty() || board.standings != null)) item(key = "standings") {
            ChoiceRow(stringResource(R.string.race_standings), false, { onPage(WeekendPage.STANDINGS) }, if (versions.isEmpty()) Modifier.focusRequester(first) else Modifier,
                icon = Sym.Leaderboard.vector(), opens = true, detail = stringResource(R.string.weekend_standings))
        }
        if (m.earlier.isNotEmpty()) {
            item { PanelSection(stringResource(R.string.watch_again)) }
            for (s in m.earlier) s.again?.let { v ->
                item(key = "e/${s.event.id}") {
                    ChoiceRow(s.event.f1?.name ?: s.event.title, false, { onReplay(v) }, icon = Sym.Replay.vector(), opens = true, detail = "${dayTime(s.event.start)} · ${v.name}")
                }
            }
        }
        val ahead = board?.weekend.orEmpty().filter { it.state == EventState.PRE && it.start > e.start }.sortedBy { it.start }
        if (ahead.isNotEmpty()) {
            item { PanelSection(stringResource(R.string.tournament_ahead)) }
            for (s in ahead) item {
                Row(Modifier.fillMaxWidth().height(24.dp).padding(horizontal = 14.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(s.f1?.name ?: s.title, style = MaterialTheme.typography.bodyMedium, color = Ink.Soft, modifier = Modifier.weight(1f), maxLines = 1)
                    Text(dayTime(s.start), style = MaterialTheme.typography.bodyMedium, color = Ink.Muted, maxLines = 1)
                }
            }
        }
    }
}
