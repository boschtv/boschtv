package nl.boschtv.tv.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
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
import androidx.compose.ui.focus.focusProperties
import androidx.compose.foundation.focusGroup
import androidx.compose.ui.focus.focusRestorer
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import coil.compose.AsyncImage
import kotlinx.coroutines.delay
import nl.boschtv.tv.R
import nl.boschtv.tv.data.LiveChannel
import nl.boschtv.tv.data.LiveSearch
import nl.boschtv.tv.data.db.Airing
import nl.boschtv.tv.player.LiveBadge
import nl.boschtv.tv.player.dayTime
import nl.boschtv.tv.player.hm

/** What a search found on live TV, for as long as [text] stays the same; null while it looks. */
@Composable
fun rememberLiveHits(text: String): LiveSearch.Hits? {
    val c = rememberContainer()
    val hits by produceState<LiveSearch.Hits?>(null, text) {
        value = null
        if (LiveSearch.words(text).sumOf { it.length } < 2) return@produceState
        delay(200)
        value = runCatching { c.liveSearch.find(text) }.getOrNull()
    }
    return hits
}

/**
 * The live part of a search's results, as rows: channels, then on now, later and (from catch-up) watch again.
 * [max] rows per part: a few beside films and series, all of them on their own.
 */
fun LazyListScope.liveHits(hits: LiveSearch.Hits, max: Int, onChannel: (LiveChannel) -> Unit, onAiring: (LiveChannel, Airing) -> Unit) {
    items(liveRows(hits, max), key = { it.first }) { (_, row) -> LiveRow(row, onChannel, onAiring) }
}

/** The rows to show, each with a key: a part's name, then its channels or programmes. */
fun liveRows(hits: LiveSearch.Hits, max: Int): List<Pair<String, Any>> = buildList {
    if (hits.channels.isNotEmpty()) { add("h:ch" to R.string.channels); hits.channels.take(max).forEach { add("ch:${it.family}" to it) } }
    for ((label, key, list) in listOf(Triple(R.string.on_now, "now", hits.onNow), Triple(R.string.later, "later", hits.later), Triple(R.string.watch_again, "again", hits.again))) {
        if (list.isEmpty()) continue
        add("h:$key" to label)
        list.take(max).forEach { add("$key:${it.channel.family}:${it.airing.start}" to it) }
    }
}

@Composable
fun LiveRow(row: Any, onChannel: (LiveChannel) -> Unit, onAiring: (LiveChannel, Airing) -> Unit) = when (row) {
    is Int -> SectionLabel(stringResource(row))
    is LiveChannel -> ChannelHitRow(row, { onChannel(row) })
    is LiveSearch.Hit -> AiringHitRow(row, { onAiring(row.channel, row.airing) })
    else -> Unit
}

@Composable
private fun SectionLabel(text: String) =
    Text(text, style = MaterialTheme.typography.titleLarge, color = Ink.Text, modifier = Modifier.padding(top = 10.dp, bottom = 2.dp))

/** A channel: its number, logo and name, and what is on it now. */
@Composable
fun ChannelHitRow(ch: LiveChannel, onClick: () -> Unit, modifier: Modifier = Modifier) {
    val c = rememberContainer()
    val now by produceState<String?>(null, ch.family) { delay(250); value = runCatching { c.liveSession.schedule(ch, 1).firstOrNull()?.title }.getOrNull() }
    Tile(onClick, modifier.fillMaxWidth().height(60.dp), scale = 1.02f, color = Ink.Surface, focusedColor = Ink.Text, ring = false, focusedContent = Ink.Bg) {
        Row(Modifier.fillMaxSize().padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
            Text("${ch.number}", style = MaterialTheme.typography.titleMedium, modifier = Modifier.width(48.dp), maxLines = 1)
            Box(Modifier.size(52.dp, 32.dp), contentAlignment = Alignment.Center) {
                if (!ch.logo.isNullOrBlank()) AsyncImage(ch.logo, null, contentScale = ContentScale.Fit, modifier = Modifier.fillMaxSize())
            }
            Text(ch.name, style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(0.45f))
            Text(now.orEmpty(), style = MaterialTheme.typography.bodyLarge, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(0.55f))
        }
    }
}

