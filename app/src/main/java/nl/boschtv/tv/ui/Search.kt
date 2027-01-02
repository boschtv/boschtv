package nl.boschtv.tv.ui

import androidx.compose.runtime.withFrameNanos
import nl.boschtv.tv.data.Catalog
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyGridScope
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.itemsIndexed
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.foundation.lazy.items
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.focusRestorer
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.tv.material3.Icon
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import coil.compose.AsyncImage
import kotlinx.coroutines.delay
import nl.boschtv.tv.R
import nl.boschtv.tv.core.Genre
import nl.boschtv.tv.core.Mix
import nl.boschtv.tv.core.Service
import nl.boschtv.tv.data.Card
import nl.boschtv.tv.data.LiveChannel
import nl.boschtv.tv.data.LiveSearch
import nl.boschtv.tv.data.Part
import nl.boschtv.tv.data.Sort
import nl.boschtv.tv.data.Wanted
import nl.boschtv.tv.data.Years
import nl.boschtv.tv.data.db.KIND_MOVIE
import nl.boschtv.tv.data.db.KIND_SERIES
import nl.boschtv.tv.player.Playback
import nl.boschtv.tv.player.dayTime
import nl.boschtv.tv.player.hm

private const val PAGE = 60
/** The field, the filters and the keyboard: as wide as six keys. */
private val LEFT_W = 248.dp
/** Five posters beside them. */
private val FOUND_W = 104.dp
private val GAP = 16.dp
/** Genres beside each other. */
private const val GENRES_WIDE = 3
/** How many live channels and programmes stand above the films before "Show all". */
private const val LIVE_FIRST = 4

/** One answer of the catalog: what was asked, and what there is. */
private class Found(val w: Wanted, val cards: List<Card>, val total: Int,
                    /** Nothing at all: how many there are with only the text, and the one filter that is in the way. */
                    val plain: List<Card> = emptyList(), val plainTotal: Int = 0, val drop: Part? = null)

/**
 * The one place to look for something: type a name, choose kinds, genres and years, or both at once. Before anything
 * was asked it shows what is popular and every genre. Within [service] only what that service has.
 */
