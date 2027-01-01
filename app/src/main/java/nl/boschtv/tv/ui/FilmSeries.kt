package nl.boschtv.tv.ui

import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.res.stringResource
import kotlinx.coroutines.delay
import nl.boschtv.tv.R
import nl.boschtv.tv.data.Card
import nl.boschtv.tv.data.HomeRow
import nl.boschtv.tv.data.SeriesList
import nl.boschtv.tv.data.db.ContentIds

/**
 * The page of a film series, made like Home: the big picture with its preview on top, and under it the films in
 * the order they came out, the one the remote is on larger. [active]: this page is in front, so its preview may
 * play. [back]: the film the remote comes back to from a film's page.
 */
@Composable
fun FilmSeriesScreen(id: Long, nav: Nav, focus: FocusRequester, back: FocusRequester, active: Boolean) {
    val c = rememberContainer()
    val libraryVersion by c.library.version.collectAsState()
    var found by remember(id) { mutableStateOf<Pair<HomeRow, Int>?>(null) }
    val focused = remember(id) { mutableStateOf<Card?>(null) }
    val first = remember { FocusRequester() }
    val pageTint = remember { mutableStateOf(Ink.Bg) }
    val ahead = rememberHeroAhead()
    LaunchedEffect(id, libraryVersion) {
        val (name, films) = c.recommender.seriesFilms(id)
        val seen = films.flatMap { c.library.progressOf(it.key) }
        val done = seen.filter { it.finished }.mapTo(HashSet()) { it.contentId }
        val cards = films.map { if (ContentIds.movie(it.key) in done) it.copy(label = Texts.get(R.string.watched)) else it }
        val title = listOf(SeriesList.shortName(name), Texts.plural(R.plurals.n_films, films.size)).filter { it.isNotEmpty() }.joinToString(" · ")
        // Where you are in it is looked up once: watching a film from here does not move the remote.
        found = HomeRow("series-$id", title, cards) to (found?.second ?: SeriesList.at(films.map { it.key }, seen))
        // The film on top says at once that it has been watched.
        focused.value?.let { now -> focused.value = cards.firstOrNull { it.key == now.key } ?: now }
    }
    val loaded = found != null
    LaunchedEffect(loaded) { if (loaded) { delay(60); runCatching { first.requestFocus() } } }
    val (row, start) = found ?: return
    Box(Modifier.fillMaxSize()) {
        FocusedHero(focused, row.cards.getOrNull(start), preview = active, showService = true, compact = false, textShown = active, tintOut = pageTint)
        Box(Modifier.align(Alignment.BottomStart).fillMaxWidth().fillMaxHeight(0.485f)) { CompositionLocalProvider(LocalPageTint provides pageTint) { GlowLayer(Modifier.fillMaxSize()) {
            if (row.cards.isEmpty()) Text(stringResource(R.string.nothing_found_filter), style = MaterialTheme.typography.titleLarge, color = Ink.Muted, modifier = Modifier.padding(EDGE))
            else CardRow(
                row = row,
                onFocus = { card -> if (card != null) { focused.value = card; ahead(row, card) } },
                onClick = { nav.openTitle(it.key) },
                modifier = Modifier.focusRequester(focus).focusProperties { enter = { if (focused.value != null) back else first } }.focusGroup(),
                firstFocus = first, restore = back, start = start, ends = true,
            )
        } } }
    }
}
