package nl.boschtv.tv.data.household

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.job
import kotlinx.coroutines.launch
import kotlinx.coroutines.plus
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import nl.boschtv.tv.data.Clock
import nl.boschtv.tv.data.db.ProfileEntity
import nl.boschtv.tv.data.xtream.Source
import java.security.MessageDigest

enum class Problem { OFFLINE, FULL }

sealed interface HouseholdState {
    /** [removed]: another device took this one out. */
    data class Off(val removed: Boolean) : HouseholdState

    /** [syncedAt]: when everything was last the same as on the server; 0 = not yet. */
    data class On(val syncedAt: Long, val problem: Problem?) : HouseholdState
}

sealed interface JoinStep {
    data object Asking : JoinStep

    /** To be allowed on another device, which shows the same [code]. */
    data class Waiting(val code: String) : JoinStep

    /** Allowed: getting the profiles. */
    data object Loading : JoinStep
    data object Done : JoinStep
    data object Refused : JoinStep
    data object Expired : JoinStep
    data object Offline : JoinStep

    /** Nobody uses this login (any more). */
    data object Unknown : JoinStep
}

/** [cancel]: nobody waits for it any more. Does nothing once this device is allowed in. */
class Joining(val state: StateFlow<JoinStep>, val cancel: () -> Unit)

/** A device that wants to come in. */
class Asking(val join: String, val code: String, val name: String, val publicKey: ByteArray)

/** A person of the household. */
data class Other(val profile: String, val name: String)

/** A profile of this device, with [id], that may be one of [others]. */
data class Someone(val id: Long, val name: String, val others: List<Other>)

data class OwnDevice(val id: String, val name: String?, val used: Long, val me: Boolean)
data class OwnLogin(val login: String, val label: String?)
data class Details(val devices: List<OwnDevice>, val logins: List<OwnLogin>, val recovery: Boolean)

enum class Created { DONE, USED, OFFLINE }
enum class Recovering { DONE, UNKNOWN, OFFLINE }

/** Something somebody did on this TV. FINISHED: a film or an episode was seen to its end. */
enum class Did { PROGRESS, FINISHED, OTHER }

class HouseholdOptions(
    val tables: TablesStore,
    val titles: TitleLook,
    /** What this device is called in "Your devices". */
    val deviceName: () -> String,
    /** The subscriptions of this device, to notice a new password. */
    val logins: suspend () -> List<Source>,
    val isUntouched: (ProfileEntity) -> Boolean,
    /** Rows changed because of another device. */
    val onChanged: () -> Unit,
    /** Series something was seen of on another device. */
    val onSeries: suspend (Set<TitleAt>) -> Unit,
    val report: (Throwable) -> Unit,
    /** Milliseconds between two looks at who is asking, or whether this one may come in; null = the usual. */
    val askEvery: Long? = null,
)

/**
 * This device and the others it shares profiles and history with ("your devices"). Everything is kept on the device
 * itself; the server (sync/README.md) only passes locked items on. When it is away, nothing here waits for it: what
 * changed meanwhile is found by comparing, and sent the next time.
 *
 * All of it happens on one thread at a time ([scope]), and goes on when the screen that asked for it is left. The smart
 * TV app has the same thing in data/household/Household.ts: what one does, the other has to do too.
 */
class Household(private val api: HouseholdApi, private val store: HouseholdStore?, parent: CoroutineScope, private val o: HouseholdOptions) {
    private val scope = parent + SupervisorJob(parent.coroutineContext.job) + Dispatchers.Default.limitedParallelism(1)

    private val _state = MutableStateFlow<HouseholdState>(HouseholdState.Off(false))
    val state: StateFlow<HouseholdState> = _state

    private val _asking = MutableStateFlow<List<Asking>>(emptyList())

    /** Questions that were answered here: a look that was still on its way then does not bring them back. */
    private val answered = MutableStateFlow<Set<String>>(emptySet())

    /** Devices waiting to be allowed in; kept up to date by [watchAsking]. */
    val asking: StateFlow<List<Asking>> = _asking

    private val _unsure = MutableStateFlow<Someone?>(null)

