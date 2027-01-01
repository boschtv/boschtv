package nl.boschtv.tv.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import coil.compose.AsyncImage
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import nl.boschtv.tv.R
import nl.boschtv.tv.data.sport.AlertLook
import nl.boschtv.tv.data.sport.MatchAlerts
import nl.boschtv.tv.data.sport.MatchAlerts.Change
import nl.boschtv.tv.data.sport.Scores
import nl.boschtv.tv.data.sport.SportEvent
import nl.boschtv.tv.data.sport.SportKind
import nl.boschtv.tv.data.sport.Goal
import androidx.compose.animation.core.animateFloat
import androidx.compose.ui.graphics.graphicsLayer

/** "AZ 1 – 0 STU": the score of a match as an alert writes it; the session's name for F1. */
fun scoreLine(e: SportEvent): String {
    val h = e.home; val a = e.away
    if (h == null || a == null || !Scores.visible(e)) return e.title
    return "${h.shortName.ifBlank { h.name }} ${h.score ?: 0} – ${a.score ?: 0} ${a.shortName.ifBlank { a.name }}"
}

/** An alert in two lines: what happened, and the score (or the match, asked for without the score) with its channel. */
fun alertText(a: MatchAlerts.Alert): Pair<String, String> {
    val e = a.event
    fun scoreLine(e: SportEvent) = if (a.score) nl.boschtv.tv.ui.scoreLine(e) else e.title
    val where = a.channel?.name?.takeIf { a.sure }
    return when (val c = a.change) {
        Change.KickOff -> Texts.get(if (e.f1 != null) R.string.alert_started else R.string.alert_kickoff) + " · " + e.title to listOfNotNull(e.leagueName.ifBlank { null }, where).joinToString(" · ")
        // "⚽ Goal Heracles · 23' Bakker": which side always (from the score), who when ESPN has said.
        is Change.Scored -> {
            val team = (if (c.moment.home) e.home else e.away)?.let { it.shortName.ifBlank { it.name } }
            val who = goalText(Goal(c.moment.minute, c.moment.player, c.moment.home, c.moment.penalty, c.moment.ownGoal)).takeIf { c.moment.player.isNotBlank() }
            listOfNotNull("⚽ " + listOfNotNull(Texts.get(R.string.alert_goal), team).joinToString(" "), who).joinToString(" · ") to listOfNotNull(scoreLine(e), where).joinToString(" · ")
        }
        is Change.SentOff -> momentText(c.moment) to listOfNotNull(scoreLine(e), where).joinToString(" · ")
        Change.HalfTime -> Texts.get(R.string.break_half_time) to scoreLine(e)
        Change.Resumed -> Texts.get(R.string.alert_second_half) to listOfNotNull(scoreLine(e), where).joinToString(" · ")
        Change.FullTime -> Texts.get(R.string.break_full_time) to scoreLine(e)
        is Change.Finished -> (c.winner?.let { Texts.get(R.string.alert_won, it.name) } ?: Texts.get(R.string.break_full_time)) to e.title
    }
}

/**
 * The bell beside a match: OK switches its alerts on and opens what you want to be told and how ([AlertPanel]), where
 * they go off again too. [key] and [until] from [MatchAlerts]; [event] when it is known already, else its sport ([kind]).
 */
@Composable
fun AlertBell(key: String, until: Long, event: SportEvent? = null, modifier: Modifier = Modifier, plain: Boolean = false, labelled: Boolean = false, name: String? = null, kind: SportKind? = null) {
    val c = rememberContainer()
    val scope = rememberCoroutineScope()
    val on = key in c.alerts.on.collectAsState().value
    val bell = remember { FocusRequester() }
    val open: () -> Unit = { scope.launch { AlertPanel.start(c, AlertPanel.Shown(key, until, event, name, kind, bell)) } }
    // On a match's own page: a button with its name on it, next to Remind me, so it is found before kick-off.
    if (labelled) {
        MainButton(stringResource(if (on) R.string.clubs_alerts_on else R.string.alerts_for_match), open, modifier.focusRequester(bell), icon = Sym.Notifications, primary = false)
        return
    }
    IconAction(Sym.Notifications, stringResource(if (on) R.string.clubs_alerts_on else R.string.alerts_for_match), open, modifier.focusRequester(bell), active = on, plain = plain)
}

/** The alert on screen outside the live player, for the screen's keys (see [alertKey]). */
object AlertOnScreen { val shown = kotlinx.coroutines.flow.MutableStateFlow<MatchAlerts.Alert?>(null) }

/**
 * Alerts as they come in, on a page that is not the live player (that shows them as its own notes):
 * a card in the corner for 20 seconds. It takes no focus, so whatever you were doing goes on; OK on it
 * plays a goal or card again (or goes to the match), Back puts it away. [top]: over a film or series,
 * at the top, where it covers no subtitles. Asked for as a small line, it is one at the top for a few seconds.
 */
