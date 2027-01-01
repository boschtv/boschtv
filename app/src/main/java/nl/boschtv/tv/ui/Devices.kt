package nl.boschtv.tv.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import nl.boschtv.tv.R
import nl.boschtv.tv.data.household.Details
import nl.boschtv.tv.data.household.DevicesWindow
import nl.boschtv.tv.data.household.HouseholdSetup
import nl.boschtv.tv.data.household.HouseholdState
import nl.boschtv.tv.data.household.Joined
import nl.boschtv.tv.data.household.Problem
import nl.boschtv.tv.data.household.Recovering
import nl.boschtv.tv.data.household.SetupView
import nl.boschtv.tv.data.xtream.Source
import java.text.SimpleDateFormat
import java.util.Date

private val TEXT_WIDTH = 640.dp

/**
 * Holds the remote's focus while the buttons around it change. A button that disappears with the focus on it
 * would hand it to the menu, or to another subject of the settings.
 */
private class FocusKeeper {
    private val spot = FocusRequester()
    /** Where the focus goes once the new buttons are there. */
    val next = FocusRequester()
    private var held by mutableStateOf(false)
    private var onSpot = false

    /** Whether the focus is somewhere in this part of the screen: it is never taken from elsewhere. */
    var inside = false

    val modifier: Modifier = Modifier.focusRequester(spot).onFocusChanged { onSpot = it.isFocused }.focusProperties { canFocus = held }.focusable()

    /** Does [change] to the buttons, and puts the focus on [next]; it stays here when there is no such button. */
    suspend fun during(change: () -> Unit) {
        if (inside) { held = true; runCatching { spot.requestFocus() } }
        change()
        settle()
    }

    suspend fun settle() {
        delay(100)
        if (inside) runCatching { next.requestFocus() }
        held = onSpot
    }
}

/** While logging in, after the language: use the profiles and history of the other devices? [onDone] in every case. */
@Composable
internal fun DevicesStep(setup: HouseholdSetup, onDone: () -> Unit) {
    val view by setup.view.collectAsState()
    LaunchedEffect(view == SetupView.Done) { if (view == SetupView.Done) onDone() }
    Column(Modifier.fillMaxSize().background(Ink.Bg).padding(horizontal = 72.dp, vertical = 48.dp), verticalArrangement = Arrangement.spacedBy(12.dp, Alignment.CenterVertically)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Image(painterResource(R.drawable.ic_logo), "BoschTV", Modifier.size(52.dp))
            Text("  boschtv", style = MaterialTheme.typography.displayMedium, color = Ink.Text)
        }
        SetupSteps(setup, large = true)
    }
}

