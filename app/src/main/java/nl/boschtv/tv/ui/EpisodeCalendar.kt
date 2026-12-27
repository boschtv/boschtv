package nl.boschtv.tv.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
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
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import kotlinx.coroutines.delay
import nl.boschtv.tv.R
import nl.boschtv.tv.data.DayTile
import nl.boschtv.tv.data.EpisodeDates
import nl.boschtv.tv.data.dayWord
import nl.boschtv.tv.data.episodeCard
import java.time.LocalDate
import java.time.format.TextStyle

/** The date beside the tiles of a day, and the height of a day: its tiles with two lines under them. */
private val DATE_W = 150.dp
private val DAY_H = 206.dp

/**
 * The episode calendar: a line per day with something new, the date on the left and a tile per series beside it. It
 * opens on today, or else the next day with an episode; the days before it are above, as you may have missed one.
 */
@Composable
fun EpisodeCalendarScreen(nav: Nav, focus: FocusRequester, back: FocusRequester) {
    val c = rememberContainer()
    val version by c.library.version.collectAsState()
    val today = remember(version) { LocalDate.now() }
    var days by remember { mutableStateOf<List<Pair<LocalDate, List<DayTile>>>?>(null) }
    LaunchedEffect(version) { days = EpisodeDates.days(c.calendar.list(), today) }
    val list = days ?: return
    // Where it opened: a new date that comes in later must not move the page under the remote.
    val start = remember { list.indexOfFirst { it.first >= today }.let { if (it < 0) list.lastIndex.coerceAtLeast(0) else it } }
    val state = rememberLazyListState(start)
    var opened by remember { mutableStateOf<String?>(null) }
    val art = remember { mutableStateOf<String?>(null) }
    val locale = LocalConfiguration.current.locales[0]
    PageTint(art)
    LaunchedEffect(Unit) {
        repeat(40) {
            if (runCatching { focus.requestFocus() }.getOrDefault(false)) return@LaunchedEffect
            delay(50)
        }
    }
    Column(Modifier.fillMaxSize().padding(top = 84.dp)) {
        Text(stringResource(R.string.episode_calendar), style = MaterialTheme.typography.headlineLarge, color = Ink.Text,
            modifier = Modifier.padding(start = EDGE, bottom = 12.dp))
        WithPivot(14.dp) {
            LazyColumn(Modifier.fillMaxSize(), state = state, contentPadding = PaddingValues(bottom = 240.dp)) {
                itemsIndexed(list, key = { _, d -> d.first.toEpochDay() }) { row, (day, tiles) ->
                    Row(Modifier.height(DAY_H).padding(top = 14.dp)) {
                        // The number leads, as on a calendar on the wall; today stands out, what is past steps back.
                        Column(Modifier.width(DATE_W).padding(start = EDGE)) {
                            val tone = if (day < today) Ink.Muted else Ink.Text
                            Text("${day.dayOfMonth}", style = MaterialTheme.typography.displayMedium, color = if (day == today) Ink.AccentSoft else tone, maxLines = 1)
                            val near = remember(day, today) { dayWord(day, today) }
                            val weekday = remember(day, locale) { day.dayOfWeek.getDisplayName(TextStyle.FULL, locale).replaceFirstChar(Char::uppercase) }
                            Text(if (near.first().isDigit()) weekday else near, style = MaterialTheme.typography.titleMedium, color = tone, maxLines = 1)
                            Text(remember(day, locale) { day.month.getDisplayName(TextStyle.FULL, locale) }, style = MaterialTheme.typography.bodyMedium, color = Ink.Muted, maxLines = 1)
                        }
                        WithPivot(14.dp) {
                            LazyRow(contentPadding = PaddingValues(start = 14.dp, end = EDGE), horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                                itemsIndexed(tiles, key = { _, t -> t.series.key }) { i, t ->
                                    val card = remember(t, today) { episodeCard(t, today) }
                                    val id = "$day/${t.series.key}"
                                    WideCard(card, { opened = id; nav.openTitle(t.series.key) },
                                        (if (row == start && i == 0) Modifier.focusRequester(focus) else Modifier)
                                            .then(if (id == opened) Modifier.focusRequester(back) else Modifier).railEdge(i, tiles.size),
                                        onFocus = { art.value = card.wideImage ?: card.backdrop }, menuRow = "calendar")
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
