package nl.boschtv.tv.household

import nl.boschtv.tv.data.household.json
import nl.boschtv.tv.data.household.parseJson
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString
import java.util.UUID
import java.util.concurrent.Executors

/** The sync server (sync/src) as far as a device notices, in memory: the same calls, answers and refusals. */
class FakeServer(private val appKey: String) {
    private class No(val status: Int, val code: String) : Exception(code)
    internal class Item(val rev: Long, val data: String)
    /** [wrapped]: the household key, for whoever has the login; null when an app of before 2.44 linked it. */
    internal class Login(val label: String?, val wrapped: String?)
    internal class Device(val id: String, val secret: String, var name: String?)
    class Home internal constructor() {
        var rev = 0L
        internal val items = LinkedHashMap<String, Item>()
        internal val devices = LinkedHashMap<String, Device>()
        internal val logins = LinkedHashMap<String, Login>()
        var recovery: Pair<String, String>? = null
        val sockets = ArrayList<Socket>()
    }

    /** One end of the household's room (sync/src/room.ts). What it hears comes from another thread, as in the app. */
    inner class Socket(private val home: Home, private val id: String, private val listener: WebSocketListener) : WebSocket {
        private var play: String? = null

        /** For tests: this device no longer hears anything, or nothing it says arrives. */
        @Volatile var deaf = false
        @Volatile var mute = false

        internal fun enter() = synchronized(this@FakeServer) {
            home.sockets.filter { it.id == id }.forEach { it.end() }
            home.sockets += this
            wire.execute { listener.onOpen(this, Response.Builder().request(request()).protocol(Protocol.HTTP_1_1).code(101).message("").build()) }
            here()
        }

        private fun hear(m: Map<String, Any?>) = wire.execute { if (!deaf) listener.onMessage(this, json(m)) }
        private fun here() = hear(mapOf("here" to home.sockets.filter { it !== this && it.play != null }.map { mapOf("id" to it.id, "play" to it.play) }))
        private fun toOthers() = home.sockets.forEach { if (it !== this) it.hear(mapOf("from" to id, "play" to play)) }

        override fun send(text: String): Boolean = synchronized(this@FakeServer) {
            if (mute || this !in home.sockets) return false
            if (text == "ping") { wire.execute { if (!deaf) listener.onMessage(this, "pong") }; return true }
            val m = parseJson(text) as Map<*, *>
            if ("play" in m) { play = m["play"] as String?; toOthers() }
            if (m["who"] == true) here()
            (m["to"] as String?)?.let { to -> home.sockets.filter { it.id == to }.forEach { it.hear(mapOf("from" to id, "data" to m["data"])) } }
            true
        }

        fun end() = synchronized(this@FakeServer) {
            if (!home.sockets.remove(this)) return@synchronized
            if (play != null) { play = null; toOthers() }
            wire.execute { listener.onClosed(this, 4000, "") }
        }

        override fun send(bytes: ByteString) = false
        override fun close(code: Int, reason: String?): Boolean { end(); return true }
        override fun cancel() { end() }
        override fun queueSize() = 0L
        override fun request() = Request.Builder().url("https://sync.test/").build()
    }

    private val tickets = HashMap<String, Pair<Home, String>>()
    private val wire = Executors.newSingleThreadExecutor { Thread(it).apply { isDaemon = true } }

    @Synchronized fun connect(address: String, listener: WebSocketListener): Socket {
        val (home, id) = tickets.remove(address.substringAfterLast('/'))!!
        return Socket(home, id, listener).also { it.enter() }
    }

    private val homes = ArrayList<Home>()

    /** For tests: the logins as an app of before 2.44 left them. */
    @Synchronized fun forgetKeys() = homes.forEach { h -> h.logins.replaceAll { _, l -> Login(l.label, null) } }

    @Synchronized fun answer(name: String, body: String): Pair<Int, String> = try {
        val b = parseJson(body) as Map<*, *>
        if (b["app"] != appKey) throw No(403, "app_unknown")
        200 to json(call(name, b) + ("now" to System.currentTimeMillis()))
    } catch (e: No) {
        e.status to json(mapOf("error" to e.code, "now" to System.currentTimeMillis()))
    }