@Composable
fun AlertToast(top: Boolean = false) {
    val c = rememberContainer()
    LaunchedEffect(Unit) { c.alerts.alerts.collect { if (it.look == AlertLook.LIST) return@collect; AlertOnScreen.shown.value = it; launch { delay(if (it.look == AlertLook.LINE) ALERT_LINE_MS else 20_000); if (AlertOnScreen.shown.value === it) AlertOnScreen.shown.value = null } } }
    val a = AlertOnScreen.shown.collectAsState().value ?: return
    val (title, line) = alertText(a)
    if (a.look == AlertLook.LINE) { Box(Modifier.fillMaxSize(), contentAlignment = Alignment.TopEnd) { AlertLine(title, line) }; return }
    val goal = MatchAlerts.momentOf(a.change) != null && a.channel?.archive == true && a.sure
    Box(Modifier.fillMaxSize(), contentAlignment = if (top) Alignment.TopEnd else Alignment.BottomEnd) {
        Row(Modifier.padding(28.dp).widthIn(max = 440.dp).clip(RoundedCornerShape(10.dp)).background(Ink.Bg.copy(alpha = 0.92f))
            .padding(horizontal = 14.dp, vertical = 9.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            a.channel?.logo?.takeIf { it.isNotBlank() }?.let { AsyncImage(it, null, contentScale = ContentScale.Fit, modifier = Modifier.size(36.dp, 22.dp)) }
            Column(Modifier.weight(1f, fill = false), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(title, style = MaterialTheme.typography.titleSmall, color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(line, style = MaterialTheme.typography.bodySmall, color = Ink.Soft, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            if (a.channel != null && a.sure && a.change !is Change.FullTime) OkHint(stringResource(if (goal) R.string.match_moments else R.string.watch_now))
        }
    }
}

/** How long an alert asked for as a small line stays. */
const val ALERT_LINE_MS = 8_000L

/** An alert as one small line: what happened and the score, nothing to press. */
@Composable
fun AlertLine(title: String, line: String, modifier: Modifier = Modifier) {
    Row(modifier.padding(16.dp).widthIn(max = 560.dp).clip(RoundedCornerShape(8.dp)).background(Ink.Bg.copy(alpha = 0.88f)).padding(horizontal = 12.dp, vertical = 5.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(title, style = MaterialTheme.typography.labelLarge, color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
        Text(line, style = MaterialTheme.typography.labelMedium, color = Ink.Soft, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
    }
}

@Composable
private fun OkHint(label: String) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        Text("OK", style = MaterialTheme.typography.labelSmall, color = Ink.Bg,
            modifier = Modifier.clip(RoundedCornerShape(4.dp)).background(Ink.Text).padding(horizontal = 7.dp, vertical = 2.dp))
        Text(label, style = MaterialTheme.typography.labelMedium, color = Ink.Text, maxLines = 1)
    }
}

/**
 * Opens what a notification is about: a goal or card again (the live player fetches it from catch-up), or
 * else its channel. From any screen; a film or series keeps its place.
 */
fun openNotice(ctx: android.content.Context, event: String?, moment: String?, channel: nl.boschtv.tv.data.LiveChannel) {
    // A goal or card: fetched while you stay where you are, then played full screen (Back: back here).
    if (event != null && moment != null && channel.archive) nl.boschtv.tv.player.Replays.start(ctx, event, moment, channel)
    else nl.boschtv.tv.player.Playback.live(ctx, channel.main.id)
}

/**
 * A replay being fetched ([nl.boschtv.tv.player.Replays]): a small card in the corner, as the alerts; Back
 * cancels it. Or that it could not be fetched, for a few seconds.
 */
@Composable
fun ReplayCard(top: Boolean = false) {
    val f = nl.boschtv.tv.player.Replays.state.collectAsState().value ?: return
    Box(Modifier.fillMaxSize(), contentAlignment = if (top) Alignment.TopEnd else Alignment.BottomEnd) {
        Row(Modifier.padding(28.dp).widthIn(max = 440.dp).clip(RoundedCornerShape(10.dp)).background(Ink.Bg.copy(alpha = 0.92f))
            .padding(horizontal = 14.dp, vertical = 9.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            if (!f.failed) {
                val pulse by androidx.compose.animation.core.rememberInfiniteTransition(label = "fetch").animateFloat(0.3f, 1f,
                    androidx.compose.animation.core.infiniteRepeatable(androidx.compose.animation.core.tween(600), androidx.compose.animation.core.RepeatMode.Reverse), label = "fetch")
                Box(Modifier.size(10.dp).graphicsLayer { alpha = pulse }.clip(androidx.compose.foundation.shape.CircleShape).background(Ink.Accent))
            }
            Column(Modifier.weight(1f, fill = false), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(if (f.failed) f.label else stringResource(R.string.replay_fetching), style = MaterialTheme.typography.titleSmall, color = Ink.Text, maxLines = 2, overflow = TextOverflow.Ellipsis)
                if (!f.failed && f.label.isNotBlank()) Text(f.label, style = MaterialTheme.typography.bodySmall, color = Ink.Soft, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            if (!f.failed) Text(stringResource(R.string.back_cancel), style = MaterialTheme.typography.labelMedium, color = Ink.Muted, maxLines = 1)
        }
    }
}

/** The keys of an alert card on screen: OK opens it, Back puts it away. True when the key was the card's. */
fun alertKey(ctx: android.content.Context, e: android.view.KeyEvent): Boolean {
    // A replay being fetched: Back cancels it.
    if (e.keyCode == android.view.KeyEvent.KEYCODE_BACK && nl.boschtv.tv.player.Replays.state.value?.failed == false) {
        if (e.action == android.view.KeyEvent.ACTION_DOWN) nl.boschtv.tv.player.Replays.cancel()
        return true
    }
    val a = AlertOnScreen.shown.value?.takeIf { it.look == AlertLook.CARD } ?: return false
    val ok = e.keyCode == android.view.KeyEvent.KEYCODE_DPAD_CENTER || e.keyCode == android.view.KeyEvent.KEYCODE_ENTER || e.keyCode == android.view.KeyEvent.KEYCODE_NUMPAD_ENTER
    val ch = a.channel?.takeIf { a.change !is Change.FullTime && a.sure }
    return when {
        ok && ch != null -> {
            if (e.action == android.view.KeyEvent.ACTION_UP) {
                AlertOnScreen.shown.value = null
                val mo = MatchAlerts.momentOf(a.change)
                openNotice(ctx, a.event.id.takeIf { mo != null }, mo?.let(MatchAlerts::momentKey), ch)
            }
            true
        }
        e.keyCode == android.view.KeyEvent.KEYCODE_BACK -> { if (e.action == android.view.KeyEvent.ACTION_DOWN) AlertOnScreen.shown.value = null; true }
        else -> false
    }
}


/**
 * A reminder that is due ("Remind me"): a small card bottom right, as the alerts, on every screen. It takes no
 * focus; the screen sends OK (watch now) and Back (put away) to [nl.boschtv.tv.data.Reminders] while it shows.
 */
@Composable
fun ReminderCard(modifier: Modifier = Modifier, top: Boolean = false) {
    val c = rememberContainer()
    val d = c.reminders.due.collectAsState().value ?: return
    Box(modifier.fillMaxSize(), contentAlignment = if (top) Alignment.TopEnd else Alignment.BottomEnd) {
        Row(Modifier.padding(28.dp).widthIn(max = 440.dp).clip(RoundedCornerShape(10.dp)).background(Ink.Bg.copy(alpha = 0.92f))
            .padding(horizontal = 14.dp, vertical = 9.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            d.channel.logo?.takeIf { it.isNotBlank() }?.let { AsyncImage(it, null, contentScale = ContentScale.Fit, modifier = Modifier.size(36.dp, 22.dp)) }
            Column(Modifier.weight(1f, fill = false), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(stringResource(R.string.reminder_now, nl.boschtv.tv.player.hm(d.reminder.start)).uppercase(), style = MaterialTheme.typography.labelSmall, color = Ink.AccentSoft, maxLines = 1)
                Text(d.reminder.title, style = MaterialTheme.typography.titleSmall, color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(d.channel.name, style = MaterialTheme.typography.bodySmall, color = Ink.Soft, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("OK", style = MaterialTheme.typography.labelSmall, color = Ink.Bg,
                    modifier = Modifier.clip(RoundedCornerShape(4.dp)).background(Ink.Text).padding(horizontal = 7.dp, vertical = 2.dp))
                Text(stringResource(R.string.watch_now), style = MaterialTheme.typography.labelMedium, color = Ink.Text, maxLines = 1)
            }
        }
    }
}

/**
 * The keys of a due reminder, for a screen's own key handling: OK watches it ([watch]), Back puts it away.
 * True when the key was the reminder's.
 */
fun reminderKey(c: nl.boschtv.tv.AppContainer, e: android.view.KeyEvent, watch: (nl.boschtv.tv.data.LiveChannel) -> Unit): Boolean {
    val d = c.reminders.due.value ?: return false
    val ok = e.keyCode == android.view.KeyEvent.KEYCODE_DPAD_CENTER || e.keyCode == android.view.KeyEvent.KEYCODE_ENTER || e.keyCode == android.view.KeyEvent.KEYCODE_NUMPAD_ENTER
    return when {
        ok -> { if (e.action == android.view.KeyEvent.ACTION_UP) { c.reminders.done(); watch(d.channel) }; true }
        e.keyCode == android.view.KeyEvent.KEYCODE_BACK -> { if (e.action == android.view.KeyEvent.ACTION_DOWN) c.reminders.done(); true }
        else -> false
    }
}