@Composable
fun SearchScreen(nav: Nav, focus: FocusRequester, service: Service? = null, kids: Boolean = false, initial: String? = null, onDeep: (Boolean) -> Unit = {}) {
    val c = rememberContainer()
    var chosen by remember(initial) { mutableStateOf(Wanted(initial.orEmpty())) }
    val w = chosen.copy(services = service?.bit ?: 0L, kids = kids)
    var typing by remember { mutableStateOf(false) }
    /** The filter whose panel is open; Sort is the one that is no [Part]. */
    var panel by remember { mutableStateOf<Line?>(null) }
    var found by remember { mutableStateOf<Found?>(null) }
    val field = remember { FocusRequester() }
    val firstKey = remember { FocusRequester() }
    val firstFound = remember { FocusRequester() }
    val lines = remember { Line.entries.associateWith { FocusRequester() } }
    // Asked for by name, tried until it is there: what it goes to is only drawn after the choice that asks for it.
    var go by remember { mutableStateOf<Pair<FocusRequester, Int>?>(null) }
    var asked by remember { mutableIntStateOf(0) }
    fun goTo(to: FocusRequester) { go = to to ++asked }
    LaunchedEffect(go) {
        val to = go?.first ?: return@LaunchedEffect
        repeat(60) { if (runCatching { to.requestFocus() }.getOrDefault(false)) { go = null; return@LaunchedEffect }; delay(30) }
        go = null
    }
    LaunchedEffect(Unit) { delay(120); goTo(field) }
    LaunchedEffect(panel) { onDeep(panel != null) }

    // Live TV too (not within one streaming service): channels, and matches and shows on now, later or from catch-up.
    // A genre or a year says nothing about a channel, so with a filter on only films and series are meant.
    val hits = if (service == null) rememberLiveHits(w.text) else null
    val live = hits.takeIf { w.typed && w.parts.isEmpty() }
    var text by remember { mutableStateOf(w.text) }
    val renamed by c.catalog.renamed.collectAsState()
    LaunchedEffect(w, renamed) {
        if (!w.asked) { found = null; text = w.text; return@LaunchedEffect }
        if (w.text != text) { text = w.text; delay(180) }
        found = runCatching { look(c.catalog, w) }.getOrNull() ?: return@LaunchedEffect
        // Not for what is found on the way to the word that is being typed.
        delay(600)
        if (w.typed) runCatching { c.catalog.settleNames(found!!.cards) }
    }
    // A genre chosen on the page itself is gone with the page: the remote goes to the first title of it.
    var toFirst by remember { mutableStateOf(false) }
    LaunchedEffect(found) { if (toFirst && found != null) { toFirst = false; goTo(if (found!!.total > 0) firstFound else field) } }

    // "Search all languages": for this one search, and gone with the next letter or filter. The button is under the last title found.
    var everywhere by remember(w.text, w.parts, w.kind, w.years) { mutableStateOf(false) }
    var elsewhere by remember(w.text, w.parts, w.kind, w.years) { mutableStateOf<List<Catalog.Elsewhere>?>(null) }
    val firstElsewhere = remember { FocusRequester() }

    val popular by produceState(emptyList<Card>(), service, kids) { value = runCatching { c.recommender.popular(service?.bit ?: 0L, kids) }.getOrDefault(emptyList()) }
    val genres by produceState(emptyList<GenreTile>(), service, kids) {
        val here = service?.bit ?: 0L
        val some = runCatching { c.catalog.genreCounts(Wanted(services = here, kids = kids)).keys }.getOrDefault(emptySet())
        val all = some.map { GenreTile(it.title(), it.bit, null) } + Mix.entries.filter { it.a in some && it.b in some }.map { GenreTile(it.title(), it.bits, null) }
        val names = java.text.Collator.getInstance()
        value = all.sortedWith { a, b -> names.compare(a.name, b.name) }
        // The names stand at once, the pictures come in after them.
        val art = runCatching { c.recommender.genreArt(value.map { it.bits }, here, kids) }.getOrDefault(emptyMap())
        value = value.map { GenreTile(it.name, it.bits, art[it.bits]) }
    }

    // The page takes on the colour of the poster the remote is on, as the home screen does with its picture.
    val art = remember { mutableStateOf<String?>(null) }
    PageTint(art)
    val grid = rememberLazyGridState()
    var inFound by remember { mutableStateOf(false) }
    LaunchedEffect(everywhere) {
        if (!everywhere) return@LaunchedEffect
        val there = runCatching { c.catalog.elsewhere(w) }.getOrDefault(emptyList())
        elsewhere = there
        if (there.isEmpty()) return@LaunchedEffect
        repeat(2) { withFrameNanos { } }
        // What was found may still be below the screen, where there is nothing to go to yet.
        grid.scrollToItem((grid.layoutInfo.totalItemsCount - there.size - 1).coerceAtLeast(0))
        goTo(firstElsewhere)
    }
    // Live TV is found after the films and goes above them, and what is popular comes in above the genres. A grid keeps
    // the first item it shows in place, which would leave it out of sight above: while the remote is not in there it
    // shows from the top.
    LaunchedEffect(live, found?.w, popular) { if (!inFound) grid.requestScrollToItem(0) }
    // The remote goes to the field before the keys go: taken away from under it, it would land on a filter.
    BackHandler(typing && panel == null) { runCatching { field.requestFocus() }; typing = false }

    Box(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxSize().padding(top = 88.dp)) {
            Column(Modifier.padding(start = EDGE).width(LEFT_W).focusRequester(focus).focusRestorer(field).focusGroup()) {
                SearchField(w.text, typing, service, Modifier.focusRequester(field)) { typing = !typing; goTo(if (typing) firstKey else field) }
                if (typing) SearchKeyboard(w.text, { chosen = chosen.copy(text = it) }, firstKey, Modifier.padding(top = 8.dp))
                else Column(Modifier.padding(top = 15.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    for (l in Line.entries) ChoiceRow(stringResource(l.label), false, { panel = l }, Modifier.focusRequester(lines.getValue(l)),
                        icon = l.icon.vector(), value = l.value(w), opens = true, valueMax = 124.dp)
                    if (w.parts.isNotEmpty() || w.sort != null) {
                        Box(Modifier.padding(horizontal = 12.dp, vertical = 5.dp).fillMaxWidth().height(1.dp).background(Color.White.copy(alpha = 0.1f)))
                        ChoiceRow(stringResource(R.string.clear_filters), false, { runCatching { field.requestFocus() }; chosen = Wanted(chosen.text) }, icon = Sym.Close.vector())
                    }
                }
            }
            RingHostBox(Modifier.fillMaxSize()) {
                LazyVerticalGrid(
                    columns = GridCells.Fixed(5), state = grid,
                    // With the remote among the titles there is nothing to type: the filters come back.
                    modifier = Modifier.fillMaxSize().onFocusChanged { inFound = it.hasFocus; if (it.hasFocus) typing = false },
                    contentPadding = PaddingValues(start = 32.dp, end = EDGE, bottom = 64.dp),
                    horizontalArrangement = Arrangement.spacedBy(GAP), verticalArrangement = Arrangement.spacedBy(GAP),
                ) {
                    val f = found
                    if (f == null || !w.asked) start(popular, genres, nav, { art.value = it }) { bits -> toFirst = true; chosen = chosen.copy(genres = bits) }
                    else {
                        if (live != null && !live.isEmpty) live(live, filmsToo = f.total > 0, nav)
                        when {
                            f.total > 0 -> titles(f, nav, firstFound, { art.value = it }) { found = it }
                            live != null && !live.isEmpty -> Unit
                            // Still looking on live TV: saying "nothing" now would be too soon.
                            service == null && w.typed && w.parts.isEmpty() && live == null -> Unit
                            else -> nothing(f, nav, firstFound, { art.value = it }, onPlain = { chosen = Wanted(chosen.text); toFirst = true },
                                onDrop = { chosen = chosen.without(it); toFirst = true })
                        }
                        if (w.typed && w.genres == 0L && service == null && !kids && f.cards.size >= f.total)
                            elsewhere(everywhere, elsewhere, nav, firstElsewhere, { art.value = it }) { everywhere = true }
                    }
                }
            }
        }
        panel?.let { l -> FilterPanel(l, w, found?.takeIf { it.w == w }?.total, { chosen = it }) { panel = null; goTo(lines.getValue(l)) } }
    }
}