    private fun Map<*, *>.s(k: String) = this[k] as? String ?: throw No(400, "bad_request")
    private fun byLogin(login: String) = homes.find { login in it.logins }
    private fun Home.enter(secret: String, name: String?): String {
        if (devices.size >= 20) throw No(409, "too_many")
        return "1." + UUID.randomUUID().toString().take(8).also { devices[it] = Device(it, secret, name) }
    }

    private fun call(name: String, b: Map<*, *>): Map<String, Any?> {
        when (name) {
            "lookup" -> return mapOf("known" to (byLogin(b.s("login")) != null))
            "create" -> {
                val login = b["login"] as? String
                if (login != null && byLogin(login) != null) throw No(409, "login_taken")
                val home = Home().also(homes::add)
                if (login != null) home.logins[login] = Login(b["label"] as? String, b["wrapped"] as? String)
                return mapOf("device" to home.enter(b.s("secret"), b["name"] as? String))
            }
            "enter" -> {
                val home = byLogin(b.s("login")) ?: throw No(404, "login_unknown")
                val wrapped = home.logins.getValue(b.s("login")).wrapped ?: throw No(409, "not_open")
                return mapOf("device" to home.enter(b.s("secret"), null), "wrapped" to wrapped)
            }
            "recover" -> {
                val home = homes.find { it.recovery?.first == b.s("recovery") } ?: throw No(404, "recovery_unknown")
                return mapOf("device" to home.enter(b.s("secret"), null), "wrapped" to home.recovery!!.second)
            }
        }
        val home = homes.find { h -> h.devices.values.any { "1." + it.id == b["device"] && it.secret == b["secret"] } } ?: throw No(401, "unknown_device")
        val me = home.devices.getValue(b.s("device").removePrefix("1."))
        return member(name, b, home, me)
    }

    private fun member(name: String, b: Map<*, *>, home: Home, me: Device): Map<String, Any?> {
        when (name) {
            "pull" -> {
                val after = b.s("after").ifEmpty { "0" }.toLong()
                val fresh = home.items.entries.filter { it.value.rev > after }.sortedBy { it.value.rev }
                // A whole save has one number, so a part ends where a number does.
                val upTo = fresh.getOrNull(PART - 1)?.value?.rev ?: Long.MAX_VALUE
                val part = fresh.filter { it.value.rev <= upTo }
                return mapOf(
                    "items" to part.map { mapOf("id" to it.key, "rev" to it.value.rev, "data" to it.value.data) },
                    "next" to "${part.lastOrNull()?.value?.rev ?: after}", "more" to (part.size < fresh.size),
                )
            }
            "push" -> {
                val rev = ++home.rev
                val saved = ArrayList<String>()
                val conflicts = ArrayList<Map<String, Any?>>()
                val items = (b["items"] as List<*>).map { it as Map<*, *> }
                if (items.size > 100 || items.distinctBy { it["id"] }.size != items.size) throw No(400, "bad_request")
                for (i in items) {
                    val had = home.items[i.s("id")]
                    if ((had?.rev ?: 0L) == (i["base"] as Double).toLong()) { home.items[i.s("id")] = Item(rev, i.s("data")); saved += i.s("id") }
                    else conflicts += mapOf("id" to i["id"], "rev" to (had?.rev ?: 0L), "data" to had?.data)
                }
                return mapOf("rev" to rev, "saved" to saved, "conflicts" to conflicts)
            }
            "setRecovery" -> home.recovery = b.s("recovery") to b.s("wrapped")
            "household" -> return mapOf(
                "devices" to home.devices.values.map { mapOf("id" to it.id, "name" to it.name, "created" to 0, "used" to 0, "me" to (it === me)) },
                "logins" to home.logins.map { mapOf("login" to it.key, "label" to it.value.label) }, "recovery" to (home.recovery != null),
            )
            "removeDevice" -> { home.devices -= b.s("id"); if (home.devices.isEmpty()) homes -= home }
            "rename" -> me.name = b.s("name")
            "link" -> byLogin(b.s("login")).let { if (it != null && it !== home) throw No(409, "login_taken"); home.logins[b.s("login")] = Login(b["label"] as? String, b["wrapped"] as? String) }
            "live" -> return mapOf("ticket" to if (home.devices.size < 2) null else UUID.randomUUID().toString().also { tickets[it] = home to me.id })
            "unlink" -> home.logins -= b.s("login")
            "erase" -> homes -= home
            else -> throw No(404, "unknown_call")
        }
        return emptyMap()
    }

    private companion object { const val PART = 500 }
}
