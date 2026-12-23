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
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import nl.boschtv.tv.R
import nl.boschtv.tv.core.ContentPrefs
import nl.boschtv.tv.core.Country
import nl.boschtv.tv.core.Language
import nl.boschtv.tv.core.TvCountry

/** What the viewer watches films and series in, in order: Settings and the first login. */
@Composable
fun LanguageChoices(content: ContentPrefs, onChange: (ContentPrefs) -> Unit) = OrderedChoices(
    chosen = content.languages,
    choices = remember(content.languages) { (Language.choices - content.languages.toSet()).sortedWith(byName { it.title() }) },
    key = { it.name }, name = { it.title() },
    onChange = { onChange(content.copy(languages = it)) },
)

/** The countries whose TV channels to show, in order. [counts]: how many channels the provider has of each, when known. */
@Composable
fun CountryChoices(content: ContentPrefs, counts: Map<Country, Int>, onChange: (ContentPrefs) -> Unit) {
    val chosen = content.tv.map { it.country }
    val rest = remember(counts, chosen) {
        (counts.keys.sortedByDescending { counts[it] } + (Country.entries - counts.keys).sortedWith(byName { it.title() })) - chosen.toSet()
    }
    val sportOnly = stringResource(R.string.sport_only)
    OrderedChoices(
        chosen = content.tv,
        choices = rest.map { TvCountry(it, sportOnly = false) },
        // What the provider has comes first; the other countries only when asked for.
        shownFirst = if (counts.size > 1) counts.keys.count { it !in chosen } else rest.size,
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

/** By name in the TV's language: "Österreich" with the O, not after Z. */
private fun <T> byName(name: (T) -> String): Comparator<T> {
    val order = java.text.Collator.getInstance()
    return Comparator { a, b -> order.compare(name(a), name(b)) }
}

/**
 * A short list in the viewer's own order, as buttons: "1 Persian", "2 English", "Add". Choosing one opens
 * what can be done with it underneath (put it first, remove it, and [actions]); the last one always stays.
 */
@Composable
private fun <T> OrderedChoices(
    chosen: List<T>, choices: List<T>, key: (T) -> String, name: @Composable (T) -> String, onChange: (List<T>) -> Unit,
    shownFirst: Int = choices.size, choiceName: @Composable (T) -> String = name,
    actions: @Composable (T, change: (T) -> Unit) -> Unit = { _, _ -> },
) {
    var open by remember { mutableStateOf<String?>(null) }
    var adding by remember { mutableStateOf(false) }
    var all by remember { mutableStateOf(false) }
    // The button that was pressed may be gone afterwards; the remote then goes on from the one it was about.
    val target = remember { FocusRequester() }
    var refocus by remember { mutableStateOf(0) }
    LaunchedEffect(refocus) { if (refocus > 0) { kotlinx.coroutines.delay(60); runCatching { target.requestFocus() } } }
    var at by remember { mutableStateOf<String?>(null) }
    fun go(to: String) { at = to; refocus++ }
    val spaced = Arrangement.spacedBy(6.dp)

    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        FlowRow(Modifier.focusGroup(), horizontalArrangement = spaced, verticalArrangement = spaced) {
            chosen.forEachIndexed { i, it ->
                val k = key(it)
                Pill("${i + 1}  ${name(it)}", { adding = false; open = if (open == k) null else k }, if (at == k) Modifier.focusRequester(target) else Modifier,
                    selected = true, primary = open == k)
            }
            if (choices.isNotEmpty()) Pill(stringResource(R.string.add_choice), { open = null; adding = !adding }, selected = true, icon = if (adding) Sym.ExpandLess else Sym.Add)
        }
        val i = chosen.indexOfFirst { key(it) == open }
        if (i >= 0) FlowRow(Modifier.focusGroup(), horizontalArrangement = spaced, verticalArrangement = spaced) {
            val it = chosen[i]
            fun move(to: Int) { onChange((chosen - it).toMutableList().apply { add(to, it) }); go(key(it)) }
            actions(it) { new -> onChange(chosen.map { old -> if (key(old) == key(it)) new else old }) }
            if (i > 0) Pill(stringResource(R.string.put_first), { move(0) }, selected = true)
            if (i > 1) Pill(stringResource(R.string.move_forward), { move(i - 1) }, selected = true)
            if (chosen.size > 1) Pill(stringResource(R.string.remove_choice), {
                open = null
                onChange(chosen - it); go(key(chosen[if (i > 0) i - 1 else 1]))
            }, selected = true)
        }
        if (adding) FlowRow(Modifier.focusGroup(), horizontalArrangement = spaced, verticalArrangement = spaced) {
            for (it in if (all) choices else choices.take(shownFirst)) Pill(choiceName(it), {
                adding = false; open = key(it)
                onChange(chosen + it); go(key(it))
            }, selected = true)
            if (!all && shownFirst < choices.size) Pill(stringResource(R.string.more_countries), { all = true }, selected = true, icon = Sym.ExpandMore)
        }
    }
}
