package nl.boschtv.tv.data.household

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import nl.boschtv.tv.data.xtream.Source

/** What the app asks by itself about other devices, in a window over the home screen. */
sealed interface DevicesWindow {
    /** Share the profiles from now on, or who is who. */
    data class Setup(val setup: HouseholdSetup) : DevicesWindow

    /** A device that wants to come in. [failed]: the answer did not arrive. */
    data class Join(val who: Asking, val failed: Boolean) : DevicesWindow
}

/**
 * Which window there is to show, without a screen. A window that was put away does not come back until the app is
 * started again, and the question whether to share is asked once and never again. For one thread, that of [scope].
 */
class DevicesWindows(
    private val household: Household, private val scope: CoroutineScope,
    private val login: suspend () -> Source, private val wasAsked: suspend () -> Boolean, private val saveAsked: suspend () -> Unit,
) {
    private val shown = MutableStateFlow<DevicesWindow?>(null)
    val window: StateFlow<DevicesWindow?> = shown
    private var setup: HouseholdSetup? = null
    private var watching: Job? = null
    private var started = false
    private val putAway = HashSet<String>()
    private var failed: String? = null

    /** The home screen is there. */
    fun start() {
        scope.launch {
            household.ready()
            if (!household.available) return@launch
            if (!started) {
                started = true
                scope.launch { household.unsure.collect(::whoIsWho) }
                scope.launch { household.asking.collect { show() } }
                scope.launch { household.unsureLater.collect { show() } }
                // Turned on in Settings meanwhile.
                scope.launch { household.state.collect { if (it is HouseholdState.On && setup?.view?.value in QUESTIONS) setup?.begin() } }
            }
            if (household.on) saveAsked()
            else if (!wasAsked() && setup == null) open(login())
        }
    }

    private suspend fun whoIsWho(who: Someone?) {
        val now = setup
        if (now == null) { if (who != null && !household.unsureLater.value) open(login()) }
        // Answered in Settings.
        else if ((now.view.value as? SetupView.Who)?.let { it.who != who } == true) now.begin()
    }

    private fun open(login: Source) {
        if (setup != null) return
        val new = HouseholdSetup(household, login, scope, asked = false)
        setup = new
        new.begin()
        watching = scope.launch { new.view.collect { if (it == SetupView.Done) ended(new) else show() } }
    }

    private suspend fun ended(old: HouseholdSetup) {
        if (setup !== old) return
        setup = null
        show()
        if (old.wasAsked) saveAsked()
        watching?.cancel()
    }

    private fun show() {
        val s = setup
        val a = household.asking.value.firstOrNull { it.join !in putAway }
        shown.value = when {
            s != null && s.wasAsked && !(s.view.value is SetupView.Who && household.unsureLater.value) -> DevicesWindow.Setup(s)
            a != null -> DevicesWindow.Join(a, failed == a.join)
            else -> null
        }
    }

    private companion object {
        val QUESTIONS = listOf<SetupView?>(SetupView.First, SetupView.Used)
    }

    /** Back, or "Not now". */
    fun close() {
        when (val w = shown.value) {
            is DevicesWindow.Setup -> w.setup.skip()
            is DevicesWindow.Join -> { putAway += w.who.join; show() }
            null -> Unit
        }
    }

    fun answer(a: Asking, allow: Boolean) {
        scope.launch {
            failed = null
            try {
                if (allow) household.approve(a) else household.refuse(a)
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                failed = a.join
            }
            show()
        }
    }
}
