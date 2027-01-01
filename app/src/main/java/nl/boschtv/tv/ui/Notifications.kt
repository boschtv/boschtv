package nl.boschtv.tv.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.foundation.focusGroup
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import nl.boschtv.tv.R
import nl.boschtv.tv.data.LiveChannel
import nl.boschtv.tv.data.db.ReminderEntity
import nl.boschtv.tv.player.hm
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId

/**
 * A panel on the right, over a dimmed page, as the film player's: a title, then lines to choose from.
 * The first line takes the focus; Back closes it.
 */
@Composable
fun SidePanel(
    title: String, onDone: () -> Unit, subtitle: String? = null, first: FocusRequester = remember { FocusRequester() }, ready: Boolean = true,
    /** Shown in a blue tile next to the title. */
    icon: Sym? = null,
    /** The line [first] is on, to scroll to before it takes the focus (a list longer than the screen). */
    startAt: Int = 0,
    /** The first and last lines: with both, Up on the first goes to the last and Down on the last to the first. */
    top: FocusRequester? = null, last: FocusRequester? = null,
    /** In place of the title and subtitle: a picture with the title over it ([PictureHeader], [ClubsHeader]), up to the edges of the panel. */
    header: (@Composable () -> Unit)? = null,
    content: LazyListScope.() -> Unit,
) {
    val frame = remember { FocusRequester() }
    val state = androidx.compose.foundation.lazy.rememberLazyListState()
    val focusManager = androidx.compose.ui.platform.LocalFocusManager.current
    val scope = androidx.compose.runtime.rememberCoroutineScope()
    val above = 1
    LaunchedEffect(ready) {
        // Until its lines are there the panel itself holds the focus, so nothing underneath moves.
        runCatching { frame.requestFocus() }
        if (!ready) return@LaunchedEffect
        if (startAt > 0) state.scrollToItem((startAt + above - 2).coerceAtLeast(0))
        delay(80)
        runCatching { first.requestFocus() }.onFailure { runCatching { frame.requestFocus() } }
    }
    fun around(down: Boolean) = scope.launch {
        state.scrollToItem(if (down) 0 else (state.layoutInfo.totalItemsCount - 1).coerceAtLeast(0)); delay(60)
        runCatching { (if (down) top else last)?.requestFocus() }
    }
    PanelOver(onDone, keys = { k ->
        val up = k.keyCode == android.view.KeyEvent.KEYCODE_DPAD_UP
        if (top == null || last == null || k.action != android.view.KeyEvent.ACTION_DOWN || (!up && k.keyCode != android.view.KeyEvent.KEYCODE_DPAD_DOWN)) return@PanelOver false
        if (focusManager.moveFocus(if (up) androidx.compose.ui.focus.FocusDirection.Up else androidx.compose.ui.focus.FocusDirection.Down)) return@PanelOver true
        around(down = !up)
        true
    }) {
        LazyColumn(
            Modifier.floatingPanel(360.dp, solid = true).focusRequester(frame).focusable(),
            state = state,
            contentPadding = PaddingValues(start = 18.dp, end = 18.dp, top = if (header != null) 0.dp else 22.dp, bottom = 22.dp),
            verticalArrangement = Arrangement.spacedBy(3.dp),
        ) {
            item { if (header != null) header() else PanelHeader(title, subtitle) }
            content()
        }
    }
}

/** The page dimmed (so far that its words do not read through the glass), with a panel at its right that keeps the remote until Back. [keys]: what the panel does with a key itself. */
@Composable
fun PanelOver(onDone: () -> Unit, keys: (android.view.KeyEvent) -> Boolean = { false }, content: @Composable () -> Unit) {
    // Back closes it at once: left to the focus system, the first Back would only step out of the line
    // to the panel around it.
    // The remote stays in the panel: the page underneath is not reached from it.
    // Opened by holding OK: until OK is pressed anew, its repeats and its release do not press the first line.
    var armed by remember { mutableStateOf(false) }
    Box(Modifier.fillMaxSize().background(Ink.Bg.copy(alpha = 0.7f)).focusProperties { exit = { FocusRequester.Cancel } }.focusGroup().onPreviewKeyEvent { e ->
        val k = e.nativeKeyEvent
        if (!armed && k.keyCode in OK_KEYS) {
            if (k.action == android.view.KeyEvent.ACTION_DOWN && k.repeatCount == 0) armed = true else return@onPreviewKeyEvent true
        }
        if (k.keyCode == android.view.KeyEvent.KEYCODE_BACK) {
            if (k.action == android.view.KeyEvent.ACTION_UP) onDone()
            return@onPreviewKeyEvent true
        }
        keys(k)
    }, contentAlignment = Alignment.CenterEnd) { content() }
    androidx.activity.compose.BackHandler { onDone() }
}

private val OK_KEYS = setOf(android.view.KeyEvent.KEYCODE_DPAD_CENTER, android.view.KeyEvent.KEYCODE_ENTER, android.view.KeyEvent.KEYCODE_NUMPAD_ENTER)

/** A small heading between the groups of a [SidePanel]. */
fun LazyListScope.panelHeading(text: String) = item { PanelSection(text) }

/** A line of explanation in a [SidePanel]. */
fun LazyListScope.panelNote(text: String) = item {
    Text(text, style = NoteStyle, color = Ink.Muted, modifier = Modifier.padding(horizontal = 12.dp, vertical = 4.dp))
}

