package nl.boschtv.tv.ui

import androidx.activity.compose.BackHandler
import androidx.compose.animation.ExperimentalSharedTransitionApi
import androidx.compose.animation.animateBounds
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.layout.LookaheadScope
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.dp
import androidx.tv.material3.Icon
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import nl.boschtv.tv.R
import nl.boschtv.tv.core.ContentPrefs
import nl.boschtv.tv.core.Country
import nl.boschtv.tv.core.Language
import nl.boschtv.tv.core.TvCountry

/** The panel at the right of a page, one at a time. Closing it gives the remote back to what opened it. */
class Panels(private val scope: CoroutineScope) {
    var open by mutableStateOf<(@Composable () -> Unit)?>(null)
        private set
    private var from: FocusRequester? = null
    /** The remote is on its way to a line of our choosing. */
    var going = false
        private set

    fun show(from: FocusRequester, panel: @Composable () -> Unit) { this.from = from; open = panel }

    /** [to]: where the remote goes instead, when what opened it is gone. */
    fun close(to: FocusRequester? = from) { open = null; to?.let(::go) }

    /** What takes the focus may still have to appear. */
    fun go(to: FocusRequester) {
        scope.launch {
            repeat(60) {
                going = true
                val there = runCatching { to.requestFocus() }.getOrDefault(false)
                going = false
                if (there) return@launch
                delay(30)
            }
        }
    }
}

@Composable
fun rememberPanels(): Panels { val scope = rememberCoroutineScope(); return remember { Panels(scope) } }

/**
 * What the viewer watches films and series in, in order: Settings and the first login. [counts]: how many of
 * them the provider has in each language, when known.
 */
@Composable
fun LanguageChoices(content: ContentPrefs, counts: Map<Language, Int>, panels: Panels, moving: Moving, first: FocusRequester = remember { FocusRequester() }, onChange: (ContentPrefs) -> Unit) {
    OrderedChoices(
        block = "languages", title = stringResource(R.string.languages_title), hint = stringResource(R.string.languages_hint),
        chosen = content.languages, key = { it.name }, name = { it.title() },
        panels = panels, moving = moving, first = first, onChange = { onChange(content.copy(languages = it)) },
        add = { done ->
            AddPanel(stringResource(R.string.add_language), stringResource(R.string.have_titles), Language.choices - content.languages.toSet(), counts, { it.title() }, { panels.close() }, done)
        },
    )
}

/** The countries whose TV channels to show, in order. [counts]: how many channels the provider has of each, when known. */
@Composable
fun CountryChoices(content: ContentPrefs, counts: Map<Country, Int>, panels: Panels, moving: Moving, onChange: (ContentPrefs) -> Unit) {
    OrderedChoices(
        block = "countries", title = stringResource(R.string.countries_title), hint = stringResource(R.string.countries_hint),
        chosen = content.tv, key = { it.country.code }, name = { it.country.title() }, tag = { if (it.sportOnly) Texts.get(R.string.sport_only) else null },
        panels = panels, moving = moving, onChange = { onChange(content.copy(tv = it)) },
        about = stringResource(R.string.country_which),
        choices = { tv, first, change ->
            item { ChoiceRow(stringResource(R.string.all_channels), !tv.sportOnly, { change(tv.copy(sportOnly = false)) }, if (tv.sportOnly) Modifier else Modifier.focusRequester(first)) }
            item { ChoiceRow(stringResource(R.string.sport_only), tv.sportOnly, { change(tv.copy(sportOnly = true)) }, if (tv.sportOnly) Modifier.focusRequester(first) else Modifier, detail = stringResource(R.string.sport_only_hint)) }
        },
        add = { done ->
            AddPanel(stringResource(R.string.add_country), stringResource(R.string.have_channels), Country.entries - content.tv.map { it.country }.toSet(), counts, { it.title() }, { panels.close() }) { done(TvCountry(it, sportOnly = false)) }
        },
    )
}

/** What is not chosen yet: what the provider has first, most of it in front, then the others by name. */
@Composable
private fun <T> AddPanel(title: String, have: String, rest: List<T>, counts: Map<T, Int>, name: (T) -> String, onDone: () -> Unit, onPick: (T) -> Unit) {
    val (known, others) = remember(rest, counts) {
        // By name in the TV's language: "Österreich" with the O, not after Z.
        val order = java.text.Collator.getInstance()
        val (a, b) = rest.partition { (counts[it] ?: 0) > 0 }
        a.sortedByDescending { counts[it] } to b.sortedWith { x, y -> order.compare(name(x), name(y)) }
    }
    val first = remember { FocusRequester() }
    val number = remember { java.text.NumberFormat.getIntegerInstance(AppLanguage.locale) }
    SidePanel(title, onDone, subtitle = stringResource(R.string.add_at_end), first = first) {
        if (known.isNotEmpty()) panelHeading(have)
        items(known.size) { i -> ChoiceRow(name(known[i]), false, { onPick(known[i]) }, if (i == 0) Modifier.focusRequester(first) else Modifier, value = number.format(counts[known[i]])) }
        if (known.isNotEmpty() && others.isNotEmpty()) panelHeading(Texts.get(R.string.have_none))
        items(others.size) { i -> ChoiceRow(name(others[i]), false, { onPick(others[i]) }, if (i == 0 && known.isEmpty()) Modifier.focusRequester(first) else Modifier) }
    }
}