    /**
     * Just come in, with somebody who may be in the household already. Nothing is shared until [answer] was given for
     * everybody; after a restart it is asked again.
     */
    val unsure: StateFlow<Someone?> = _unsure
    private val answers = LinkedHashMap<Long, String?>()

    /** "Not now" to who is who: not asked again by itself while the app is open. */
    val unsureLater = MutableStateFlow(false)

    @Volatile private var me: Me? = null
    @Volatile private var lock = ByteArray(0)
    private var rec: Reconciler? = null
    private val busy = Mutex()
    private var timer: Job? = null
    private var timerAt = 0L
    private var failures = 0
    private var restedAt = Clock.running() - SOON
    /** When the last pause was, or will be, passed on. */
    private var pausedAt = Clock.running() - PAUSES
    private val codes = HashMap<String, String>()

    init {
        api.onTime = Clock::heard
    }

    /** What was kept from last time; everything waits for it. */
    private val opened = scope.launch {
        if (store == null) return@launch
        try {
            codes += store.codes()
            store.me()?.let { begin(it, store.items()) }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            o.report(e)
        }
    }

    /** False in a build without a server: then nothing about this is shown. */
    val available get() = api.available && store != null

    val on get() = me != null

    /** From here on [on] is right: a moment after the app started. */
    suspend fun ready() = opened.join()

    private suspend fun <T> here(fn: suspend () -> T): T = scope.async { opened.join(); fn() }.await()

    private fun later(fn: suspend () -> Unit): Job = scope.launch { opened.join(); fn() }

    // ---- Coming in

    /** Whether another device already uses this subscription; null when that cannot be known now. */
    suspend fun isUsed(login: Source): Boolean? = here {
        try {
            api.lookup(code(login))
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            null
        }
    }

    /** The first device: its profiles are the household's. USED: another one was first, so ask to join that. */
    suspend fun create(login: Source?): Created = here {
        val key = random(32)
        val lock = HouseholdKeys(key).lock
        val secret = toBase64(random(32))
        try {
            val code = login?.let { code(it) }
            val device = api.create(secret, sealName(lock, o.deviceName()), code, login?.let { sealName(lock, labelOf(it)) })
            enter(device, secret, key, if (login != null && code != null) listOf(linkOf(login, code)) else emptyList(), joined = false)
            Created.DONE
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            if (e is Refused && e.code == "login_taken") Created.USED else { complain(e); Created.OFFLINE }
        }
    }

    /** Asks the devices of the household with [login] to be let in, and waits for that. */
    fun join(login: Source?): Joining {
        val step = MutableStateFlow<JoinStep>(JoinStep.Asking)
        val secret = toBase64(random(32))
        /** The question that is on the other devices now. */
        var open: String? = null
        // Best effort: without it the question goes away by itself after ten minutes.
        fun takeBack() {
            val join = open ?: return
            open = null
            scope.launch { runCatching { api.cancelJoin(join, secret) } }
        }
        val job = later {
            val pair = keyPair()
            val code = joinCode(pair.publicKey)
            try {
                val found = login?.let { code(it) }
                // Not given up on halfway: what was asked has to be known to take it back.
                withContext(NonCancellable) {
                    open = api.join(toBase64(pair.publicKey), code, secret, o.deviceName().take(MAX_DEVICE_NAME), found)
                }
                if (!currentCoroutineContext().isActive) return@later takeBack()
                step.value = JoinStep.Waiting(showCode(code))
                val answer = answerTo(open!!, secret)
                open = null
                when (answer.state) {
                    "approved" -> Unit
                    "expired" -> { step.value = JoinStep.Expired; return@later }
                    else -> { step.value = JoinStep.Refused; return@later }
                }
                val theirs = fromBase64(answer.publicKey.orEmpty())
                val wrapped = fromBase64(answer.wrapped.orEmpty())
                val key = if (theirs != null && wrapped != null) unwrapJoin(wrapped, theirs, pair) else null
                if (key == null || answer.device == null) { step.value = JoinStep.Refused; return@later }
                step.value = JoinStep.Loading
                enter(answer.device, secret, key, if (login != null && found != null) listOf(linkOf(login, found)) else emptyList(), joined = true)
                step.value = JoinStep.Done
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                step.value = if (e is Refused && e.code == "login_unknown") JoinStep.Unknown else JoinStep.Offline
            }
        }
        val cancel: () -> Unit = {
            scope.launch {
                // Once it is allowed in, going away must not undo that halfway.
                if (step.value == JoinStep.Asking || step.value is JoinStep.Waiting) { job.cancel(); takeBack() }
            }
        }
        return Joining(step, cancel)
    }

