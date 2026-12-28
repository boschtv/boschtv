package nl.boschtv.tv.data.household

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import java.util.UUID
import java.util.concurrent.TimeUnit

/** Another device with a stream of the subscription in use here. */
data class Watcher(
    val id: String, val name: String,
    /** Only the silent picture of its Live TV page or Home: it stops for somebody who watches, without a question. */
    val quiet: Boolean,
)

/** What a device was watching when it stopped for another one. */
data class Given(
    /** ContentIds of a film or episode; "c:<family>" for a channel. */
    val what: String,
    /** The profile that watched (ProfileEntity.syncId): somebody else has a place of their own. */
    val who: String?,
    /** The place in the film (ms). For a channel the clock time of the picture, or null at the live moment. */
    val at: Long?,
)

enum class Using { NOTHING, QUIETLY, WATCHING }

/** What a player tells about itself. */
interface Seat {
    fun uses(what: Using)
    fun leave()
}

/** The streams of the subscription, as a player sees them. */
interface SharedStream {
    /** False: there are no other devices, so there is nothing to ask. */
    val possible: Boolean

    /** Whether somebody watches (not only a silent picture) in the way of this device, as far as is known. */
    val taken: Boolean

    /** A player opened; [give] is called with a device's name when that wants the stream. */
    fun enter(give: (String) -> Given?): Seat

    /**
     * The others that have to stop for this device to have a stream, silent pictures first. Empty when there are
     * streams to spare, or when it cannot be known now.
     */
    suspend fun inTheWay(): List<Watcher>

    /** Has [others] stop. What the one that watched was at, or null when none of them answered. */
    suspend fun take(others: List<Watcher>): Given?
}

class RoomOptions(
    /** The subscription in use: only its streams are in each other's way. */
    val login: () -> String,
    /** How many streams it allows. */
    val streams: () -> Int,
    val socket: (address: String, listener: WebSocketListener) -> WebSocket,
    /** How long somebody who waits for a film waits for the server. */
    val waitMs: Long = 2_500,
    /** And for the other device, which has to stop its stream first. */
    val giveMs: Long = 4_000,
    val againMs: List<Long> = listOf(2_000, 5_000, 15_000, 60_000),
    val pingMs: Long = 45_000,
)

fun socketsOver(http: OkHttpClient): (String, WebSocketListener) -> WebSocket {
    val quick = http.newBuilder().connectTimeout(10, TimeUnit.SECONDS).build()
    return { address, listener -> quick.newWebSocket(Request.Builder().url(address).build(), listener) }
}

/**
 * Where this device and the household's others find each other while something plays (sync/src/room.ts), so that a
 * subscription with one stream can go from one to the other: "Living room TV is watching. Watch here instead?"
 *
 * There is only a connection while a player is open here. What is said is locked with the household key; the server
 * sees that a device plays, not what. When it is away, or this device is alone, everything plays as if this were
 * not here.
 *
 * Everything happens on the one thread of [scope], where it is also called from. The smart TV app has the same thing
 * in data/household/Room.ts: what one says, the other has to understand.
 */
class HouseholdRoom(private val household: Household, private val scope: CoroutineScope, private val o: RoomOptions) : SharedStream {
    private class Sitting(val give: (String) -> Given?, var using: Using = Using.NOTHING)
    private class Play(val name: String, val login: String, val quiet: Boolean)
    private class Taken(val given: Given?)

    private val _others = MutableStateFlow<List<Watcher>>(emptyList())

    /** Those that play now, as far as is known. */
    val others: StateFlow<List<Watcher>> = _others

    private val seats = LinkedHashSet<Sitting>()
    private val playing = LinkedHashMap<String, Play>()

    /** Did not answer: unplugged, most likely. They count again once they say something. */
    private val silent = HashSet<String>()
    private var socket: WebSocket? = null
    private var isOpen = false
    private var me = ""
    private var opening: Deferred<Boolean>? = null
    private var failures = 0
    private var told: String? = null

