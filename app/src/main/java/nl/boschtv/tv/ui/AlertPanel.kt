package nl.boschtv.tv.ui

import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch
import nl.boschtv.tv.R
import nl.boschtv.tv.data.sport.AlertChoice
import nl.boschtv.tv.data.sport.AlertKind
import nl.boschtv.tv.data.sport.AlertLook
import nl.boschtv.tv.data.sport.Scores
import nl.boschtv.tv.data.sport.SportEvent
import nl.boschtv.tv.data.sport.SportKind
import nl.boschtv.tv.data.sport.SportTile

/**
 * Alerts for a match: on or off, what to be told of it, and how that shows. Switching them on opens it, so one OK and
 * Back is enough; it lies over whatever page that was done on.
 */
object AlertPanel {
    /** The alert ([key], [until], [event], [name] and [kind] as for [AlertBell]); [back] gets the remote when the panel closes. */
    class Shown(val key: String, val until: Long, val event: SportEvent?, val name: String?, kind: SportKind? = null, val back: FocusRequester? = null) {
        val kind = kind ?: event?.let(SportTile::kindOf)
    }
    val shown = MutableStateFlow<Shown?>(null)

    /** Switches the alerts on if they are off, and opens the panel. */
    suspend fun start(c: nl.boschtv.tv.AppContainer, s: Shown) {
        if (s.key !in c.alerts.on.value) c.alerts.toggle(s.key, s.until, s.event, s.name, s.kind)
        shown.value = s
    }
}

@Composable
fun AlertPanelHost() {
    val c = rememberContainer()
    // Outlives the panel: the remote goes back after it has closed.
    val scope = rememberCoroutineScope()
    // The live player closing with the panel open: it does not come up again on the page behind.
    DisposableEffect(Unit) { onDispose { AlertPanel.shown.value = null } }
    val s = AlertPanel.shown.collectAsState().value ?: return
    val on = s.key in c.alerts.on.collectAsState().value
    val choices by c.alerts.choices.collectAsState()
    val first = remember { FocusRequester() }
    fun close() {
        AlertPanel.shown.value = null
        s.back?.let { scope.launch { delay(60); runCatching { it.requestFocus() } } }
    }
    val name = s.event?.title ?: s.name?.substringBefore(" · ")
    // A race's own title has a " · " in it ("Abu Dhabi Grand Prix · Race").
    val rest = s.name.orEmpty().let { n -> if (name != null && n.startsWith("$name · ")) n.removePrefix("$name · ") else n.substringAfter(" · ", "") }
    SidePanel(name ?: Texts.get(R.string.alerts_for_match), { close() }, subtitle = rest.ifBlank { null } ?: s.event?.leagueName?.ifBlank { null }, first = first) {
        item(key = "on") {
            ChoiceRow(Texts.get(R.string.alerts_for_match), false, { scope.launch { c.alerts.toggle(s.key, s.until, s.event, s.name, s.kind) } },
                Modifier.focusRequester(first), icon = Sym.Notifications.vector(on), toggle = on)
        }
        if (on) alertChoiceLines(choices[s.key] ?: AlertChoice(), s.kind) { scope.launch { c.alerts.choose(s.key, it) } }
    }
}

/** What to be told and how, as lines of a panel: of a match, or of a club or driver you follow. */
fun LazyListScope.alertChoiceLines(choice: AlertChoice, sport: SportKind?, onChoose: (AlertChoice) -> Unit) {
    val race = sport == SportKind.MOTORSPORT
    panelHeading(Texts.get(R.string.alerts_tell))
    for (k in AlertChoice.offered(sport)) item(key = "kind/$k") {
        ChoiceRow(Texts.get(alertKindName(k, sport)), false, { onChoose(choice.with(k, k !in choice.kinds)) }, toggle = k in choice.kinds)
    }
    // A winner without who won is no news, so a race has no such line.
    if (!race) item(key = "score") {
        ChoiceRow(Texts.get(R.string.alerts_no_score), false, { onChoose(choice.copy(score = !choice.score)) }, toggle = !choice.score, detail = Texts.get(R.string.alerts_no_score_detail))
    }
    if (Scores.hide.value) panelNote(Texts.get(R.string.alerts_scores_hidden))
    panelHeading(Texts.get(R.string.alerts_how))
    for (l in AlertLook.entries) item(key = "look/$l") {
        val (label, detail) = when (l) {
            AlertLook.CARD -> R.string.alerts_card to R.string.alerts_card_detail
            AlertLook.LINE -> R.string.alerts_line to R.string.alerts_line_detail
            AlertLook.LIST -> R.string.alerts_list to R.string.alerts_list_detail
        }
        ChoiceRow(Texts.get(label), choice.look == l, { onChoose(choice.copy(look = l)) }, detail = Texts.get(detail))
    }
}

/** What an [AlertKind] is called in a sport: a race has a winner, darts no kick-off. */
internal fun alertKindName(k: AlertKind, sport: SportKind?): Int {
    val football = sport == null || sport == SportKind.FOOTBALL
    return when (k) {
        AlertKind.START -> if (football) R.string.alert_kickoff else R.string.alerts_start
        AlertKind.GOALS -> R.string.alerts_goals
        AlertKind.RED_CARDS -> R.string.alerts_red_cards
        AlertKind.HALF_TIME -> R.string.break_half_time
        AlertKind.END -> if (football) R.string.break_full_time else if (sport == SportKind.MOTORSPORT) R.string.alerts_winner else R.string.alerts_end
    }
}