    private suspend fun answerTo(join: String, secret: String): JoinState {
        while (true) {
            delay(o.askEvery ?: ASK_EVERY)
            try {
                val answer = api.joinState(join, secret)
                if (answer.state != "waiting") return answer
            } catch (e: CancellationException) {
                throw e
            } catch (e: Refused) {
                throw e
            } catch (_: Exception) {
                // A moment without internet: the question still stands.
            }
        }
    }

    /** In with the recovery code, when no other device is at hand. */
    suspend fun recover(typed: String): Recovering = here {
        val code = Recovery(typed)
        val secret = toBase64(random(32))
        try {
            val r = api.recover(code.id, secret)
            val key = fromBase64(r.wrapped)?.let { open(code.key, it, "recovery") }
            if (key == null) return@here Recovering.UNKNOWN
            enter(r.device, secret, key, emptyList(), joined = true)
            // Only what it is called in the list: not worth failing for.
            me?.let { runCatching { api.rename(it, sealName(lock, o.deviceName())) } }
            Recovering.DONE
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            if (e is Refused && e.code == "recovery_unknown") Recovering.UNKNOWN else { complain(e); Recovering.OFFLINE }
        }
    }

    /** [who] is the household's [other], or null for somebody else. */
    suspend fun answer(who: Someone, other: String?) = here {
        val clear = busy.withLock {
            val rec = rec
            if (rec == null || _unsure.value != who) return@withLock false
            answers[who.id] = other
            settle(rec)
        }
        if (clear) syncNow()
    }

    /** Who is who, before anything is put together. False: that has to be asked first. */
    private suspend fun settle(rec: Reconciler): Boolean {
        rec.becomeFirst(o.isUntouched)
        val who = rec.unsure(answers)
        if (who == null) {
            rec.unite(answers)
            saveMe { it.copy(joining = false) }
            answers.clear()
            o.onChanged()
        }
        _unsure.value = who
        return who == null
    }

    private suspend fun enter(device: String, secret: String, key: ByteArray, linked: List<Linked>, joined: Boolean) {
        if (me != null) leave(false)
        unsureLater.value = false
        val new = Me(device, secret, toBase64(key), joining = joined, linked = linked)
        // First of all kept: without its key this device would be a stranger again after a restart.
        store!!.begin(new)
        begin(new, emptyList())
        rec!!.correctTimes(Clock.offset, Clock.now())
        syncNow()
    }

    private fun begin(new: Me, items: List<Reconciler.Known>) {
        val keys = HouseholdKeys(fromBase64(new.household) ?: return)
        me = new
        lock = keys.lock
        rec = Reconciler(o.tables, o.titles, keys.ids).also { items.forEach(it::learn) }
        _state.value = HouseholdState.On(new.syncedAt, null)
    }

    // ---- Going out

    /** This device goes on by itself, with a copy of everything. Throws when the server cannot be told. */
    suspend fun stop() = here {
        syncNow()
        val me = me ?: return@here
        told { api.removeDevice(me, me.device.substringAfter('.')) }
        leave(false)
    }

    /** Erases the household from the server; every device keeps its own copy. */
    suspend fun erase() = here {
        val me = me ?: return@here
        told { api.erase(me) }
        leave(false)
    }

    /** A device that was taken out already is also gone. */
    private suspend fun told(fn: suspend () -> Unit) {
        try {
            fn()
        } catch (e: Refused) {
            if (!e.isGone) throw e
        }
    }

    private suspend fun leave(removed: Boolean) {
        me = null
        rec = null
        lock = ByteArray(0)
        failures = 0
        timer?.cancel()
        timer = null
        _asking.value = emptyList()
        _unsure.value = null
        answers.clear()
        _state.value = HouseholdState.Off(removed)
        store!!.end()
    }