private suspend fun look(catalog: Catalog, w: Wanted): Found {
    val cards = catalog.find(w, PAGE)
    val total = if (cards.size < PAGE) cards.size else catalog.total(w)
    if (total > 0 || w.parts.isEmpty()) return Found(w, cards, total)
    val plain = if (w.typed) catalog.find(w.plain(), PAGE) else emptyList()
    return Found(w, cards, 0, plain, if (plain.size < PAGE) plain.size else catalog.total(w.plain()),
        // With one filter, leaving it out is the same as leaving all of them out.
        if (w.parts.size > 1) w.parts.firstOrNull { catalog.total(w.without(it)) > 0 } else null)
}

/** The lines under the field. */
private enum class Line(val label: Int, val icon: Sym) {
    KIND(R.string.filter_kind, Sym.Kind), GENRES(R.string.filter_genres, Sym.Tag), YEARS(R.string.filter_year, Sym.Calendar), SORT(R.string.filter_sort, Sym.Sort);

    /** What is set now, short: a mix by its name, two by their names, more as a number. */
    @Composable
    fun value(w: Wanted): String = when (this) {
        KIND -> kindTitle(w.kind)
        GENRES -> Mix.of(w.genres)?.title() ?: short(Genre.of(w.genres).map { it.title() })
        YEARS -> short(w.years.map { it.title() })
        SORT -> w.order.title()
    }

    @Composable
    private fun short(names: List<String>): String = when {
        names.isEmpty() -> stringResource(R.string.any)
        names.size > 2 -> stringResource(R.string.n_chosen, names.size)
        else -> names.joinToString(", ")
    }
}