/** One step of [HouseholdSetup]: what it asks or waits for, and the answers. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun SetupSteps(setup: HouseholdSetup, large: Boolean, window: Boolean = false) {
    val keeper = remember { FocusKeeper().apply { inside = true } }
    val scope = rememberCoroutineScope()
    // Back from another app: nothing else on screen can take the remote.
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { if (window) scope.launch { keeper.settle() } }
    var view by remember { mutableStateOf(setup.view.value) }
    LaunchedEffect(setup) { setup.view.collectLatest { keeper.during { view = it } } }
    BackHandler(view is SetupView.Recovery) { setup.again() }

    class Choice(val text: String, val run: () -> Unit) {
        constructor(text: Int, run: () -> Unit) : this(Texts.get(text), run)
    }
    val notNow = Choice(R.string.devices_not_now, setup::skip)
    val separate = Choice(R.string.devices_separate, setup::skip)
    val useCode = Choice(R.string.devices_use_code, setup::useCode)
    var typed by remember { mutableStateOf("") }
    val enter = { if (typed.isNotBlank()) setup.enter(typed) }

    var text: String? = null
    var note: Int? = null
    var problem: String? = null
    var choices = emptyList<Choice>()
    val title = when (val v = view) {
        SetupView.Checking -> { choices = listOf(notNow); R.string.devices_checking }
        SetupView.First -> {
            text = stringResource(R.string.devices_about); note = R.string.devices_later
            choices = listOf(Choice(R.string.devices_yes, setup::yes), notNow); R.string.devices_first
        }
        SetupView.Used -> {
            text = stringResource(R.string.devices_about); note = R.string.devices_later
            choices = listOf(Choice(R.string.devices_yes, setup::yes), separate); R.string.devices_used
        }
        SetupView.Busy -> R.string.busy
        is SetupView.Recovery -> {
            problem = v.problem?.let { stringResource(when (it) { Recovering.OFFLINE -> R.string.devices_offline; Recovering.MANY -> R.string.devices_many; else -> R.string.devices_code_wrong }) }
            choices = listOf(Choice(R.string.language_continue, enter), Choice(R.string.back, setup::again)); R.string.devices_code
        }
        SetupView.Loading -> R.string.devices_loading
        is SetupView.Who -> {
            text = stringResource(R.string.devices_who_text); note = R.string.devices_who_later
            choices = v.who.others.map { Choice(Texts.get(R.string.devices_same, it.name)) { setup.answer(it.profile) } } +
                Choice(R.string.devices_someone_else) { setup.answer(null) } + notNow
            R.string.devices_who
        }
        is SetupView.Failed -> {
            choices = listOfNotNull(Choice(R.string.devices_try_again, setup::again), useCode.takeIf { v.why == Joined.OLD }, notNow)
            when (v.why) { Joined.OLD -> R.string.devices_old_app; Joined.MANY -> R.string.devices_many; else -> R.string.devices_offline }
        }
        SetupView.Done -> null
    }
    Column(Modifier.widthIn(max = TEXT_WIDTH), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Box(keeper.modifier) {
            if (title != null) Text(stringResource(title, (view as? SetupView.Who)?.who?.name.orEmpty()), style = if (large) MaterialTheme.typography.headlineMedium else MaterialTheme.typography.titleLarge, color = Ink.Text)
        }
        text?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = Ink.Soft) }
        val field = view is SetupView.Recovery
        if (field) Field(typed, { typed = it }, stringResource(R.string.devices_code), Modifier.widthIn(max = 480.dp).focusRequester(keeper.next), last = true, onDone = enter)
        problem?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = Ink.AccentSoft) }
        val pills = @Composable {
            choices.forEachIndexed { i, it ->
                Pill(it.text, it.run, if (i == 0 && !field) Modifier.focusRequester(keeper.next) else Modifier, selected = true, primary = i == 0, height = 40.dp)
            }
        }
        // Answers with names in them go under each other, unless there are so many that they would not fit.
        if ((view as? SetupView.Who)?.let { it.who.others.size < 3 } == true) Column(Modifier.padding(top = 4.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) { pills() }
        else if (choices.isNotEmpty()) FlowRow(Modifier.padding(top = 4.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) { pills() }
        note?.let { Text(stringResource(it), style = MaterialTheme.typography.bodyMedium, color = Ink.Muted) }
    }
}

/** Settings > Your devices: the same profiles and history on every device, and who has them. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun DevicesSection(panels: Panels) {
    val c = rememberContainer()
    val household = c.household
    val scope = rememberCoroutineScope()
    val keeper = remember { FocusKeeper() }
    val state by household.state.collectAsState()
    // What is on screen: it changes a moment after the household does, once the focus is safe.
    var on by remember { mutableStateOf(household.on) }
    var setup by remember { mutableStateOf<HouseholdSetup?>(null) }
    LaunchedEffect(Unit) {
        household.state.map { it is HouseholdState.On }.distinctUntilChanged().collectLatest { new -> if (new != on) keeper.during { on = new } }
    }
    // Who is who was not answered yet: that comes before anything else here.
    val unsure by household.unsure.collectAsState()
    LaunchedEffect(on, unsure != null) { if (on && unsure != null && setup == null) keeper.during { setup = HouseholdSetup(household, Source("", "", ""), scope, asked = true).also { it.begin() } } }
    val turning = setup
    DisposableEffect(turning) { onDispose { turning?.close() } }

    Column(Modifier.onFocusChanged { keeper.inside = it.hasFocus }, verticalArrangement = Arrangement.spacedBy(2.dp)) {
        val s = state
        val synced = (s as? HouseholdState.On)?.takeIf { it.problem == null && it.syncedAt > 0 }
        if (turning == null) Group(stringResource(R.string.share_same), first = true, end = synced?.let { stringResource(R.string.devices_synced, moment(it.syncedAt)) })
        Box(keeper.modifier.padding(horizontal = 12.dp)) {
            val line = when {
                turning != null -> null
                s is HouseholdState.Off -> if (s.removed) stringResource(R.string.devices_removed) else null
                s !is HouseholdState.On -> null
                s.problem == Problem.FULL -> stringResource(R.string.devices_full)
                s.problem == Problem.OFFLINE -> stringResource(R.string.devices_waiting)
                synced != null -> null
                else -> stringResource(R.string.devices_loading)
            }
            val calm = s is HouseholdState.On && s.problem == null
            if (line != null) Text(line, style = MaterialTheme.typography.bodyMedium, color = if (calm) Ink.Muted else Ink.AccentSoft, modifier = Modifier.widthIn(max = TEXT_WIDTH))
        }
        when {
            turning != null -> {
                val view by turning.view.collectAsState()
                LaunchedEffect(view == SetupView.Done) { if (view == SetupView.Done) scope.launch { keeper.during { on = household.on; setup = null } } }
                Box(Modifier.padding(horizontal = 12.dp)) { SetupSteps(turning, large = false) }
            }
            on -> Sharing(keeper, panels)
            else -> Column(Modifier.padding(horizontal = 12.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(stringResource(R.string.devices_about), style = MaterialTheme.typography.bodyMedium, color = Ink.Soft, modifier = Modifier.widthIn(max = TEXT_WIDTH))
                Pill(stringResource(R.string.devices_turn_on), {
                    scope.launch {
                        val source = c.prefs.source()
                        if (setup == null) setup = HouseholdSetup(household, source, scope, asked = true).also { it.begin() }
                    }
                }, Modifier.focusRequester(keeper.next), selected = true)
            }
        }
    }
}

/**
 * The window the app opens by itself about other devices; null when there is none, or it has to wait. [quiet]: nothing
 * else is going on. [fresh]: the app was only just opened; later the question whether to share would interrupt.
 */