    // ---- "Your devices"

    suspend fun details(): Details = here {
        val r = asked { api.household(it) }
        Details(r.devices.map { OwnDevice(it.id, openName(it.name), it.used, it.me) }, r.logins.map { OwnLogin(it.login, openName(it.label)) }, r.recovery)
    }

    suspend fun remove(device: String) = here { asked { api.removeDevice(it, device) } }

    /** A new code to come in with; the one before stops working. */
    suspend fun newRecoveryCode(): String = here {
        val code = nl.boschtv.tv.data.household.newRecoveryCode()
        val r = Recovery(code)
        asked { api.setRecovery(it, r.id, toBase64(seal(r.key, fromBase64(it.household)!!, "recovery"))) }
        showCode(code)
    }

    /** Looks for devices that want to come in with a subscription of this household, or with [typed], the code they show. */
    suspend fun lookForAsking(typed: String? = null): List<Asking> = here {
        if (me == null) return@here emptyList()
        val out = asked { api.joins(it, typed) }.mapNotNull { j ->
            // The code comes from the key itself: a server that put another key in shows another code.
            fromBase64(j.publicKey)?.takeIf { it.size == 32 }?.let { Asking(j.join, showCode(joinCode(it)), j.name, it) }
        }
        if (typed == null) _asking.value = out.filter { it.join !in answered.value }
        out
    }

    /** Keeps looking until it is cancelled. [near]: "Your devices" is open, so somebody is waiting for it. */
    suspend fun watchAsking(near: Boolean = true) {
        val since = Clock.running()
        while (true) {
            try {
                if (on) lookForAsking()
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                // The page says itself that there is no connection.
            }
            delay(o.askEvery ?: if (Clock.running() - since < ASK_BRISKLY) (if (near) ASK_EVERY else ASK_NOW_AND_THEN) else ASK_SELDOM)
        }
    }

    suspend fun approve(a: Asking) = here {
        asked {
            val w = wrapForJoin(fromBase64(it.household)!!, a.publicKey)
            api.approve(it, a.join, toBase64(w.publicKey), toBase64(w.wrapped), sealName(lock, a.name))
        }
        gone(a)
    }

    suspend fun refuse(a: Asking) = here {
        _asking.update { l -> l.filter { it.join != a.join } }
        asked { api.refuse(it, a.join) }
        gone(a)
    }

    private fun gone(a: Asking) {
        answered.update { it + a.join }
        _asking.update { l -> l.filter { it.join != a.join } }
    }

    /** Makes [login] a way in as well. False: it is another household's. */
    suspend fun link(login: Source): Boolean = here { linkNow(login) }

    private suspend fun linkNow(login: Source): Boolean {
        val code = code(login)
        try {
            asked { api.link(it, code, sealName(lock, labelOf(login))) }
        } catch (e: Refused) {
            if (e.code == "login_taken") return false
            throw e
        }
        saveMe { it.copy(linked = it.linked.filter { l -> l.code != code } + linkOf(login, code)) }
        return true
    }

    suspend fun unlink(code: String) = here { unlinkNow(code) }

    private suspend fun unlinkNow(code: String) {
        asked { api.unlink(it, code) }
        saveMe { it.copy(linked = it.linked.filter { l -> l.code != code }) }
    }

    /** The code [login] is known by in [Details.logins]. Takes a slow TV a second the first time. */
    private suspend fun code(login: Source): String {
        val all = listOf(serverName(login.host), login.username.trim(), login.password.trim()).joinToString(NUL)
        val name = toBase64(MessageDigest.getInstance("SHA-256").digest(all.toByteArray()))
        return codes[name] ?: withContext(Dispatchers.Default) { loginCode(login.host, login.username, login.password) }.also {
            codes[name] = it
            try {
                store?.saveCode(name, it)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                o.report(e)
            }
        }
    }

    // ---- Keeping up

    /** The app came on screen, or somebody else is watching now. */
    fun look() {
        later {
            failures = 0
            soon(0)
        }
    }

