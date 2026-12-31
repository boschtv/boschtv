package nl.boschtv.tv.ui

import nl.boschtv.tv.R
import androidx.compose.ui.res.stringResource
import android.content.Intent
import android.speech.RecognizerIntent
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRestorer
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.unit.dp
import androidx.tv.material3.Icon
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import nl.boschtv.tv.core.Alphabet
import nl.boschtv.tv.data.Card

/** On-screen keyboard on the left, live results on the right: far quicker with a remote than the system keyboard. */
/** Search over the whole catalog, or with [service] only within that streaming service. */
@Composable
fun SearchScreen(nav: Nav, focus: FocusRequester, service: nl.boschtv.tv.core.Service? = null, initial: String? = null) {
    val c = rememberContainer()
    var text by remember(initial) { mutableStateOf(initial.orEmpty()) }
    var titles by remember { mutableStateOf<List<Card>>(emptyList()) }
    // Live TV too (not within one streaming service): channels, and matches and shows on now, later or from catch-up.
    val live = if (service == null) rememberLiveHits(text) else null
    val ctx = androidx.compose.ui.platform.LocalContext.current
    val firstKey = remember { FocusRequester() }
    LaunchedEffect(text) {
        if (text.trim().length < 2) { titles = emptyList(); return@LaunchedEffect }
        delay(180)
        titles = c.catalog.search(text, services = service?.bit ?: 0L)
    }
    LaunchedEffect(Unit) { delay(120); runCatching { firstKey.requestFocus() } }

    // The page takes on the colour of the poster the remote is on, as the home screen does with its picture.
    val art = remember { mutableStateOf<String?>(null) }
    PageTint(art)
    // Live TV is found after the films and goes above them. A grid keeps the first item it shows in place,
    // which would leave the live rows out of sight above: while the remote is not in the results they show
    // from the top. With the remote on a result, that result stays where it is.
    val grid = androidx.compose.foundation.lazy.grid.rememberLazyGridState()
    var inResults by remember { mutableStateOf(false) }
    LaunchedEffect(live) { if (!inResults) grid.requestScrollToItem(0) }
    Row(Modifier.fillMaxSize().padding(top = 84.dp)) {
        SearchKeyboard(text, { text = it }, firstKey, Modifier.width(300.dp).padding(start = EDGE).focusRequester(focus).focusRestorer { firstKey },
            hint = if (service != null) stringResource(R.string.search_in, service.label) else stringResource(R.string.search_hint))
        RingHostBox(Modifier.fillMaxSize()) {
            LazyVerticalGrid(
                columns = GridCells.Adaptive(POSTER_W),
                state = grid,
                modifier = Modifier.fillMaxSize().onFocusChanged { inResults = it.hasFocus },
                contentPadding = PaddingValues(start = 28.dp, end = EDGE, top = 22.dp, bottom = 48.dp),
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                val rows = live?.let { liveRows(it, 10) }.orEmpty()
                items(rows, key = { it.first }, span = { GridItemSpan(maxLineSpan) }) { (_, row) ->
                    LiveRow(row, { ch -> nl.boschtv.tv.player.Playback.live(ctx, ch.main.id) }, nav.openProgramme)
                }
                if (rows.isNotEmpty() && titles.isNotEmpty()) item(span = { GridItemSpan(maxLineSpan) }) { Text(stringResource(R.string.films_and_series), style = MaterialTheme.typography.titleLarge, color = Ink.Text, modifier = Modifier.padding(top = 10.dp)) }
                items(titles, key = { it.key }) { card -> PosterCard(card, { nav.openTitle(card.key) }, onFocus = { art.value = card.poster }) }
                if (text.trim().length >= 2 && titles.isEmpty() && (service != null || live?.isEmpty == true)) item(span = { GridItemSpan(maxLineSpan) }) {
                    Text(stringResource(R.string.nothing_found_for, text), style = MaterialTheme.typography.titleLarge, color = Ink.Muted)
                }
            }
        }
    }
}

/**
 * The letters and numbers as keys, with speak, space, delete and clear: far quicker with a remote than the
 * system keyboard. What was typed shows above it ([hint] while nothing is). Who watches in a language with an
 * alphabet of its own has one more key, that switches the letters ([Alphabet.offered]); the text stays.
 */