/** Which list on the page is being put in another order, if any: the rest of the page steps back meanwhile. */
class Moving { var block by mutableStateOf<String?>(null) }

/** Steps back while another part of the page is being reordered: dimmed, and out of the remote's reach. */
@Composable
fun Modifier.aside(moving: Moving, block: String? = null): Modifier {
    val aside = moving.block != null && moving.block != block
    val alpha by animateFloatAsState(if (aside) 0.35f else 1f, label = "aside")
    return alpha(alpha).focusProperties { if (aside) enter = { FocusRequester.Cancel } }.focusGroup()
}

/**
 * A short list in the viewer's own order, as small tiles: "1 Dutch", "2 English", and Add. OK on one opens what else
 * can be done with it ([choices], and taking it away; the last one always stays). Reorder works as on the Google TV
 * home screen, and as with the profiles: OK picks one up, left and right move it, OK puts it down and Back puts it back.
 */
@OptIn(ExperimentalSharedTransitionApi::class)
@Composable
private fun <T> OrderedChoices(
    block: String, title: String, hint: String, chosen: List<T>, key: (T) -> String, name: (T) -> String, tag: (T) -> String? = { null },
    panels: Panels, moving: Moving, first: FocusRequester = remember { FocusRequester() }, onChange: (List<T>) -> Unit,
    about: String? = null, choices: androidx.compose.foundation.lazy.LazyListScope.(T, FocusRequester, change: (T) -> Unit) -> Unit = { _, _, _ -> },
    add: @Composable (done: (T) -> Unit) -> Unit,
) {
    val reordering = moving.block == block
    // While reordering: the keys as they stand on the screen, the one picked up, and how they stood before that.
    var order by remember { mutableStateOf(emptyList<String>()) }
    var held by remember { mutableStateOf<String?>(null) }
    var before by remember { mutableStateOf(emptyList<String>()) }
    val shown = if (reordering) chosen.sortedBy { order.indexOf(key(it)) } else chosen
    val spots = remember { mutableMapOf<String, FocusRequester>() }
    fun spot(k: String) = spots.getOrPut(k) { FocusRequester() }
    val addSpot = remember { FocusRequester() }
    val reorderSpot = remember { FocusRequester() }

    fun carry(k: String, to: Int) { if (to in order.indices) order = (order - k).toMutableList().apply { add(to, k) } }
    fun press(it: T) {
        val k = key(it)
        when (held) {
            null -> { before = order; held = k }
            k -> { held = null; if (order != before) onChange(shown) }
            else -> carry(held!!, order.indexOf(k))
        }
    }
    fun finish() { held = null; moving.block = null; panels.go(reorderSpot) }
    BackHandler(reordering) { if (held != null) { order = before; held = null } else finish() }
    // Another page of the settings, or the page is gone: nothing stays picked up.
    androidx.compose.runtime.DisposableEffect(Unit) { onDispose { if (moving.block == block) moving.block = null } }

    Column(Modifier.aside(moving, block), verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(title, style = MaterialTheme.typography.titleMedium, color = Ink.Text)
        val lifted = held?.let { h -> chosen.firstOrNull { key(it) == h } }
        Box {
            // Keeps its room while reordering, so the tiles stay where they are when a shorter line takes its place.
            Text(hint, style = MaterialTheme.typography.bodyMedium, color = Ink.Muted, modifier = if (reordering) Modifier.alpha(0f).clearAndSetSemantics {} else Modifier)
            if (reordering) Text(if (lifted != null) stringResource(R.string.move_this, name(lifted)) else stringResource(R.string.move_pick),
                style = MaterialTheme.typography.bodyMedium, color = Ink.Text)
        }
        // While reordering the remote stays in this line.
        Row(Modifier.fillMaxWidth().padding(top = 8.dp).focusProperties { if (reordering) exit = { FocusRequester.Cancel } }.focusGroup(), verticalAlignment = Alignment.Top) {
            LookaheadScope {
                FlowRow(Modifier.weight(1f), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    shown.forEachIndexed { i, it ->
                        val k = key(it)
                        // The same tile wherever it moves to, so it slides there and the remote stays on it.
                        key(k) {
                            OrderTile(
                                i + 1, name(it), tag(it), held = held == k, dimmed = held != null && held != k, back = i > 0, forward = i < shown.lastIndex,
                                place = Modifier.animateBounds(this@LookaheadScope),
                                modifier = (if (i == 0) Modifier.focusRequester(first) else Modifier).focusRequester(spot(k)).onPreviewKeyEvent { e ->
                                    if (held != k || e.type != KeyEventType.KeyDown) false
                                    else when (e.key) {
                                        Key.DirectionLeft -> { carry(k, i - 1); panels.go(spot(k)); true }
                                        Key.DirectionRight -> { carry(k, i + 1); panels.go(spot(k)); true }
                                        // In the hand it does not leave the line.
                                        Key.DirectionUp, Key.DirectionDown -> true
                                        else -> false
                                    }
                                },
                            ) {
                                if (reordering) press(it) else panels.show(spot(k)) {
                                    // As it is now: a choice in the panel changes it.
                                    val now = chosen.firstOrNull { c -> key(c) == k } ?: it
                                    OnePanel(name(now), about, now, last = chosen.size < 2, { panels.close() }, choices,
                                        onChange = { new -> onChange(chosen.map { old -> if (key(old) == k) new else old }); panels.close() },
                                        onRemove = {
                                            val at = chosen.indexOfFirst { c -> key(c) == k }
                                            onChange(chosen - now); panels.close(spot(key(chosen[if (at > 0) at - 1 else 1])))
                                        })
                                }
                            }
                        }
                    }
                    if (!reordering) Pill(stringResource(R.string.add_choice), {
                        panels.show(addSpot) { add { new -> onChange(chosen + new); panels.close(spot(key(new))) } }
                    }, Modifier.focusRequester(addSpot), icon = Sym.Add, height = 34.dp)
                }
            }
            if (reordering) Pill(stringResource(R.string.done), ::finish, selected = true, height = 34.dp)
            else if (chosen.size > 1) Pill(stringResource(R.string.reorder), {
                order = chosen.map(key); held = null; moving.block = block
                panels.go(spot(key(chosen.first())))
            }, Modifier.focusRequester(reorderSpot), icon = Sym.SwapHoriz, height = 34.dp)
        }
    }
}