    /** A film or episode was left. */
    fun rested() {
        later {
            restedAt = Clock.running()
            if (timer != null && failures == 0) soon(REST)
        }
    }

    /** A film or episode was paused, and its place saved: somebody may go on with it on another device. */
    fun paused() {
        later {
            val now = Clock.running()
            if (pausedAt <= now) pausedAt = maxOf(now + REST, pausedAt + PAUSES)
            soon(pausedAt - now)
        }
    }

    fun catalogChanged() {
        later {
            rec?.catalogChanged()
            soon(SOON)
        }
    }

    /** Somebody changed something here. */
    fun changed(what: Did) {
        if (me == null && opened.isCompleted) return
        later {
            // The place a film was left at is saved just after leaving it.
            val playing = what == Did.PROGRESS && Clock.running() - restedAt > SOON
            soon(if (playing) WHILE_PLAYING else if (what == Did.PROGRESS) REST else SOON)
        }
    }

    private fun soon(ms: Long) {
        if (me == null) return
        val wait = if (failures > 0) maxOf(ms, minOf(60L, 1L shl minOf(failures - 1, 6)) * MINUTE) else ms
        val at = Clock.running() + wait
        if (timer != null && timerAt <= at) return
        timer?.cancel()
        timerAt = at
        timer = scope.launch {
            delay(wait)
            // From here on it is no timer any more: a new one must not cut it off.
            timer = null
            syncNow()
        }
    }

    /** Makes everything the same here and there. Never throws: what went wrong is in [state], and it is tried again. */
    suspend fun sync() = here { syncNow() }

    private suspend fun syncNow() = busy.withLock {
        val rec = rec ?: return@withLock
        try {
            pull(rec)
            if (this.rec !== rec) return@withLock
            if (me?.joining == true && !settle(rec)) {
                failures = 0
                _state.value = HouseholdState.On(me!!.syncedAt, null)
                return@withLock
            }
            reconcile(rec)
            if (this.rec !== rec) return@withLock
            followPasswords()
            failures = 0
            saveMe { it.copy(syncedAt = Clock.now()) }
            _state.value = HouseholdState.On(me!!.syncedAt, null)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            if (this.rec !== rec) return@withLock
            if (e is Refused && e.isGone) return@withLock leave(true)
            // What did come in is shown all the same.
            val full = e is Refused && e.code == "household_full"
            failures = if (full) 7 else failures + 1
            if (!full) complain(e)
            _state.value = HouseholdState.On(me!!.syncedAt, if (full) Problem.FULL else Problem.OFFLINE)
            soon(0)
        }
    }

    private suspend fun pull(rec: Reconciler) {
        while (true) {
            val before = me ?: return
            val r = api.pull(before, before.after)
            if (this.rec !== rec) return
            val fresh = r.items.filter { (rec[it.id]?.rev ?: -1) < it.rev }.map(::read)
            fresh.forEach(rec::learn)
            val now = me!!.copy(after = r.next)
            me = now
            store!!.save(now, fresh)
            if (!r.more) return
        }
    }

    private suspend fun reconcile(rec: Reconciler) {
        // More than once only when another device sent the same thing at the same moment.
        repeat(6) {
            val out = rec.run()
            if (out.changed) o.onChanged()
            if (out.series.isNotEmpty()) scope.launch {
                try {
                    o.onSeries(out.series)
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    o.report(e)
                }
            }
            if (out.send.isEmpty() || this.rec !== rec) return
            if (push(rec, out.send)) return
        }
        throw Refused("busy", 503)
    }

    /** True when all of it was taken as it is. */
    private suspend fun push(rec: Reconciler, all: List<Reconciler.ToSend>): Boolean {
        var clean = true
        var i = 0
        while (i < all.size) {
            val batch = ArrayList<Offered>()
            val items = HashMap<String, Item>()
            var size = 0
            while (i < all.size && batch.size < MAX_ITEMS) {
                val it = all[i]
                val data = toBase64(encode(lock, it.id, it.item))
                if (batch.isNotEmpty() && size + data.length > MAX_BYTES) break
                size += data.length
                batch += Offered(it.id, it.base, data)
                items[it.id] = it.item
                i++
            }
            val me = me ?: return false
            val r = api.push(me, batch)
            if (this.rec !== rec) return false
            val known = r.saved.mapNotNullTo(ArrayList()) { id -> items[id]?.let { Reconciler.Known(id, r.rev, it, false) } }
            val lost = ArrayList<String>()
            for (c in r.conflicts) {
                clean = false
                if (c.data == null) { rec.unlearn(c.id); lost += c.id } else known += read(c)
            }
            known.forEach(rec::learn)
            store!!.save(null, known, lost)
        }
        return clean
    }

