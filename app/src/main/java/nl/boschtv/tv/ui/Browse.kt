package nl.boschtv.tv.ui

import nl.boschtv.tv.R
import androidx.compose.ui.res.stringResource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.itemsIndexed
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.unit.dp
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import kotlinx.coroutines.delay
import nl.boschtv.tv.data.Card

private const val PAGE = 60

/**
 * A full grid of titles: "See all", My List. [back]: for a
 * page over another one, put on the title that was opened from here, so Back lands on it again.
 */
@Composable
fun BrowseScreen(args: BrowseArgs, nav: Nav, focus: FocusRequester, fixed: List<Card>? = null, back: FocusRequester? = null) {
    val c = rememberContainer()
    var query by remember(args) { mutableStateOf(args.query.copy(limit = PAGE, offset = 0)) }
    val items = remember(args) { mutableStateListOf<Card>() }
    var total by remember(args) { mutableIntStateOf(-1) }
    var exhausted by remember(args) { mutableStateOf(false) }
    val grid = rememberLazyGridState()
    val firstCard = remember { FocusRequester() }
    var opened by remember(args) { mutableStateOf<String?>(null) }

    LaunchedEffect(query, fixed) {
        if (fixed != null) { items.clear(); items.addAll(fixed); total = fixed.size; exhausted = true; return@LaunchedEffect }
        val page = c.catalog.cards(query)
        if (query.offset == 0) { items.clear(); total = c.catalog.count(query) }
        val known = items.mapTo(HashSet()) { it.key }
        items.addAll(page.filter { it.key !in known })
        exhausted = page.size < PAGE
    }
    // The remote goes to the first card, which only exists once the titles have
    // loaded and the grid has laid them out. Asking earlier fails silently, and the remote would stay
    // behind on the screen underneath: nothing here could be chosen or scrolled, only Back worked.
    val hasItems = items.isNotEmpty()
    var landed by remember(args) { mutableStateOf(false) }
    LaunchedEffect(args, hasItems) {
        if (landed || !hasItems) return@LaunchedEffect
        repeat(40) {
            if (runCatching { firstCard.requestFocus() }.getOrDefault(false)) { landed = true; return@LaunchedEffect }
            delay(50)
        }
    }

    // The page takes on the colour of the poster the remote is on, as the home screen does with its picture.
    val art = remember(args) { mutableStateOf<String?>(null) }
    PageTint(art)
    Row(Modifier.fillMaxSize().padding(top = 84.dp)) {
        Column(Modifier.fillMaxSize()) {
            Row(Modifier.padding(start = EDGE, bottom = 12.dp)) {
                Text(args.title, style = MaterialTheme.typography.headlineLarge, color = Ink.Text)
                if (total >= 0) Text("   " + androidx.compose.ui.res.pluralStringResource(R.plurals.n_titles, total, total), style = MaterialTheme.typography.titleMedium, color = Ink.Muted, modifier = Modifier.padding(top = 12.dp))
            }
            if (total == 0) Text(stringResource(R.string.nothing_found_filter), style = MaterialTheme.typography.titleLarge, color = Ink.Muted,
                modifier = Modifier.padding(start = EDGE))
            RingHostBox(Modifier.fillMaxSize()) {
                LazyVerticalGrid(
                    columns = GridCells.Adaptive(POSTER_W),
                    state = grid,
                    modifier = Modifier.fillMaxSize().focusRequester(focus),
                    contentPadding = PaddingValues(start = EDGE, end = EDGE, top = 22.dp, bottom = 64.dp),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                    verticalArrangement = Arrangement.spacedBy(16.dp),
                ) {
                    itemsIndexed(items, key = { _, it -> it.key }) { i, card ->
                        if (!exhausted && i >= items.size - 14) LaunchedEffect(items.size) {
                            if (query.offset + PAGE <= items.size) query = query.copy(offset = query.offset + PAGE)
                        }
                        PosterCard(card, { opened = card.key; nav.openTitle(card.key) },
                            (if (i == 0) Modifier.focusRequester(firstCard) else Modifier).then(if (back != null && card.key == opened) Modifier.focusRequester(back) else Modifier),
                            onFocus = { art.value = card.poster })
                    }
                }
            }
        }
    }
}