@Composable
internal fun rememberDevicesWindow(quiet: Boolean, fresh: Boolean): DevicesWindow? {
    val c = rememberContainer()
    val window by c.devicesWindows.window.collectAsState()
    var open by remember { mutableStateOf<DevicesWindow?>(null) }
    LaunchedEffect(Unit) { c.devicesWindows.start() }
    // Once it is open it stays, whatever step it is at.
    val same = open != null && window != null
    val view = window?.setup?.let { key(it) { it.view.collectAsState().value } }
    val may = quiet && (fresh || (view != SetupView.First && view != SetupView.Used))
    LaunchedEffect(window, may) { open = if (same || may) window else null }
    return open.takeIf { window != null }
}

/** [DevicesWindow] over the home screen, as the one about a new version. */
@Composable
internal fun DevicesPrompt(window: DevicesWindow) {
    val windows = rememberContainer().devicesWindows
    Box(Modifier.fillMaxSize().background(Ink.Bg.copy(alpha = 0.8f)), contentAlignment = Alignment.Center) {
        Column(Modifier.width(620.dp).background(Ink.Surface, RoundedCornerShape(24.dp)).padding(32.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Image(painterResource(R.drawable.ic_logo), null, Modifier.size(48.dp))
            key(window.setup) { SetupSteps(window.setup, large = false, window = true) }
        }
    }
}

private const val LOOK_EVERY = 15_000L
private const val LOOKS = 20

/** Your devices while it is on: who has the profiles, and how to stop. */
@Composable
private fun Sharing(keeper: FocusKeeper, panels: Panels) {
    val household = rememberContainer().household
    val scope = rememberCoroutineScope()
    var details by remember { mutableStateOf<Details?>(null) }
    var note by remember { mutableStateOf<String?>(null) }

    suspend fun attempt(what: suspend () -> Unit) {
        try { what(); note = null }
        catch (e: CancellationException) { throw e }
        // Removed on another device meanwhile: the page says so itself.
        catch (e: Exception) { if (household.on) note = Texts.get(R.string.devices_offline) }
    }
    suspend fun read() = attempt { details = household.details() }
    // A device that logs in meanwhile shows up by itself; not looked for all day.
    LaunchedEffect(Unit) {
        read()
        repeat(LOOKS) { delay(LOOK_EVERY); runCatching { details = household.details() } }
    }
    /** The panel goes first and the remote is back on this page, before lines here disappear. */
    fun after(to: FocusRequester? = null, what: suspend () -> Unit) { if (to != null) panels.close(to) else panels.close(); scope.launch { delay(250); attempt(what) } }

    val day = remember { SimpleDateFormat("d MMMM yyyy", AppLanguage.locale) }
    val devices = details?.devices.orEmpty().sortedByDescending { it.me }
    for (d in devices) key(d.id) {
        val name = d.name ?: "BoschTV"
        if (d.me) ChoiceRow(name, true, {}, Modifier.focusRequester(keeper.next), detail = stringResource(R.string.devices_this))
        else {
            val used = stringResource(R.string.devices_last_used, day.format(Date(d.used)))
            Opens(panels, name, used) {
                val first = remember { FocusRequester() }
                SidePanel(name, { panels.close() }, subtitle = used, first = first) {
                    item { ChoiceRow(stringResource(R.string.remove_named, name), false, { after(keeper.next) { household.remove(d.id); details = household.details() } }, Modifier.focusRequester(first), icon = Sym.Close.vector()) }
                    panelNote(Texts.get(R.string.remove_device_hint))
                }
            }
        }
    }
    Text(stringResource(R.string.devices_add_hint), style = NoteStyle, color = Ink.Muted, modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp))
    note?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = Ink.AccentSoft, modifier = Modifier.padding(horizontal = 12.dp)) }

    Group(stringResource(R.string.more))
    Opens(panels, stringResource(R.string.devices_new_code), stringResource(R.string.devices_new_code_hint)) { RecoveryCode { panels.close() } }
    Opens(panels, stringResource(R.string.stop_syncing), stringResource(R.string.stop_syncing_hint)) {
        val first = remember { FocusRequester() }
        SidePanel(stringResource(R.string.stop_syncing), { panels.close() }, first = first) {
            panelNote(Texts.get(R.string.devices_keep))
            item { ChoiceRow(stringResource(R.string.cancel), false, { panels.close() }, Modifier.focusRequester(first)) }
            item { ChoiceRow(stringResource(R.string.devices_stop), false, { after { household.stop() } }) }
            item { ChoiceRow(stringResource(R.string.devices_erase), false, { after { household.erase() } }) }
        }
    }
}