    private fun read(it: ServerItem): Reconciler.Known {
        val opened = fromBase64(it.data.orEmpty())?.let { data -> decode(lock, it.id, data) }
        return Reconciler.Known(it.id, it.rev, (opened as? Opened.Is)?.item, opened == Opened.Newer)
    }

    /** The provider gave a new password: the household is found by the new one from now on. */
    private suspend fun followPasswords() {
        for (login in o.logins()) {
            val old = me?.linked?.find { it.host == serverName(login.host) && it.username == login.username.trim() } ?: continue
            if (code(login) == old.code) continue
            if (linkNow(login)) unlinkNow(old.code) else saveMe { it.copy(linked = it.linked - old) }
        }
    }

    // ---- The household's room (HouseholdRoom.kt)

    /** What this device is called on the others. */
    val name get() = o.deviceName().take(MAX_DEVICE_NAME)

    /** The way in, and what this device is called there. */
    class Way(val me: String, val address: String)

    /** Null when there is no other device. */
    suspend fun room(): Way? = here {
        if (me == null) return@here null
        asked { mine -> api.live(mine)?.let { Way(mine.device.substringAfter('.'), api.liveAddress(it)) } }
    }

    /** [about] says who tells it to whom: the server cannot pass it off as something else. */
    fun lockFor(about: String, value: Any?): String = toBase64(seal(lock, json(value).toByteArray(), about))

    fun openFrom(about: String, locked: String): Map<*, *>? {
        val data = fromBase64(locked) ?: return null
        if (me == null) return null
        return runCatching { open(lock, data, about)?.let { parseJson(it.decodeToString()) } }.getOrNull() as? Map<*, *>
    }

    // ---- Small things

    /** A call for somebody who is looking: finds out in passing that this device was taken out. */
    private suspend fun <T> asked(fn: suspend (Me) -> T): T {
        val mine = me ?: throw Refused("unknown_device", 401)
        try {
            return fn(mine)
        } catch (e: Refused) {
            if (e.isGone && me != null) leave(true)
            throw e
        }
    }

    private suspend fun saveMe(change: (Me) -> Me) {
        val new = change(me ?: return)
        me = new
        store!!.save(new)
    }

    /** No connection and a busy server are nobody's mistake. */
    private fun complain(e: Exception) {
        if (e !is java.io.IOException && !(e is Refused && (e.status >= 500 || e.code == "slow_down"))) o.report(e)
    }

    private fun openName(sealed: String?): String? = sealed?.let(::fromBase64)?.let { open(lock, it, "label") }?.decodeToString()

    private companion object {
        const val MINUTE = 60_000L
        const val SOON = 5_000L
        const val REST = 1_000L
        const val WHILE_PLAYING = 15 * MINUTE

        /** Pausing again and again is passed on once in this time: the server's free requests are for everybody. */
        const val PAUSES = MINUTE
        const val ASK_EVERY = 3_000L

        const val ASK_NOW_AND_THEN = 15_000L

        /** A page left open asks less often after a while: the server's free requests are for everybody. */
        const val ASK_BRISKLY = 5 * MINUTE
        const val ASK_SELDOM = MINUTE
        const val MAX_ITEMS = 100
        const val MAX_BYTES = 900_000

        val Refused.isGone get() = code == "unknown_device"
        fun sealName(lock: ByteArray, name: String) = toBase64(seal(lock, name.take(MAX_DEVICE_NAME).toByteArray(), "label"))
        fun labelOf(login: Source) = serverName(login.host)
        fun linkOf(login: Source, code: String) = Linked(serverName(login.host), login.username.trim(), code)
    }
}