@Composable
fun SearchKeyboard(text: String, onText: (String) -> Unit, firstKey: FocusRequester, modifier: Modifier = Modifier, hint: String) {
    val c = rememberContainer()
    val content by c.prefs.content.collectAsState(nl.boschtv.tv.core.ContentPrefs())
    val profile = c.profiles.active.collectAsState().value?.id
    val lastUsed by c.prefs.keyboards.collectAsState(emptyMap())
    val alphabets = remember(content) { Alphabet.offered(content) }
    // Pressed here, or what this profile typed with last time.
    var pressed by remember(profile) { mutableStateOf<String?>(null) }
    val alphabet = Alphabet.chosen(pressed ?: lastUsed[profile], alphabets)
    // Speak instead of type: uses the TV's own speech recognition when it has one.
    val voice = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
        r.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull()?.let(onText)
    }
    val prompt = stringResource(R.string.search_prompt)
    val speak = {
        runCatching {
            voice.launch(Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE, alphabet.speech(content))
                .putExtra(RecognizerIntent.EXTRA_PROMPT, prompt))
        }
        Unit
    }
    Column(modifier) {
        Box(Modifier.fillMaxWidth().height(48.dp), contentAlignment = Alignment.CenterStart) {
            Text(text.ifEmpty { hint }, style = MaterialTheme.typography.headlineMedium,
                color = if (text.isEmpty()) Ink.Muted else Ink.Text, maxLines = 1)
        }
        val rowEnds = remember(alphabet) { alphabet.rows.map { FocusRequester() } }
        alphabet.rows.forEachIndexed { r, line ->
            Row(horizontalArrangement = Arrangement.spacedBy(4.dp), modifier = Modifier.padding(top = 4.dp)) {
                line.forEachIndexed { i, k ->
                    // Left on the first key jumps to the last key of the row. Right on the last key goes to the results.
                    val wrap = when {
                        line.size == 1 -> Modifier
                        i == 0 -> Modifier.focusProperties { left = rowEnds[r] }
                        i == line.lastIndex -> Modifier.focusRequester(rowEnds[r])
                        else -> Modifier
                    }
                    Tile({ onText(text + k) }, Modifier.size(38.dp).then(if (r == 0 && i == alphabet.first) Modifier.focusRequester(firstKey) else Modifier).then(wrap), scale = 1f, ring = false, focusedColor = Ink.Text, focusedContent = Ink.Bg) {
                        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { Text(k.uppercase(), style = MaterialTheme.typography.titleMedium) }
                    }
                }
            }
        }
        // As wide as the letters together: four keys, or five of which the last has the room of two letters.
        val key = Modifier.size(if (alphabets.size > 1) 38.dp else 59.dp, 38.dp)
        val lastKey = if (alphabets.size > 1) Modifier.size(80.dp, 38.dp) else key
        Row(horizontalArrangement = Arrangement.spacedBy(4.dp), modifier = Modifier.padding(top = 8.dp)) {
            if (alphabets.size > 1) {
                val next = alphabets[(alphabets.indexOf(alphabet) + 1) % alphabets.size]
                Tile({ pressed = next.name; profile?.let { id -> c.scope.launch { c.prefs.setKeyboard(id, next.name) } } }, key, scale = 1f, ring = false, focusedColor = Ink.Text, focusedContent = Ink.Bg) { Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { Text(next.label, style = MaterialTheme.typography.labelLarge, maxLines = 1) } }
            }
            Tile(speak, key, scale = 1f, ring = false, color = Ink.Accent, focusedColor = Ink.Text, focusedContent = Ink.Bg) { Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { Icon(Sym.Mic.vector(), stringResource(R.string.key_speak)) } }
            Tile({ onText("$text ") }, key, scale = 1f, ring = false, focusedColor = Ink.Text, focusedContent = Ink.Bg) { Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { Icon(Sym.SpaceBar.vector(), stringResource(R.string.key_space)) } }
            Tile({ onText(text.dropLast(1)) }, key, scale = 1f, ring = false, focusedColor = Ink.Text, focusedContent = Ink.Bg) { Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { Icon(Sym.Backspace.vector(), stringResource(R.string.key_delete)) } }
            Tile({ onText("") }, lastKey, scale = 1f, ring = false, focusedColor = Ink.Text, focusedContent = Ink.Bg) { Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { Text(stringResource(R.string.key_clear), style = MaterialTheme.typography.labelLarge) } }
        }
    }
}