/** What can be done with one language or country. */
@Composable
private fun <T> OnePanel(
    title: String, about: String?, it: T, last: Boolean, onDone: () -> Unit,
    choices: androidx.compose.foundation.lazy.LazyListScope.(T, FocusRequester, change: (T) -> Unit) -> Unit, onChange: (T) -> Unit, onRemove: () -> Unit,
) {
    val first = remember { FocusRequester() }
    SidePanel(title, onDone, subtitle = about, first = first) {
        choices(it, first, onChange)
        if (last) panelNote(Texts.get(R.string.one_stays))
        else item { ChoiceRow(stringResource(R.string.remove_named, title), false, onRemove, (if (about == null) Modifier.focusRequester(first) else Modifier).padding(top = 6.dp), icon = Sym.Close.vector()) }
    }
}

/** One of the small tiles: its place, its name, and [tag] behind it. [held]: picked up, so larger and ringed, with an arrow to each side it can go to. */
@Composable
private fun OrderTile(n: Int, name: String, tag: String?, held: Boolean, dimmed: Boolean, back: Boolean, forward: Boolean, place: Modifier, modifier: Modifier, onClick: () -> Unit) {
    val alpha by animateFloatAsState(if (dimmed) 0.45f else 1f, label = "dimmed")
    Row(place.alpha(alpha).padding(horizontal = if (held) 4.dp else 0.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(if (held) 6.dp else 0.dp)) {
        if (held) Turn(90f, back)
        Tile(onClick, modifier.height(34.dp), shape = RoundedCornerShape(10.dp), scale = if (held) 1.1f else 1.04f, color = Ink.SurfaceHi,
            focusedColor = if (held) Ink.SurfaceHi else Ink.Text, focusedContent = if (held) Ink.Text else Ink.Bg, ring = held) {
            Row(Modifier.fillMaxHeight().padding(horizontal = 11.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("$n", style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.Normal), modifier = Modifier.alpha(0.65f))
                Text(name, style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.SemiBold), maxLines = 1)
                if (tag != null) Text(tag, style = MaterialTheme.typography.labelSmall, color = Ink.AccentSoft, maxLines = 1)
            }
        }
        if (held) Turn(-90f, forward)
    }
}

@Composable
private fun Turn(turn: Float, on: Boolean) = Icon(Sym.ExpandMore.vector(), null, tint = Ink.Text, modifier = Modifier.size(20.dp).rotate(turn).alpha(if (on) 1f else 0f))
