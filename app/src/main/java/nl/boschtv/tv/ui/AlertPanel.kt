package nl.boschtv.tv.ui

import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch
import nl.boschtv.tv.R
import nl.boschtv.tv.data.sport.AlertChoice
import nl.boschtv.tv.data.sport.AlertKind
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
    val sides = s.event?.let { e -> e.home?.let { h -> e.away?.let { a -> h to a } } }
    SidePanel(name ?: Texts.get(R.string.alerts_for_match), { close() }, subtitle = rest.ifBlank { null } ?: s.event?.leagueName?.ifBlank { null }, first = first,
        header = sides?.let { (one, two) -> { ClubsHeader(one, two, startOrScore(s.event!!), rest.substringBefore(" · ").ifBlank { null } ?: s.event.leagueName) } }
            ?: s.kind?.let { k -> { PictureHeader(name ?: Texts.get(R.string.alerts_for_match), rest.ifBlank { null } ?: s.event?.leagueName, height = 110.dp) { SportPicture(k) } } }) {
        item(key = "on") {
            ChoiceRow(Texts.get(R.string.alerts_for_match), false, { scope.launch { c.alerts.toggle(s.key, s.until, s.event, s.name, s.kind) } },
                Modifier.focusRequester(first), icon = Sym.Notifications.vector(on), toggle = on)
        }
        if (on) alertChoiceLines(choices[s.key] ?: AlertChoice(), s.kind, sides?.let { (one, two) -> clubColours(one, two, null) }) { scope.launch { c.alerts.choose(s.key, it) } }
    }
}

/** What to be told and how, as lines of a panel: of a match, or of a club or driver you follow. */
@OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
fun LazyListScope.alertChoiceLines(choice: AlertChoice, sport: SportKind?, /** The clubs' colours, for the little screens. */ colours: Pair<Color, Color>? = null, onChoose: (AlertChoice) -> Unit) {
    val race = sport == SportKind.MOTORSPORT
    panelHeading(Texts.get(R.string.alerts_tell))
    item(key = "kinds") {
        FlowRow(Modifier.padding(horizontal = 12.dp, vertical = 4.dp).focusGroup(), horizontalArrangement = Arrangement.spacedBy(7.dp), verticalArrangement = Arrangement.spacedBy(7.dp)) {
            for (k in AlertChoice.offered(sport)) key(k) { TickChip(Texts.get(alertKindName(k, sport)), k in choice.kinds, { onChoose(choice.with(k, k !in choice.kinds)) }) }
        }
    }
    panelHeading(Texts.get(R.string.alerts_how))
    item(key = "looks") { LookScreens(choice.look, colours?.first ?: Ink.Accent, colours?.second ?: Ink.Accent) { onChoose(choice.copy(look = it)) } }
    // A winner without who won is no news, so a race has no such line.
    if (!race) item(key = "score") {
        ChoiceRow(Texts.get(R.string.alerts_no_score), false, { onChoose(choice.copy(score = !choice.score)) }, Modifier.padding(top = 10.dp), toggle = !choice.score, detail = Texts.get(R.string.alerts_no_score_detail))
    }
    if (Scores.hide.value) panelNote(Texts.get(R.string.alerts_scores_hidden))
}

/** What an [AlertKind] is called in a sport: a race has a winner, darts no kick-off. */
internal fun alertKindName(k: AlertKind, sport: SportKind?): Int {
    val football = sport == null || sport == SportKind.FOOTBALL
    return when (k) {
        AlertKind.BEFORE -> R.string.alerts_before
        AlertKind.START -> if (football) R.string.alert_kickoff else R.string.alerts_start
        AlertKind.GOALS -> R.string.alerts_goals
        AlertKind.RED_CARDS -> R.string.alerts_red_cards
        AlertKind.HALF_TIME -> R.string.break_half_time
        AlertKind.END -> if (football) R.string.break_full_time else if (sport == SportKind.MOTORSPORT) R.string.alerts_winner else R.string.alerts_end
    }
}