    /** Something came in since the last ping. A network that went away does not say so. */
    private var alive = true
    private var ping: Job? = null
    private var later: Job? = null
    private var closing: Job? = null
    private var heard = ArrayList<CompletableDeferred<Unit>>()
    private val asked = HashMap<String, CompletableDeferred<Taken>>()
    private val answered = HashSet<String>()

    init {
        scope.launch { household.state.collect { if (it !is HouseholdState.On) close() } }
    }

    override fun enter(give: (String) -> Given?): Seat {
        val sitting = Sitting(give).also(seats::add)
        closing?.cancel()
        closing = null
        connect()
        return object : Seat {
            override fun uses(what: Using) {
                if (sitting !in seats || sitting.using == what) return
                sitting.using = what
                tell()
            }

            override fun leave() {
                if (!seats.remove(sitting)) return
                tell()
                if (seats.isNotEmpty() || closing != null) return
                // Between two screens there is a moment without a player.
                closing = scope.launch {
                    delay(LINGER_MS)
                    closing = null
                    if (seats.isEmpty()) close()
                }
            }
        }
    }

    override val possible get() = household.on

    override suspend fun inTheWay(): List<Watcher> {
        if (!possible) return emptyList()
        var through: WebSocket? = null
        val known = withTimeoutOrNull(o.waitMs) {
            if (!connect().await()) return@withTimeoutOrNull false
            through = socket
            val news = CompletableDeferred<Unit>().also(heard::add)
            say(mapOf("who" to true))
            news.await()
            true
        }
        if (known != true) {
            // Asked, and no answer: this connection is dead.
            through?.let(::lost)
            return emptyList()
        }
        val (quiet, watching) = others.value.partition { it.quiet }
        return (quiet + watching).take(maxOf(0, others.value.size - maxOf(1, o.streams()) + 1))
    }

    override val taken get() = others.value.let { all -> all.size >= maxOf(1, o.streams()) && all.any { !it.quiet } }

    override suspend fun take(others: List<Watcher>): Given? = others.map { scope.async { ask(it) } }.awaitAll().firstOrNull { it != null }

    private suspend fun ask(other: Watcher): Given? {
        val nonce = UUID.randomUUID().toString()
        val answer = CompletableDeferred<Taken>().also { asked[nonce] = it }
        sayTo(other.id, mapOf("ask" to nonce, "name" to household.name))
        val taken = withTimeoutOrNull(o.giveMs) { answer.await() }
        asked -= nonce
        if (taken == null) silent += other.id else playing -= other.id
        publish()
        return taken?.given
    }

    // ---- The connection

    private fun connect(): Deferred<Boolean> {
        if (isOpen) return CompletableDeferred(true)
        opening?.takeIf { it.isActive }?.let { return it }
        return scope.async { open() }.also { opening = it }
    }