/** A code to get in with when no other device is at hand: made here, and shown this once. */
@Composable
private fun RecoveryCode(onDone: () -> Unit) {
    val household = rememberContainer().household
    val scope = rememberCoroutineScope()
    val first = remember { FocusRequester() }
    var code by remember { mutableStateOf<String?>(null) }
    var failed by remember { mutableStateOf(false) }
    SidePanel(stringResource(R.string.devices_new_code), onDone, first = first) {
        val made = code
        panelNote(Texts.get(if (made != null) R.string.devices_write_down else R.string.devices_new_code_hint))
        if (made != null) item { Text(made, style = MaterialTheme.typography.titleLarge.copy(letterSpacing = 1.sp), color = Ink.Text, modifier = Modifier.padding(horizontal = 14.dp, vertical = 8.dp)) }
        if (failed) panelNote(Texts.get(R.string.devices_offline))
        // One line that stays, so the remote does too.
        item(key = "do") {
            ChoiceRow(stringResource(if (made != null) R.string.done else R.string.devices_new_code), false, {
                if (made != null) onDone() else scope.launch {
                    try { code = household.newRecoveryCode(); failed = false } catch (e: CancellationException) { throw e } catch (e: Exception) { failed = true }
                }
            }, Modifier.focusRequester(first))
        }
    }
}
