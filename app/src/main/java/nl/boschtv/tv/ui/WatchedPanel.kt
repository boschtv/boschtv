package nl.boschtv.tv.ui

import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import kotlinx.coroutines.launch
import nl.boschtv.tv.R
import nl.boschtv.tv.data.WatchedSeasons
import nl.boschtv.tv.data.db.ProgressEntity

/**
 * A series somebody already knows: all of it ticked off at once, or season by season. It is no longer suggested then, and
 * comes up in "Continue watching" when a new episode is in.
 */
@Composable
fun WatchedPanel(key: String, name: String, onDone: () -> Unit) {
    val c = rememberContainer()
    val version by c.library.version.collectAsState()
    var series by remember(key) { mutableStateOf<WatchedSeasons?>(null) }
    var rows by remember(key) { mutableStateOf<List<ProgressEntity>?>(null) }
    var failed by remember(key) { mutableStateOf(false) }
    // One at a time: the next press goes by what this one made of it.
    var busy by remember(key) { mutableStateOf(false) }
    LaunchedEffect(key) {
        series = runCatching { c.library.watchedSeasons(key) }.getOrNull()
        failed = series == null
    }
    LaunchedEffect(key, version) { rows = c.library.progressOf(key) }
    val first = remember { FocusRequester() }
    val last = remember { FocusRequester() }
    val s = series
    val now = rows
    // All of it first, unless there is only one season.
    val lines: List<Int?> = s?.seasons.orEmpty().let { if (it.size > 1) listOf<Int?>(null) + it else it }
    SidePanel(stringResource(R.string.mark_watched), onDone, subtitle = name, first = first, ready = s != null && now != null, icon = Sym.Check,
        top = first.takeIf { lines.size > 1 }, last = last.takeIf { lines.size > 1 }) {
        if (failed) panelNote(Texts.get(R.string.episodes_failed))
        if (s == null || now == null) return@SidePanel
        itemsIndexed(lines) { i, season ->
            val total = s.of(season).size
            val seen = s.seen(season, now)
            ChoiceRow(
                if (season == null) stringResource(R.string.all_seasons) else stringResource(R.string.season_n, season), false,
                {
                    if (!busy) {
                        busy = true
                        // Goes on when the panel is closed meanwhile.
                        c.scope.launch {
                            try { s.set(season, seen < total); rows = c.library.progressOf(key) } finally { busy = false }
                        }
                    }
                },
                Modifier.then(if (i == 0) Modifier.focusRequester(first) else Modifier).then(if (i == lines.lastIndex && i > 0) Modifier.focusRequester(last) else Modifier),
                detail = if (seen in 1 until total) stringResource(R.string.n_of_n_watched, seen, total) else pluralStringResource(R.plurals.n_episodes, total, total),
                toggle = seen == total,
            )
        }
        panelNote(Texts.get(R.string.mark_watched_note))
    }
}
