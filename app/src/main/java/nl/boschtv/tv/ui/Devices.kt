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
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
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
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import nl.boschtv.tv.R
import nl.boschtv.tv.data.household.Asking
import nl.boschtv.tv.data.household.Details
import nl.boschtv.tv.data.household.HouseholdSetup
import nl.boschtv.tv.data.household.HouseholdState
import nl.boschtv.tv.data.household.JoinStep
import nl.boschtv.tv.data.household.Problem
import nl.boschtv.tv.data.household.Recovering
import nl.boschtv.tv.data.household.SetupView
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
private fun SetupSteps(setup: HouseholdSetup, large: Boolean) {
    val keeper = remember { FocusKeeper().apply { inside = true } }
    var view by remember { mutableStateOf(setup.view.value) }
    LaunchedEffect(setup) { setup.view.collectLatest { keeper.during { view = it } } }
    BackHandler(view is SetupView.Recovery) { setup.again() }

    class Choice(val text: Int, val run: () -> Unit)
    val notNow = Choice(R.string.devices_not_now, setup::skip)
    val separate = Choice(R.string.devices_separate, setup::skip)
    val useCode = Choice(R.string.devices_use_code, setup::useCode)
    var typed by remember { mutableStateOf("") }
    val enter = { if (typed.isNotBlank()) setup.enter(typed) }

    var text: String? = null
    var code: String? = null
    var note = false
    var problem: String? = null
    var choices = emptyList<Choice>()
    val title = when (val v = view) {
        SetupView.Checking -> { choices = listOf(notNow); R.string.devices_checking }
        SetupView.First -> {
            text = stringResource(R.string.devices_about); note = true
            choices = listOf(Choice(R.string.devices_yes, setup::yes), notNow); R.string.devices_first
        }
        SetupView.Used -> {
            text = stringResource(R.string.devices_about); note = true
            choices = listOf(Choice(R.string.devices_yes, setup::yes), separate); R.string.devices_used
        }
        SetupView.Busy -> R.string.busy
        is SetupView.Waiting -> {
            text = stringResource(R.string.devices_wait_text); code = v.code
            choices = listOf(useCode, separate); R.string.devices_wait_title
        }
        is SetupView.Recovery -> {
            problem = v.problem?.let { stringResource(if (it == Recovering.OFFLINE) R.string.devices_offline else R.string.devices_code_wrong) }
            choices = listOf(Choice(R.string.language_continue, enter), Choice(R.string.back, setup::again)); R.string.devices_code
        }
        SetupView.Loading -> R.string.devices_loading
        is SetupView.Failed -> {
            choices = listOfNotNull(Choice(R.string.devices_try_again, setup::again), useCode.takeIf { v.why != JoinStep.Offline }, notNow)
            when (v.why) { JoinStep.Refused -> R.string.devices_refused; JoinStep.Expired -> R.string.devices_expired; else -> R.string.devices_offline }
        }
        SetupView.Done -> null
    }
    Column(Modifier.widthIn(max = TEXT_WIDTH), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Box(keeper.modifier) {
            if (title != null) Text(stringResource(title), style = if (large) MaterialTheme.typography.headlineMedium else MaterialTheme.typography.titleLarge, color = Ink.Text)
        }
        text?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = Ink.Soft) }
        code?.let { Text(it, style = MaterialTheme.typography.displayMedium.copy(letterSpacing = 3.sp), color = Ink.Text) }
        val field = view is SetupView.Recovery
        if (field) Field(typed, { typed = it }, stringResource(R.string.devices_code), Modifier.widthIn(max = 480.dp).focusRequester(keeper.next), last = true, onDone = enter)
        problem?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = Ink.AccentSoft) }
        if (choices.isNotEmpty()) FlowRow(Modifier.padding(top = 4.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            choices.forEachIndexed { i, it ->
                Pill(stringResource(it.text), it.run, if (i == 0 && !field) Modifier.focusRequester(keeper.next) else Modifier, selected = true, primary = i == 0, height = 40.dp)
            }
        }
        if (note) Text(stringResource(R.string.devices_later), style = MaterialTheme.typography.bodyMedium, color = Ink.Muted)
    }
}

