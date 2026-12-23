package nl.boschtv.tv.ui

import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import nl.boschtv.tv.R
import nl.boschtv.tv.core.ContentPrefs
import nl.boschtv.tv.core.Country
import nl.boschtv.tv.core.Language
import nl.boschtv.tv.core.TvCountry

/**
 * What the viewer watches films and series in, in order: Settings and the first login. [counts]: how many of
 * them the provider has in each language, when known.
 */
@Composable
fun LanguageChoices(content: ContentPrefs, counts: Map<Language, Int>, onChange: (ContentPrefs) -> Unit) {
    val rest = remember(counts, content.languages) { providersFirst(Language.choices, counts, content.languages) { it.title() } }
    OrderedChoices(
        chosen = content.languages, choices = rest,
        shownFirst = firstOf(rest, counts), more = stringResource(R.string.other_languages),
        key = { it.name }, name = { it.title() },
        choiceName = { listOfNotNull(it.title(), counts[it]?.toString()).joinToString(" · ") },
        onChange = { onChange(content.copy(languages = it)) },
    )
}

/** The countries whose TV channels to show, in order. [counts]: how many channels the provider has of each, when known. */
@Composable
fun CountryChoices(content: ContentPrefs, counts: Map<Country, Int>, onChange: (ContentPrefs) -> Unit) {
    val chosen = content.tv.map { it.country }
    val rest = remember(counts, chosen) { providersFirst(Country.entries, counts, chosen) { it.title() } }
    val sportOnly = stringResource(R.string.sport_only)
    OrderedChoices(
        chosen = content.tv,
        choices = rest.map { TvCountry(it, sportOnly = false) },
        shownFirst = firstOf(rest, counts), more = stringResource(R.string.more_countries),
        key = { it.country.code },
        name = { it.country.title() + if (it.sportOnly) " · $sportOnly" else "" },
        choiceName = { tv -> listOfNotNull(tv.country.title(), counts[tv.country]?.toString()).joinToString(" · ") },
        onChange = { onChange(content.copy(tv = it)) },
        actions = { tv, change ->
            Pill(stringResource(R.string.all_channels), { change(tv.copy(sportOnly = false)) }, selected = true, primary = !tv.sportOnly)
            Pill(sportOnly, { change(tv.copy(sportOnly = true)) }, selected = true, primary = tv.sportOnly)
        },
    )
}

/** What is not chosen yet: what the provider has first, most of it in front, then the others by name. */
private fun <T> providersFirst(all: List<T>, counts: Map<T, Int>, chosen: List<T>, name: (T) -> String): List<T> =
    counts.keys.sortedByDescending { counts[it] } + (all - counts.keys).sortedWith(byName(name)) - chosen.toSet()

/** How many of them to show before "More": what the provider has, or all when that says nothing. */
private fun <T> firstOf(rest: List<T>, counts: Map<T, Int>): Int = rest.count { it in counts }.takeIf { it > 0 && counts.size > 1 } ?: rest.size

/** By name in the TV's language: "Österreich" with the O, not after Z. */
private fun <T> byName(name: (T) -> String): Comparator<T> {
    val order = java.text.Collator.getInstance()
    return Comparator { a, b -> order.compare(name(a), name(b)) }
}

/**
 * A short list in the viewer's own order, as buttons: "1 Persian", "2 English", "Add". Choosing one picks it
 * up: left and right then move it ("‹ 1 Persian ›") until it is chosen again. Underneath is what else can be
 * done with it (remove it, and [actions]); the last one always stays.
 */
@Composable
private fun <T> OrderedChoices(
    chosen: List<T>, choices: List<T>, key: (T) -> String, name: @Composable (T) -> String, onChange: (List<T>) -> Unit,
    shownFirst: Int, more: String, choiceName: @Composable (T) -> String,
    actions: @Composable (T, change: (T) -> Unit) -> Unit = { _, _ -> },
) {
    var open by remember { mutableStateOf<String?>(null) }
    var adding by remember { mutableStateOf(false) }
    var all by remember { mutableStateOf(false) }
    // The button that was pressed may be gone afterwards; the remote then goes on from the one it was about,
    // which is only there once the choice has been saved.
    val target = remember { FocusRequester() }
    var refocus by remember { mutableStateOf(0) }
    LaunchedEffect(refocus) {
        if (refocus > 0) for (n in 1..16) {
            kotlinx.coroutines.delay(60)
            if (runCatching { target.requestFocus(androidx.compose.ui.focus.FocusDirection.Enter) }.getOrDefault(false)) break
        }
    }
    var at by remember { mutableStateOf<String?>(null) }
    fun go(to: String) { at = to; refocus++ }
    val spaced = Arrangement.spacedBy(6.dp)

    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        FlowRow(Modifier.focusGroup(), horizontalArrangement = spaced, verticalArrangement = spaced) {
            chosen.forEachIndexed { i, it ->
                val k = key(it)
                val up = open == k
                fun move(to: Int): Boolean {
                    if (to in chosen.indices) { onChange((chosen - it).toMutableList().apply { add(to, it) }); go(k) }
                    return true   // At either end it stays where it is, and so does the remote.
                }
                // The same button wherever it moves to, so the remote stays on it.
                androidx.compose.runtime.key(k) {
                    Pill("${i + 1}  ${name(it)}", { adding = false; open = if (up) null else k },
                        (if (at == k) Modifier.focusRequester(target) else Modifier).onPreviewKeyEvent { e ->
                            if (!up || chosen.size < 2 || e.type != KeyEventType.KeyDown) false
                            else when (e.key) { Key.DirectionLeft -> move(i - 1); Key.DirectionRight -> move(i + 1); else -> false }
                        },
                        selected = true, primary = up, back = up && i > 0, forward = up && i < chosen.lastIndex)
                }
            }
            if (choices.isNotEmpty()) Pill(stringResource(R.string.add_choice), { open = null; adding = !adding }, selected = true, icon = if (adding) Sym.ExpandLess else Sym.Add)
        }
        val i = chosen.indexOfFirst { key(it) == open }
        if (i >= 0) FlowRow(Modifier.focusGroup(), horizontalArrangement = spaced, verticalArrangement = spaced) {
            val it = chosen[i]
            actions(it) { new -> onChange(chosen.map { old -> if (key(old) == key(it)) new else old }) }
            if (chosen.size > 1) Pill(stringResource(R.string.remove_choice), {
                open = null
                onChange(chosen - it); go(key(chosen[if (i > 0) i - 1 else 1]))
            }, selected = true)
        }
        if (adding) FlowRow(Modifier.focusGroup(), horizontalArrangement = spaced, verticalArrangement = spaced) {
            for (it in if (all) choices else choices.take(shownFirst)) Pill(choiceName(it), {
                adding = false; open = key(it)
                onChange(chosen + it); go(key(it))
            }, if (at == key(it)) Modifier.focusRequester(target) else Modifier, selected = true)
            if (!all && shownFirst < choices.size) Pill(more, { all = true; go(key(choices[shownFirst])) }, selected = true, icon = Sym.ExpandMore)
        }
    }
}