/** What is typed. White with the remote on it, and it says what OK does: open the keyboard under it. */
@Composable
private fun SearchField(text: String, typing: Boolean, service: Service?, modifier: Modifier, onClick: () -> Unit) {
    var focused by remember { mutableStateOf(false) }
    val hint = if (focused && !typing) stringResource(R.string.search_press_ok) else if (service != null) stringResource(R.string.search_in, service.label) else stringResource(R.string.search_field)
    Tile(onClick, modifier.fillMaxWidth().height(44.dp).then(if (typing && !focused) Modifier.border(1.5.dp, Ink.AccentSoft, Shape) else Modifier).onFocusChanged { focused = it.isFocused },
        scale = 1f, ring = false, color = Ink.Surface, focusedColor = Ink.Text, focusedContent = Ink.Bg) {
        Row(Modifier.fillMaxSize().padding(horizontal = 14.dp), verticalAlignment = Alignment.CenterVertically) {
            Icon(Sym.Search.vector(), null, Modifier.size(18.dp))
            Spacer(Modifier.width(12.dp))
            // Where the next letter comes: with nothing typed that is before the hint, not after it.
            val caret = @Composable { m: Modifier -> Box(m.size(1.5.dp, 20.dp).background(if (focused) Ink.Bg else Ink.AccentSoft)) }
            if (typing && text.isEmpty()) caret(Modifier.padding(end = 2.dp))
            Text(text.ifEmpty { hint }, style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = if (text.isEmpty()) TextOverflow.Ellipsis else TextOverflow.StartEllipsis,
                color = when { focused -> Ink.Bg; text.isEmpty() -> Ink.Muted; else -> Ink.Text }, modifier = Modifier.weight(1f, fill = !typing))
            if (typing && text.isNotEmpty()) caret(Modifier.padding(start = 2.dp))
            if (!typing) Icon(Sym.Keyboard.vector(), null, Modifier.padding(start = 10.dp).size(20.dp), tint = if (focused) Ink.Bg else Ink.Muted)
        }
    }
}

private val whole: androidx.compose.foundation.lazy.grid.LazyGridItemSpanScope.() -> GridItemSpan = { GridItemSpan(maxLineSpan) }

@Composable
private fun Heading(text: String, count: String? = null, modifier: Modifier = Modifier) = Row(modifier.padding(bottom = 2.dp), verticalAlignment = Alignment.Bottom) {
    Text(text, style = MaterialTheme.typography.headlineMedium, color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
    if (count != null) Text(count, style = MaterialTheme.typography.bodyMedium, color = Ink.Muted, maxLines = 1, modifier = Modifier.padding(start = 12.dp, bottom = 3.dp))
}

/** One genre, or two that go together ([Mix]): its name, which titles are meant, and a picture of one of them. */
private class GenreTile(val name: String, val bits: Long, val art: String?)

/** Nothing asked yet: what is popular, and every genre. */
private fun LazyGridScope.start(popular: List<Card>, genres: List<GenreTile>, nav: Nav, onArt: (String?) -> Unit, onGenres: (Long) -> Unit) {
    if (popular.isNotEmpty()) {
        item("popular", span = whole) { Heading(stringResource(R.string.popular_now)) }
        item("popular-row", span = whole) {
            LazyRow(horizontalArrangement = Arrangement.spacedBy(GAP)) {
                items(popular, key = { it.key }) { card -> PosterCard(card, { nav.openTitle(card.key) }, onFocus = { onArt(card.poster) }, small = FOUND_W) }
            }
        }
    }
    if (genres.isEmpty()) return
    item("genres", span = whole) { Heading(stringResource(R.string.filter_genres), modifier = Modifier.padding(top = 8.dp)) }
    val lines = genres.chunked(GENRES_WIDE)
    items(lines.size, key = { "genres-${lines[it].first().bits}" }, span = { GridItemSpan(maxLineSpan) }) { i ->
        Row(horizontalArrangement = Arrangement.spacedBy(GAP)) {
            for (g in lines[i]) GenreCard(g, Modifier.weight(1f), { onArt(g.art) }) { onGenres(g.bits) }
            repeat(GENRES_WIDE - lines[i].size) { Spacer(Modifier.weight(1f)) }
        }
    }
}

/** A genre on its picture, which runs out of the tile's own colour from the name to the right. */
@Composable
private fun GenreCard(g: GenreTile, modifier: Modifier, onFocus: () -> Unit, onClick: () -> Unit) {
    Tile(onClick, modifier.height(64.dp).focusRing(true), onFocus = onFocus, scale = 1f, ring = false, focusedColor = Ink.Surface) {
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.CenterStart) {
            if (g.art != null) AsyncImage(sized(g.art, "w300"), null, contentScale = ContentScale.Crop, modifier = Modifier.align(Alignment.CenterEnd).fillMaxHeight().fillMaxWidth(0.72f).drawWithContent {
                drawContent()
                drawRect(genreShade)
            })
            TileEdge()
            Text(g.name, style = MaterialTheme.typography.labelLarge, color = Ink.Text, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(start = 14.dp).fillMaxWidth(0.72f))
        }
    }
}

private val genreShade = Brush.horizontalGradient(0f to Ink.Surface, 0.45f to Ink.Surface.copy(alpha = 0.6f), 1f to Ink.Surface.copy(alpha = 0.2f))