    private suspend fun open(): Boolean {
        later?.cancel()
        later = null
        household.ready()
        if (!household.on) return false
        val way = try {
            household.room()
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            again()
            return false
        }
        // Nobody else in the household; or the last player closed meanwhile.
        if (way == null || seats.isEmpty()) return false
        me = way.me
        val done = CompletableDeferred<Boolean>()
        // Its calls come from other threads, and wait there until [socket] is set.
        socket = o.socket(way.address, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                scope.launch {
                    if (socket !== webSocket) { done.complete(false); return@launch }
                    opened(webSocket)
                    done.complete(true)
                }
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                scope.launch {
                    if (socket !== webSocket) return@launch
                    alive = true
                    if (text != "pong") hear(text)
                }
            }

            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) = gone(webSocket)
            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) = gone(webSocket)
            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) = gone(webSocket)

            private fun gone(webSocket: WebSocket) {
                scope.launch {
                    done.complete(false)
                    lost(webSocket)
                }
            }
        })
        return done.await()
    }

    private fun opened(ws: WebSocket) {
        isOpen = true
        failures = 0
        told = null
        alive = true
        ping = scope.launch {
            while (true) {
                delay(o.pingMs)
                if (!alive) { lost(ws); break }
                alive = false
                ws.send("ping")
            }
        }
        tell()
    }

    private fun lost(ws: WebSocket) {
        if (socket !== ws) return
        drop()
        ws.cancel()
        again()
    }

    private fun again() {
        if (seats.isEmpty() || later != null || !household.on) return
        val wait = o.againMs[minOf(failures++, o.againMs.lastIndex)]
        later = scope.launch {
            delay(wait)
            later = null
            if (seats.isNotEmpty()) connect()
        }
    }

    private fun drop() {
        val pinging = ping
        ping = null
        socket = null
        isOpen = false
        told = null
        playing.clear()
        silent.clear()
        publish()
        news()
        pinging?.cancel()
    }

    /** Nothing plays here any more, or this device no longer belongs to the household. */
    fun close() {
        val ws = socket
        later?.cancel()
        later = null
        failures = 0
        if (ws == null) return
        drop()
        ws.close(1000, null)
    }

    // ---- What is said

    private fun tell() {
        if (!isOpen) return
        val play = if (seats.all { it.using == Using.NOTHING }) null
        else mapOf("name" to household.name, "login" to o.login(), "quiet" to seats.none { it.using == Using.WATCHING })
        val now = json(play)
        // The server takes a device without news for one that plays nothing.
        if (now == (told ?: "null")) return
        told = now
        say(mapOf("play" to play?.let { household.lockFor("live:$me", it) }))
    }

    private fun say(m: Map<String, Any?>) {
        if (isOpen) socket?.send(json(m))
    }

    private fun sayTo(id: String, m: Map<String, Any?>) = say(mapOf("to" to id, "data" to household.lockFor("live:$me:$id", m)))

    private fun hear(message: String) {
        val m = runCatching { parseJson(message) }.getOrNull() as? Map<*, *> ?: return
        val from = m["from"] as? String
        val here = m["here"] as? List<*>
        when {
            m["out"] == true -> close()
            here != null -> {
                playing.clear()
                here.forEach { if (it is Map<*, *>) learn(it["id"] as? String ?: return@forEach, it["play"] as? String) }
                publish()
                news()
            }
            from != null && "play" in m -> {
                silent -= from
                learn(from, m["play"] as? String)
                publish()
            }
            from != null -> spoken(from, m["data"] as? String ?: return)
        }
    }

    private fun learn(id: String, locked: String?) {
        val play = locked?.let { household.openFrom("live:$id", it) }
        val login = play?.get("login") as? String
        if (login == null) playing -= id
        else playing[id] = Play(play["name"] as? String ?: "", login, play["quiet"] == true)
    }

    private fun spoken(from: String, data: String) {
        val m = household.openFrom("live:$from:$me", data) ?: return
        val gave = m["gave"] as? String
        val ask = m["ask"] as? String
        if (gave != null) asked[gave]?.complete(Taken(given(m["given"])))
        // Once per question: a message that comes by again stops nothing.
        else if (ask != null && answered.add(ask)) {
            val by = m["name"] as? String ?: ""
            var given: Given? = null
            for (seat in seats.toList()) {
                if (seat.using == Using.NOTHING) continue
                val watched = seat.using == Using.WATCHING
                val it = seat.give(by)
                if (watched) given = it ?: given
            }
            sayTo(from, mapOf("gave" to ask, "given" to given?.let { mapOf("what" to it.what, "who" to it.who, "at" to it.at) }))
        }
    }

    private fun given(it: Any?): Given? {
        val what = (it as? Map<*, *>)?.get("what") as? String ?: return null
        return Given(what, it["who"] as? String, (it["at"] as? Double)?.toLong())
    }

    private fun publish() {
        val login = o.login()
        _others.value = playing.entries.filter { it.value.login == login && it.key !in silent }.map { Watcher(it.key, it.value.name, it.value.quiet) }
    }

    private fun news() {
        val waiting = heard
        heard = ArrayList()
        waiting.forEach { it.complete(Unit) }
    }

    private companion object {
        /** Between two screens, or two previews on Home, there is a while without a player. Staying costs less than coming back. */
        const val LINGER_MS = 60_000L
    }
}
