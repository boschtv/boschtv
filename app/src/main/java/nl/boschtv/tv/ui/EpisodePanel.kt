package nl.boschtv.tv.ui

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.unit.dp
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch
import nl.boschtv.tv.R
import nl.boschtv.tv.data.Card
import nl.boschtv.tv.data.Soon
import nl.boschtv.tv.data.fullDay
import nl.boschtv.tv.data.soonWord
import java.time.LocalDate

/**
 * OK on an episode you cannot watch yet: when it comes, and the way to the series if you want that. The tile gets
 * the remote back when the panel closes.
 */
object EpisodePanel {
    class Shown(val card: Card, val soon: Soon, val tile: FocusRequester, val toSeries: () -> Unit)
    val shown = MutableStateFlow<Shown?>(null)
    fun open(card: Card, soon: Soon, tile: FocusRequester, toSeries: () -> Unit) { shown.value = Shown(card, soon, tile, toSeries) }
}

@Composable
fun EpisodePanelHost() {
    // Outlives the panel: what is still to be done when it closes (the remote back on the tile) goes on.
    val scope = rememberCoroutineScope()
    val s = EpisodePanel.shown.collectAsState().value ?: return
    val first = remember { FocusRequester() }
    fun close(back: Boolean = true) {
        EpisodePanel.shown.value = null
        if (back) scope.launch { delay(60); runCatching { s.tile.requestFocus() } }
    }
    val today = remember(s) { LocalDate.now() }
    val on = LocalDate.ofEpochDay(s.soon.day)
    SidePanel(s.card.title, { close() }, subtitle = listOf(s.soon.code, s.soon.name).filter { it.isNotEmpty() }.joinToString(" · "), first = first) {
        item {
            Column(Modifier.padding(start = 12.dp, end = 12.dp, top = 10.dp, bottom = 14.dp)) {
                Text(soonWord(s.soon, today), style = MaterialTheme.typography.headlineMedium, color = Ink.Text)
                Text(if (on > today) fullDay(on) else Texts.get(R.string.episode_came_out, fullDay(on)), style = MaterialTheme.typography.bodyMedium,
                    color = Ink.Muted, modifier = Modifier.padding(top = 4.dp))
            }
        }
        item { ChoiceRow(Texts.get(R.string.go_to_series), false, { close(false); s.toSeries() }, Modifier.focusRequester(first), icon = Sym.List.vector(), opens = true) }
    }
}
