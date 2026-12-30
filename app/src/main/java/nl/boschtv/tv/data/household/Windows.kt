package nl.boschtv.tv.data.household

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import nl.boschtv.tv.data.xtream.Source

/** What the app asks by itself about other devices, in a window over the home screen: to share from now on, or who is who. */
data class DevicesWindow(val setup: HouseholdSetup)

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

    /** The home screen is there. */
    fun start() {
        scope.launch {
            household.ready()
            if (!household.available) return@launch
            if (!started) {
                started = true
                scope.launch { household.unsure.collect(::whoIsWho) }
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
        shown.value = s?.takeIf { it.wasAsked && !(it.view.value is SetupView.Who && household.unsureLater.value) }?.let(::DevicesWindow)
    }

    private companion object {
        val QUESTIONS = listOf<SetupView?>(SetupView.First, SetupView.Used)
    }

    /** Back, or "Not now". */
    fun close() { shown.value?.setup?.skip() }
}