/** Settings > Your devices: the same profiles and history on every device, and who has them. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun DevicesSection(time: SimpleDateFormat, date: SimpleDateFormat) {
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
    val turning = setup
    DisposableEffect(turning) { onDispose { turning?.close() } }

    Column(Modifier.onFocusChanged { keeper.inside = it.hasFocus }, verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Box(keeper.modifier) {
            val s = state
            val line = when {
                turning != null -> null
                s is HouseholdState.Off -> if (s.removed) stringResource(R.string.devices_removed) else null
                s !is HouseholdState.On -> null
                s.problem == Problem.FULL -> stringResource(R.string.devices_full)
                s.problem == Problem.OFFLINE -> stringResource(R.string.devices_waiting)
                s.syncedAt > 0 -> stringResource(R.string.devices_synced, time.format(Date(s.syncedAt)))
                else -> stringResource(R.string.devices_loading)
            }
            val calm = s is HouseholdState.On && s.problem == null
            if (line != null) Text(line, style = MaterialTheme.typography.titleMedium, color = if (calm) Ink.Muted else Ink.AccentSoft, modifier = Modifier.widthIn(max = TEXT_WIDTH))
        }
        when {
            turning != null -> {
                val view by turning.view.collectAsState()
                LaunchedEffect(view == SetupView.Done) { if (view == SetupView.Done) scope.launch { keeper.during { on = household.on; setup = null } } }
                SetupSteps(turning, large = false)
            }
            on -> Sharing(keeper, date)
            else -> {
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

/** Your devices while it is on: who asks to join, who has the profiles, and how to stop. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Sharing(keeper: FocusKeeper, date: SimpleDateFormat) {
    val household = rememberContainer().household
    val scope = rememberCoroutineScope()
    val asking by household.asking.collectAsState()
    var details by remember { mutableStateOf<Details?>(null) }
    var note by remember { mutableStateOf<String?>(null) }
    var code by remember { mutableStateOf<String?>(null) }
    /** The button to press again: "stop", "erase" or a device. */
    var sure by remember { mutableStateOf<String?>(null) }

    suspend fun attempt(what: suspend () -> Unit) {
        try { what(); note = null }
        catch (e: CancellationException) { throw e }
        // Removed on another device meanwhile: the page says so itself.
        catch (e: Exception) { if (household.on) note = Texts.get(R.string.devices_offline) }
    }
    suspend fun read() = attempt { details = household.details() }
    LaunchedEffect(Unit) { read() }
    LaunchedEffect(Unit) { household.watchAsking() }

    fun twice(what: String, run: () -> Unit) { if (sure == what) { sure = null; run() } else sure = what }
    fun answer(a: Asking, allow: Boolean) {
        scope.launch {
            // The button goes away with the question.
            keeper.during { }
            attempt { if (allow) household.approve(a) else household.refuse(a) }
            // The new device is on the list once it has fetched the key.
            if (allow) for (s in listOf(1, 3, 5)) { delay(s * 1000L); read() }
        }
    }

    for (a in asking) Column(
        Modifier.widthIn(max = TEXT_WIDTH).background(Ink.Surface, RoundedCornerShape(12.dp)).padding(horizontal = 16.dp, vertical = 14.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(stringResource(R.string.devices_asks, a.name), style = MaterialTheme.typography.titleMedium, color = Ink.Text)
        Text(stringResource(R.string.devices_asks_code, a.code), style = MaterialTheme.typography.bodyMedium, color = Ink.Soft)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Pill(stringResource(R.string.devices_allow), { answer(a, true) }, selected = true, primary = true)
            Pill(stringResource(R.string.devices_refuse), { answer(a, false) }, selected = true)
        }
    }
    for (d in details?.devices.orEmpty()) Row(Modifier.widthIn(max = TEXT_WIDTH).heightIn(min = 40.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
        Column(Modifier.weight(1f)) {
            Text(d.name ?: "BoschTV", style = MaterialTheme.typography.titleMedium, color = Ink.Text, maxLines = 1)
            Text(if (d.me) stringResource(R.string.devices_this) else stringResource(R.string.devices_last_used, date.format(Date(d.used))), style = MaterialTheme.typography.bodyMedium, color = Ink.Muted)
        }
        if (!d.me) Pill(stringResource(if (sure == d.id) R.string.sure_again else R.string.devices_remove), {
            twice(d.id) { scope.launch { keeper.during { }; attempt { household.remove(d.id) }; if (note == null) read() } }
        }, selected = true, primary = sure == d.id)
    }
    Text(stringResource(R.string.devices_add_hint), style = MaterialTheme.typography.bodyMedium, color = Ink.Muted, modifier = Modifier.widthIn(max = TEXT_WIDTH))
    note?.let { Text(it, style = MaterialTheme.typography.titleMedium, color = Ink.AccentSoft, modifier = Modifier.widthIn(max = TEXT_WIDTH)) }
    code?.let {
        Text(it, style = MaterialTheme.typography.headlineMedium.copy(letterSpacing = 1.sp), color = Ink.Text)
        Text(stringResource(R.string.devices_write_down), style = MaterialTheme.typography.bodyMedium, color = Ink.AccentSoft)
    }
    Pill(stringResource(R.string.devices_new_code), { scope.launch { attempt { code = household.newRecoveryCode() } } }, Modifier.focusRequester(keeper.next), selected = true)
    Text(stringResource(R.string.devices_new_code_hint), style = MaterialTheme.typography.bodyMedium, color = Ink.Muted, modifier = Modifier.widthIn(max = TEXT_WIDTH))
    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Pill(stringResource(if (sure == "stop") R.string.sure_again else R.string.devices_stop), { twice("stop") { scope.launch { attempt { household.stop() } } } }, selected = true, primary = sure == "stop")
        Pill(stringResource(if (sure == "erase") R.string.sure_again else R.string.devices_erase), { twice("erase") { scope.launch { attempt { household.erase() } } } }, selected = true, primary = sure == "erase")
    }
    Text(stringResource(R.string.devices_keep), style = MaterialTheme.typography.bodyMedium, color = Ink.Muted)
}