/** The titles, five in a row; more of them come in before the last ones are reached. */
private fun LazyGridScope.titles(f: Found, nav: Nav, first: FocusRequester, onArt: (String?) -> Unit, onMore: (Found) -> Unit) {
    item("heading", span = whole) { Heading(f.w.heading(), f.w.counted(f.total)) }
    itemsIndexed(f.cards, key = { _, it -> it.key }) { i, card ->
        if (f.cards.size < f.total && i >= f.cards.size - 15) {
            val catalog = rememberContainer().catalog
            LaunchedEffect(f.cards.size) {
                val known = f.cards.mapTo(HashSet()) { it.key }
                val more = runCatching { catalog.find(f.w, PAGE, f.cards.size) }.getOrDefault(emptyList()).filter { it.key !in known }
                // Nothing new any more: then this is all there is, whatever the count said.
                onMore(Found(f.w, f.cards + more, if (more.isEmpty()) f.cards.size else f.total))
            }
        }
        PosterCard(card, { nav.openTitle(card.key) }, if (i == 0) Modifier.focusRequester(first) else Modifier, onFocus = { onArt(card.poster) }, small = FOUND_W)
    }
}

/** The button to look in every language, and then what is there in the ones the viewer does not follow. */
private fun LazyGridScope.elsewhere(asked: Boolean, there: List<Catalog.Elsewhere>?, nav: Nav, first: FocusRequester, onArt: (String?) -> Unit, onAsk: () -> Unit) {
    if (there.isNullOrEmpty()) {
        // The button stays where it is, also when there is nothing: the remote is on it.
        item("everywhere", span = whole) {
            Row(Modifier.padding(top = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                Pill(stringResource(if (asked && there == null) R.string.loading else R.string.search_all_languages), onAsk, selected = true)
                if (there != null) Text(stringResource(R.string.nothing_other_languages), style = MaterialTheme.typography.bodyLarge, color = Ink.Muted, modifier = Modifier.padding(start = 16.dp))
            }
        }
        return
    }
    item("elsewhere", span = whole) { Heading(stringResource(R.string.in_other_languages), modifier = Modifier.padding(top = 8.dp)) }
    itemsIndexed(there, key = { _, it -> "other ${it.card.key}" }) { i, e ->
        PosterCard(e.card, { nav.openTitle(e.card.key) }, if (i == 0) Modifier.focusRequester(first) else Modifier, onFocus = { onArt(e.card.poster) }, small = FOUND_W, word = spokenIn(e.languages))
    }
}

/** Nothing matches: what there would be without the filters, and the ways to get there. */
private fun LazyGridScope.nothing(f: Found, nav: Nav, first: FocusRequester, onArt: (String?) -> Unit, onPlain: () -> Unit, onDrop: (Part) -> Unit) {
    if (f.plainTotal == 0 && f.drop == null) {
        item("nothing", span = whole) {
            Text(if (f.w.typed) stringResource(R.string.nothing_found_for, f.w.text.trim()) else stringResource(R.string.nothing_found_filter), style = MaterialTheme.typography.titleLarge, color = Ink.Muted)
        }
        return
    }
    item("heading", span = whole) { Heading(f.w.heading(), f.w.counted(0)) }
    item("help", span = whole) {
        Column {
            val why = stringResource(R.string.nothing_all)
            Text(if (f.plainTotal > 0) "$why ${pluralStringResource(R.plurals.without_filters_n, f.plainTotal, f.plainTotal, f.w.text.trim())}" else why,
                style = MaterialTheme.typography.bodyLarge, color = Ink.Soft)
            Row(Modifier.padding(top = 14.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                if (f.plainTotal > 0) Pill(pluralStringResource(R.plurals.show_those, f.plainTotal, f.plainTotal), onPlain, selected = true)
                f.drop?.let { part -> Pill(stringResource(R.string.only_drop, f.w.named(part)), { onDrop(part) }, selected = true) }
            }
        }
    }
    if (f.plain.isEmpty()) return
    item("plain", span = whole) { Text(stringResource(R.string.without_filters), style = MaterialTheme.typography.titleMedium, color = Ink.Soft, modifier = Modifier.padding(top = 12.dp)) }
    itemsIndexed(f.plain.take(10), key = { _, it -> it.key }) { i, card ->
        PosterCard(card, { nav.openTitle(card.key) }, if (i == 0) Modifier.focusRequester(first) else Modifier, onFocus = { onArt(card.poster) }, small = FOUND_W)
    }
}

/** What was found on live TV, two beside each other; above films only the first few until "Show all". */
private fun LazyGridScope.live(hits: LiveSearch.Hits, filmsToo: Boolean, nav: Nav) {
    item("live", span = whole) {
        var all by remember(hits) { mutableStateOf(false) }
        val first = remember { FocusRequester() }
        LaunchedEffect(all) { if (all) { delay(60); runCatching { first.requestFocus() } } }
        val ctx = LocalContext.current
        val now = hits.channels.map<LiveChannel, Any> { it } + hits.onNow
        val many = now.size + hits.later.size + hits.again.size
        // Something has to be seen of each part before the films; all of it when there are no films.
        val cut = filmsToo && !all && many > LIVE_FIRST
        val groups = if (!cut) listOf(null to now, R.string.later to hits.later, R.string.watch_again to hits.again)
            else listOf(null to now.take(LIVE_FIRST), R.string.later to hits.later.take((LIVE_FIRST - now.size).coerceIn(0, 2)), R.string.watch_again to hits.again.take((LIVE_FIRST - now.size - hits.later.size).coerceIn(0, 2)))
        Column(Modifier.padding(bottom = 10.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Heading(stringResource(R.string.tab_live), hits.onNow.size.takeIf { it > 0 }?.let { pluralStringResource(R.plurals.n_on_now, it, it) })
            var n = 0
            for ((label, list) in groups) {
                if (list.isEmpty()) continue
                if (label != null) Text(stringResource(label), style = MaterialTheme.typography.titleMedium, color = Ink.Soft)
                for (two in list.chunked(2)) Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    for (one in two) {
                        val m = Modifier.weight(1f).then(if (n++ == 0) Modifier.focusRequester(first) else Modifier)
                        when (one) {
                            is LiveChannel -> ChannelTile(one, m) { Playback.live(ctx, one.main.id) }
                            is LiveSearch.Hit -> AiringTile(one, m) { nav.openProgramme(one.channel, one.airing) }
                        }
                    }
                    if (two.size == 1) Spacer(Modifier.weight(1f))
                }
            }
            if (cut) Pill(pluralStringResource(R.plurals.show_all_n, many, many), { all = true }, selected = true)
        }
    }
}

@Composable
private fun LiveTile(logo: String?, name: String, title: String, line: String, progress: Float?, modifier: Modifier, onClick: () -> Unit) {
    Tile(onClick, modifier.height(58.dp), scale = 1f, ring = false, focusedColor = Ink.Text, focusedContent = Ink.Bg) {
        Row(Modifier.fillMaxSize().padding(horizontal = 12.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(52.dp, 32.dp), contentAlignment = Alignment.Center) {
                if (!logo.isNullOrBlank()) AsyncImage(logo, null, contentScale = ContentScale.Fit, modifier = Modifier.fillMaxSize())
                else Text(name, style = MaterialTheme.typography.labelSmall, maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
            Column(Modifier.padding(start = 12.dp).weight(1f)) {
                Text(title, style = MaterialTheme.typography.labelLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(line, style = NoteStyle, maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (progress != null) Box(Modifier.padding(top = 4.dp).fillMaxWidth().height(2.dp).background(Ink.Muted.copy(alpha = 0.3f))) {
                    Box(Modifier.fillMaxWidth(progress.coerceIn(0f, 1f)).height(2.dp).background(Ink.Accent))
                }
            }
        }
    }
}

@Composable
private fun ChannelTile(ch: LiveChannel, modifier: Modifier, onClick: () -> Unit) {
    val c = rememberContainer()
    val now by produceState<String?>(null, ch.family) { delay(250); value = runCatching { c.liveSession.schedule(ch, 1).firstOrNull()?.title }.getOrNull() }
    LiveTile(ch.logo, "${ch.number}", ch.name, now.orEmpty(), null, modifier, onClick)
}

@Composable
private fun AiringTile(h: LiveSearch.Hit, modifier: Modifier, onClick: () -> Unit) {
    val a = h.airing
    val now = System.currentTimeMillis()
    val onNow = a.start <= now && a.stop > now
    val over = finishedOn(h.channel.family, a.start, a.stop)?.takeIf { onNow }
    val line = if (over != null) listOfNotNull(stringResource(R.string.race_done), over.nextLine()).joinToString(" · ") else if (onNow) stringResource(R.string.on_now_until, hm(a.stop)) else "${dayTime(a.start)} · ${h.channel.name}"
    LiveTile(h.channel.logo ?: a.logo, h.channel.name, a.title, line, if (onNow && over == null) (now - a.start).toFloat() / (a.stop - a.start).coerceAtLeast(1) else null, modifier, onClick)
}

/** One filter, in the panel at the right: every choice with how many titles it gives. */
@Composable
private fun FilterPanel(line: Line, w: Wanted, total: Int?, onChange: (Wanted) -> Unit, onDone: () -> Unit) {
    val catalog = rememberContainer().catalog
    val first = remember { FocusRequester() }
    // The number stays while the next one is looked up, so nothing flickers.
    var n by remember { mutableStateOf(total) }
    LaunchedEffect(total) { if (total != null) n = total }
    val many = n?.let { pluralStringResource(R.plurals.choose_many, it, it) } ?: " "
    val title = stringResource(line.label)
    when (line) {
        Line.KIND -> {
            val counts by produceState<Map<Int?, Int>?>(null) { value = runCatching { catalog.kindCounts(w) }.getOrDefault(emptyMap()) }
            SidePanel(title, onDone, first = first, ready = counts != null) {
                for (k in listOf(null, KIND_MOVIE, KIND_SERIES)) item(k ?: "all") {
                    ChoiceRow(kindTitle(k), w.kind == k, { onChange(w.copy(kind = k)); onDone() }, if (w.kind == k) Modifier.focusRequester(first) else Modifier, value = "${counts?.get(k) ?: 0}")
                }
            }
        }
        Line.SORT -> {
            val all = listOfNotNull(Sort.MATCH.takeIf { w.typed }, Sort.NEW, Sort.RATING, Sort.YEAR, Sort.AZ)
            SidePanel(title, onDone, first = first) {
                items(all, key = { it.name }) { s ->
                    ChoiceRow(s.title(), w.order == s, { onChange(w.copy(sort = s.takeIf { it != Wanted(w.text).order })); onDone() }, if (w.order == s) Modifier.focusRequester(first) else Modifier)
                }
            }
        }
        Line.GENRES -> {
            val counts by produceState<Map<Genre, Int>?>(null, w) { value = runCatching { catalog.genreCounts(w) }.getOrDefault(emptyMap()) }
            val all = counts?.let { m -> Genre.entries.filter { it in m || w.genres and it.bit != 0L }.sortedBy { it.title() } }.orEmpty()
            val at = all.indexOfFirst { w.genres and it.bit != 0L }
            SidePanel(title, onDone, subtitle = many, first = first, ready = counts != null) {
                any(R.string.all_genres, w.genres == 0L, first) { onChange(w.copy(genres = 0)) }
                items(all, key = { it.name }) { g ->
                    ChoiceRow(g.title(), w.genres and g.bit != 0L, { onChange(w.toggle(g)) }, if (at >= 0 && all[at] == g) Modifier.focusRequester(first) else Modifier, value = "${counts?.get(g) ?: 0}")
                }
            }
        }
        Line.YEARS -> {
            val counts by produceState<Map<Years, Int>?>(null) { value = runCatching { catalog.yearCounts(w, java.time.Year.now().value) }.getOrDefault(emptyMap()) }
            val all = counts?.keys.orEmpty().toList().let { it + (w.years - it.toSet()) }
            val at = all.firstOrNull { it in w.years }
            SidePanel(title, onDone, subtitle = many, first = first, ready = counts != null) {
                any(R.string.any_year, w.years.isEmpty(), first) { onChange(w.copy(years = emptyList())) }
                items(all, key = { "${it.from}" }) { y ->
                    ChoiceRow(y.title(), y in w.years, { onChange(w.toggle(y)) }, if (y == at) Modifier.focusRequester(first) else Modifier, value = "${counts?.get(y) ?: 0}")
                }
                panelNote(Texts.get(R.string.only_years_with))
            }
        }
    }
}

/** The line that takes the whole filter off again. */
private fun LazyListScope.any(label: Int, on: Boolean, first: FocusRequester, onClick: () -> Unit) = item("any") {
    ChoiceRow(stringResource(label), on, onClick, if (on) Modifier.focusRequester(first) else Modifier)
}
