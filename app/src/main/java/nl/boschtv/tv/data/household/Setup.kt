package nl.boschtv.tv.data.household

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import nl.boschtv.tv.data.xtream.Source

/** What the question about sharing profiles with other devices shows (the login screen, and Settings). */
sealed interface SetupView {
    /** Looking whether another device already uses this subscription. */
    data object Checking : SetupView

    /** No other device yet: share this one's from now on? */
    data object First : SetupView

    /** Another device was first: go on with its profiles? */
    data object Used : SetupView
    data object Busy : SetupView

    /** To be allowed on another device, which shows the same [code]. */
    data class Waiting(val code: String) : SetupView

    /** Typing the recovery code. [problem]: what was wrong with the last one (UNKNOWN or OFFLINE). */
    data class Recovery(val problem: Recovering?) : SetupView
    data object Loading : SetupView

    /** In. Is this profile of this device somebody the household has already? */
    data class Who(val who: Someone) : SetupView

    /** [why]: Refused, Expired or Offline. */
    data class Failed(val why: JoinStep) : SetupView

    /** Nothing more to ask; [Household.on] says what became of it. */
    data object Done : SetupView
}

/**
 * The steps from "may this device share its profiles?" to yes or no, without a screen. Never in the way of logging in:
 * without an answer it is simply Done. For one thread, that of [scope] (the screen's).
 *
 * [asked]: asked for in Settings, so it also says when the server cannot be reached. [patience]: how long logging in
 * may wait for the server.
 */
class HouseholdSetup(
    private val household: Household, private val login: Source, private val scope: CoroutineScope, private val asked: Boolean, private val patience: Long = 8_000,
) {
    private val shown = MutableStateFlow<SetupView>(SetupView.Checking)
    val view: StateFlow<SetupView> = shown
    private var joining: Joining? = null
    private var watching: Job? = null

    /** Somebody was asked something; not when that could not be done now. */
    var wasAsked = false
        private set

    /** Counts the steps: an answer to an earlier one is not shown any more. */
    private var step = 0

    /** Looks which question to ask, if any. */
    fun begin() {
        val step = show(SetupView.Checking)
        if (!household.available || household.on) { finish(); return }
        scope.launch {
            delay(patience)
            if (step == this@HouseholdSetup.step) unknown()
        }
        scope.launch {
            household.ready()
            if (step != this@HouseholdSetup.step) return@launch
            if (household.on) { finish(); return@launch }
            val used = household.isUsed(login)
            if (step != this@HouseholdSetup.step) return@launch
            when {
                used == null -> unknown()
                used -> show(SetupView.Used)
                // Settings has already said what it does, and was told to.
                asked -> yes()
                else -> show(SetupView.First)
            }
        }
    }

    /** Nothing more to ask, but perhaps who is who. */
    private fun finish() { show(household.unsure.value?.let(SetupView::Who) ?: SetupView.Done) }

    /** The profile that was asked about is the household's [other], or null for somebody else. */
    fun answer(other: String?) {
        val who = (shown.value as? SetupView.Who)?.who ?: return
        val step = show(SetupView.Loading)
        scope.launch {
            household.answer(who, other)
            if (step == this@HouseholdSetup.step) finish()
        }
    }

    private fun unknown() { show(if (asked) SetupView.Failed(JoinStep.Offline) else SetupView.Done) }

    /** "Yes" to either question. */
    fun yes() {
        if (shown.value == SetupView.Used) return join()
        val step = show(SetupView.Busy)
        scope.launch {
            val r = household.create(login)
            if (step == this@HouseholdSetup.step) show(
                when (r) {
                    Created.DONE -> SetupView.Done
                    // Another device was just before this one.
                    Created.USED -> SetupView.Used
                    Created.OFFLINE -> SetupView.Failed(JoinStep.Offline)
                },
            )
        }
    }

    private fun join() {
        val step = show(SetupView.Busy)
        val new = household.join(login)
        joining = new
        watching = scope.launch {
            new.state.collect {
                if (step != this@HouseholdSetup.step) return@collect
                when (it) {
                    JoinStep.Asking -> Unit
                    is JoinStep.Waiting -> shown.value = SetupView.Waiting(it.code)
                    JoinStep.Loading -> shown.value = SetupView.Loading
                    JoinStep.Done -> finish()
                    // Gone since the question was asked: then this is the first one.
                    JoinStep.Unknown -> show(SetupView.First)
                    JoinStep.Refused, JoinStep.Expired, JoinStep.Offline -> show(SetupView.Failed(it))
                }
            }
        }
    }

    /** From the start again, after it failed. */
    fun again() = begin()

    /** No other device at hand. */
    fun useCode() { show(SetupView.Recovery(null)) }

    fun enter(code: String) {
        val step = show(SetupView.Loading)
        scope.launch {
            val r = household.recover(code)
            if (step == this@HouseholdSetup.step) if (r == Recovering.DONE) finish() else show(SetupView.Recovery(r))
        }
    }

    /**
     * "Not now", "Start separately": this device goes on by itself. It can be turned on later in Settings. Without an
     * answer to who is who nothing is shared yet, and it is asked again the next time.
     */
    fun skip() {
        if (shown.value is SetupView.Who) household.unsureLater.value = true
        show(SetupView.Done)
    }

    /** The screen was left. */
    fun close() {
        step++
        drop()
    }

    /** Not called "to": inside a launch that is Kotlin's own, which makes a pair. */
    private fun show(view: SetupView): Int {
        drop()
        step++
        if (view == SetupView.First || view == SetupView.Used || view is SetupView.Who) wasAsked = true
        shown.value = view
        return step
    }

    private fun drop() {
        watching?.cancel()
        watching = null
        joining?.cancel()
        joining = null
    }
}