/** A programme: when, what (the match, the show) and its second line, and on which channel. */
@Composable
fun AiringHitRow(h: LiveSearch.Hit, onClick: () -> Unit, modifier: Modifier = Modifier) {
    val a = h.airing
    val now = System.currentTimeMillis()
    val onNow = a.start <= now && a.stop > now
    val over = finishedOn(h.channel.family, a.start, a.stop)?.takeIf { onNow }
    Tile(onClick, modifier.fillMaxWidth().height(64.dp), scale = 1.02f, color = Ink.Surface, focusedColor = Ink.Text, ring = false, focusedContent = Ink.Bg) {
        Row(Modifier.fillMaxSize().padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
            Box(Modifier.size(52.dp, 32.dp), contentAlignment = Alignment.Center) {
                val logo = h.channel.logo ?: a.logo
                if (!logo.isNullOrBlank()) AsyncImage(logo, null, contentScale = ContentScale.Fit, modifier = Modifier.fillMaxSize())
            }
            Row(Modifier.width(170.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (onNow && over == null) LiveBadge()
                Text(if (over != null) stringResource(R.string.race_done) else if (onNow) "${hm(a.start)} – ${hm(a.stop)}" else dayTime(a.start), style = MaterialTheme.typography.titleSmall, maxLines = 1)
            }
            Column(Modifier.weight(1f)) {
                Text(a.title, style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(listOfNotNull(a.subtitle?.takeIf { it.isNotBlank() } ?: a.episode, h.channel.name, over?.nextLine()).joinToString(" · "),
                    style = MaterialTheme.typography.bodyMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
    }
}

/**
 * Search inside the live player: keys on the left, channels and programmes on the right. A channel plays
 * at once; a programme opens its page (watch, from the start, remind me).
 */
@Composable
fun LiveSearchPanel(onChannel: (LiveChannel) -> Unit, onAiring: (LiveChannel, Airing) -> Unit, covered: Boolean = false) {
    var text by remember { mutableStateOf("") }
    val firstKey = remember { FocusRequester() }
    val results = remember { FocusRequester() }
    var inResults by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { delay(120); runCatching { firstKey.requestFocus() } }
    // A programme's page lay over the search and is closed: back to the result it was opened from.
    var wasCovered by remember { mutableStateOf(covered) }
    LaunchedEffect(covered) {
        if (covered || !wasCovered) { wasCovered = covered; return@LaunchedEffect }
        wasCovered = false
        delay(60)
        runCatching { if (inResults) results.requestFocus() else firstKey.requestFocus() }
    }
    val hits = rememberLiveHits(text)
    // Focus stays in here: the page underneath must not be reached by going past an edge. While a programme's
    // page lies over the search, the search lets go: that page has to be able to take the focus.
    Row(Modifier.fillMaxSize().background(Brush.horizontalGradient(0f to Ink.Bg, 0.75f to Ink.Bg.copy(alpha = 0.97f), 1f to Ink.Bg.copy(alpha = 0.9f)))
        .focusProperties { if (covered) enter = { FocusRequester.Cancel } else exit = { FocusRequester.Cancel } }.focusGroup().padding(top = 48.dp)) {
        SearchKeyboard(text, { text = it }, firstKey, Modifier.width(300.dp).padding(start = 48.dp).focusRestorer { firstKey }, hint = stringResource(R.string.search_live_hint))
        LazyColumn(Modifier.weight(1f).fillMaxHeight().focusRequester(results).onFocusChanged { if (!covered) inResults = it.hasFocus }.focusRestorer(),
            contentPadding = PaddingValues(start = 28.dp, end = 48.dp, top = 8.dp, bottom = 48.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)) {
            when {
                LiveSearch.words(text).sumOf { it.length } < 2 -> item { Text(stringResource(R.string.search_live_explain), style = MaterialTheme.typography.titleMedium, color = Ink.Muted) }
                hits == null -> Unit
                hits.isEmpty -> item { Text(stringResource(R.string.nothing_found_for, text), style = MaterialTheme.typography.titleLarge, color = Ink.Muted) }
                else -> liveHits(hits, 40, onChannel, onAiring)
            }
        }
    }
}