/** When a notification came: "20:15", "Yesterday 20:15", "Tue 20:15". */
internal fun noticeTime(at: Long, now: Long = System.currentTimeMillis()): String {
    val zone = ZoneId.systemDefault()
    val day = Instant.ofEpochMilli(at).atZone(zone).toLocalDate()
    val today = LocalDate.now(zone)
    return when (day) {
        today -> hm(at)
        today.minusDays(1) -> Texts.get(R.string.yesterday_at, hm(at))
        else -> day.dayOfWeek.getDisplayName(java.time.format.TextStyle.SHORT, AppLanguage.locale).replaceFirstChar { it.uppercase() } + " " + hm(at)
    }
}

/**
 * Every notification in one place: what is switched on (match alerts and reminders, each switched off
 * with OK, and on again), and what came in over the last days (OK plays a goal again, or goes to the channel).
 */
@Composable
fun NotificationsPanel(onDone: () -> Unit, onOpen: (nl.boschtv.tv.data.Notices.Notice, LiveChannel) -> Unit) {
    val c = rememberContainer()
    val scope = rememberCoroutineScope()
    LaunchedEffect(Unit) { c.notices.markSeen() }
    val alertsOn by c.alerts.on.collectAsState()
    val names by c.alerts.names.collectAsState()
    val notices by c.notices.list.collectAsState()
    val version by c.liveLibrary.version.collectAsState()
    // What was on when the panel opened stays in the list, ticked or not, so a line switched off by mistake
    // is switched on again with the same OK.
    val alertsAtOpen = remember { alertsOn }
    // Names stay once seen: a line switched off keeps its name.
    val shownNames = remember { androidx.compose.runtime.mutableStateMapOf<String, String>() }
    LaunchedEffect(names) { shownNames.putAll(names) }
    LaunchedEffect(Unit) { runCatching { c.alerts.fillNames() } }
    val matchOf by c.alerts.matchOf.collectAsState()
    val remindersAtOpen by produceState<List<ReminderEntity>?>(null) { value = c.liveLibrary.reminded().sortedBy { it.start } }
    val reminders by produceState<List<ReminderEntity>>(emptyList(), version) { value = c.liveLibrary.reminded() }
    val snap by produceState<nl.boschtv.tv.data.LiveChannels.Snapshot?>(null) { value = c.live.snapshot() }
    val first = remember { FocusRequester() }

    SidePanel(stringResource(R.string.notifications), onDone, first = first, ready = remindersAtOpen != null, icon = Sym.Notifications) {
        panelHeading(Texts.get(R.string.notifications_on))
        // One line per match: a match switched on from its tile and from its airing has two keys.
        val alertLines = alertsAtOpen.entries.sortedBy { nl.boschtv.tv.data.sport.MatchAlerts.soonest(mapOf(it.key to it.value)) }
            .groupBy { matchOf[it.key] ?: it.key }.values.toList()
        val reminderLines = remindersAtOpen.orEmpty()
        if (alertLines.isEmpty() && reminderLines.isEmpty()) panelNote(Texts.get(R.string.notifications_none_on))
        if (alertLines.isNotEmpty()) panelNote(Texts.get(R.string.alerts_what))
        var firstDone = false
        alertLines.forEach { group ->
            val isFirst = !firstDone.also { firstDone = true }
            val keys = group.map { it.key }
            item(key = "a/${keys.first()}") {
                val on = keys.any { it in alertsOn }
                // "Elche - Sevilla" with "Ziggo Sport 2 · 21:00" below it.
                val name = keys.firstNotNullOfOrNull { shownNames[it]?.takeIf(String::isNotBlank) }
                ChoiceRow(name?.substringBefore(" · ") ?: stringResource(R.string.alerts_for_match), on,
                    { scope.launch { group.forEach { (k, until) -> if ((k in c.alerts.on.value) == on) c.alerts.toggle(k, until, name = shownNames[k]) } } },
                    if (isFirst) Modifier.focusRequester(first) else Modifier, icon = Sym.Notifications.vector(on), toggle = on,
                    detail = name?.substringAfter(" · ", "")?.ifBlank { null })
            }
        }
        reminderLines.forEach { r ->
            val isFirst = !firstDone.also { firstDone = true }
            val on = reminders.any { it.family == r.family && it.start == r.start }
            item(key = "r/${r.family}/${r.start}") {
                ChoiceRow(r.title, on, { scope.launch { if (on) c.liveLibrary.dismissReminder(r) else c.liveLibrary.restoreReminder(r) } },
                    if (isFirst) Modifier.focusRequester(first) else Modifier, icon = Sym.Bedtime.vector(on), toggle = on,
                    detail = listOf(stringResource(R.string.reminder), r.channelName, noticeTime(r.start)).joinToString(" · "))
            }
        }

        panelHeading(Texts.get(R.string.notifications_recent))
        if (notices.isEmpty()) panelNote(Texts.get(R.string.notifications_none))
        notices.forEachIndexed { i, n ->
            val isFirst = !firstDone.also { firstDone = true }
            val ch = n.family?.let { snap?.byFamily?.get(it) }
            item(key = "n/${n.at}/$i") {
                // A goal or card: OK plays it again; anything else: its channel.
                ChoiceRow(n.title, false, { if (ch != null) { onDone(); onOpen(n, ch) } },
                    if (isFirst) Modifier.focusRequester(first) else Modifier,
                    icon = (if (n.moment != null) Sym.Replay else Sym.LiveTv).vector(),
                    detail = listOf(n.line, noticeTime(n.at)).filter { it.isNotBlank() }.joinToString(" · "), opens = ch != null)
            }
        }
        if (notices.isNotEmpty()) item {
            ChoiceRow(stringResource(R.string.notifications_clear), false, { c.notices.clear() }, Modifier.padding(top = 10.dp), icon = Sym.Delete.vector())
        }
    }
}
