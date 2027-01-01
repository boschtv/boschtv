package nl.boschtv.tv.ui

import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.layout.ContentScale
import coil.compose.AsyncImage
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch
import nl.boschtv.tv.R
import nl.boschtv.tv.data.Card
import nl.boschtv.tv.data.db.KIND_SERIES

/**
 * Holding OK on a film or series: what can be done with it without opening its page (play it, put it on
 * My List, say whether you like it, tick off a series seen before; in Continue watching, take it out of there). The tile gets the remote
 * back when the menu closes.
 */
object CardMenu {
    class Shown(val card: Card, val row: String?, val tile: FocusRequester?)
    val shown = MutableStateFlow<Shown?>(null)
    fun open(card: Card, row: String?, tile: FocusRequester?) {
        // A film series is no title: there is nothing to play, rate or put on a list.
        if (nl.boschtv.tv.data.SeriesList.idOf(card.key) == null) shown.value = Shown(card, row, tile)
    }
}

@Composable
fun CardMenuHost(nav: Nav) {
    // Outlives the menu: what is still to be done when it closes (the remote back on the tile) goes on.
    val scope = rememberCoroutineScope()
    val s = CardMenu.shown.collectAsState().value ?: return
    val c = rememberContainer()
    val card = s.card
    var inList by remember(card.key) { mutableStateOf<Boolean?>(null) }
    var liked by remember(card.key) { mutableStateOf<Boolean?>(null) }
    var ready by remember(card.key) { mutableStateOf(false) }
    LaunchedEffect(card.key) { inList = c.library.inList(card.key); liked = c.library.rating(card.key); ready = true }
    // Closed: the tile it came from has the remote again. Gone somewhere else: nothing to give back.
    fun close(back: Boolean = true) {
        CardMenu.shown.value = null
        if (back) s.tile?.let { t -> scope.launch { delay(60); runCatching { t.requestFocus() } } }
    }
    var marking by remember(card.key) { mutableStateOf(false) }
    if (marking) { WatchedPanel(card.key, card.title) { close() }; return }
    val inContinue = s.row == "continue" || card.progress != null
    class Line(val label: String, val icon: Sym, val toggle: Boolean? = null, val run: () -> Unit)
    val lines = buildList {
        add(Line(Texts.get(R.string.like), Sym.ThumbUp, liked == true) { scope.launch { liked = if (liked == true) null else true; c.library.rate(card.key, liked) } })
        add(Line(Texts.get(R.string.dislike), Sym.ThumbDown, liked == false) { scope.launch { liked = if (liked == false) null else false; c.library.rate(card.key, liked) } })
        if (card.kind == KIND_SERIES) add(Line(Texts.get(R.string.mark_watched), Sym.Check) { marking = true })
        if (inContinue) add(Line(Texts.get(R.string.remove_from_continue), Sym.Delete) {
            // The remote goes back to the tile first; Home moves it on when the tile is gone.
            close(); c.scope.launch { c.library.removeFromContinue(card.key) }
        })
    }
    val buttons = listOf(
        PanelButton(Texts.get(R.string.play), Sym.PlayArrow) { close(false); nav.resumeTitle(card.key) },
        PanelButton(Texts.get(R.string.more_info), Sym.Info) { close(false); nav.openTitle(card.key) },
        PanelButton(Texts.get(R.string.tab_my_list), if (inList == true) Sym.BookmarkAdded else Sym.BookmarkAdd, inList == true) { scope.launch { inList = c.library.toggleList(card.key) } },
    )
    val first = remember { FocusRequester() }
    val kind = Texts.get(if (card.kind == KIND_SERIES) R.string.kind_series else R.string.kind_movie)
    // How far it is stands under the title, where "Play" goes on.
    val about = listOfNotNull(kind, card.year?.toString(), card.label.takeIf { card.progress != null }).joinToString(" · ")
    SidePanel(card.title, { close() }, subtitle = about, first = first, ready = ready, header = {
        PictureHeader(card.title, about, picture = card.backdrop?.let { url -> { AsyncImage(url, null, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize()) } })
    }) {
        item(key = "buttons") { PanelButtons(buttons, first) }
        itemsIndexed(lines) { _, l ->
            ChoiceRow(l.label, false, l.run, icon = l.icon.vector(l.toggle == true),
                toggle = l.toggle, opens = l.toggle == null && l.icon != Sym.Delete)
        }
    }
}
