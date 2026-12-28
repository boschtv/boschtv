package nl.boschtv.tv.data.household

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.util.concurrent.TimeUnit

/** The server said no; [code] is its own word for why ("slow_down", "login_taken"). */
class Refused(val code: String, val status: Int) : Exception(code)

/** What a device shows who it is with. */
interface Member {
    val device: String
    val secret: String
}

class ServerItem(val id: String, val rev: Long, val data: String?)
class Pulled(val items: List<ServerItem>, val next: String, val more: Boolean)
class Offered(val id: String, val base: Long, val data: String)
class Pushed(val rev: Long, val saved: List<String>, val conflicts: List<ServerItem>)
class Waiting(val join: String, val name: String, val publicKey: String)
class JoinState(val state: String, val device: String?, val publicKey: String?, val wrapped: String?)
class Recovered(val device: String, val wrapped: String)

/** [name]: locked. */
class ListedDevice(val id: String, val name: String?, val used: Long, val me: Boolean)
class ListedLogin(val login: String, val label: String?)
class Overview(val devices: List<ListedDevice>, val logins: List<ListedLogin>, val recovery: Boolean)

/** The way to the server: a status and a text for an address and a text. Throws when there is no connection. */
fun interface Line {
    suspend fun post(url: String, body: String): Pair<Int, String>
}

fun lineOver(http: OkHttpClient): Line {
    // The app's own client is patient enough for a film list; this one is not.
    val quick = http.newBuilder().callTimeout(20, TimeUnit.SECONDS).build()
    val plain = "text/plain".toMediaType()
    return Line { url, body ->
        withContext(Dispatchers.IO) {
            quick.newCall(Request.Builder().url(url).post(body.toByteArray().toRequestBody(plain)).build()).execute().use { it.code to it.body.string() }
        }
    }
}

/**
 * The calls of the sync server (sync/README.md). Nothing here knows what is in the items it sends and gets.
 * [appKey]: comes with the build, and shows the server that it is this app that calls.
 */
class HouseholdApi(private val line: Line, url: String, private val appKey: String) {
    private val base = url.trimEnd('/')

    /** Called with the server's time on every answer that says it. */
    var onTime: (Long) -> Unit = {}

    val available get() = base.isNotEmpty()

    /** Everything in the body: no key ends up in an address or a log. */
    private suspend fun call(name: String, vararg fields: Pair<String, Any?>): Map<*, *> {
        val body = LinkedHashMap<String, Any?>()
        for ((k, v) in fields) if (v != null) body[k] = v
        body["app"] = appKey
        val (status, text) = line.post("$base/v1/$name", json(body))
        val answer = runCatching { parseJson(text) }.getOrNull() as? Map<*, *>
        if (status !in 200..299) throw Refused(answer?.get("error") as? String ?: "unknown", status)
        if (answer == null) throw Refused("bad_answer", 200)
        (answer["now"] as? Double)?.let { onTime(it.toLong()) }
        return answer
    }

    private suspend fun call(m: Member, name: String, vararg fields: Pair<String, Any?>) = call(name, "device" to m.device, "secret" to m.secret, *fields)

    // ---- Not in a household yet

    suspend fun lookup(login: String): Boolean = call("lookup", "login" to login)["known"] == true

    /** The new device. */
    suspend fun create(secret: String, name: String, login: String?, label: String?): String =
        call("create", "secret" to secret, "name" to name, "login" to login, "label" to label).text("device")

    /** What the question is called from now on. */
    suspend fun join(publicKey: String, code: String, secret: String, name: String, login: String?): String =
        call("join", "publicKey" to publicKey, "code" to code, "secret" to secret, "name" to name, "login" to login).text("join")

    suspend fun joinState(join: String, secret: String): JoinState = call("joinState", "join" to join, "secret" to secret).let {
        JoinState(it.text("state"), it["device"] as? String, it["publicKey"] as? String, it["wrapped"] as? String)
    }

    suspend fun cancelJoin(join: String, secret: String) { call("cancelJoin", "join" to join, "secret" to secret) }

    suspend fun recover(recovery: String, secret: String): Recovered =
        call("recover", "recovery" to recovery, "secret" to secret).let { Recovered(it.text("device"), it.text("wrapped")) }

    // ---- In one

    suspend fun pull(m: Member, after: String): Pulled = call(m, "pull", "after" to after).let {
        Pulled(it.list("items").map(::item), it.text("next"), it["more"] == true)
    }

    suspend fun push(m: Member, items: List<Offered>): Pushed =
        call(m, "push", "items" to items.map { mapOf("id" to it.id, "base" to it.base, "data" to it.data) }).let { r ->
            Pushed(r.long("rev"), (r["saved"] as? List<*>).orEmpty().map { it as String }, r.list("conflicts").map(::item))
        }

    suspend fun joins(m: Member, code: String?): List<Waiting> =
        call(m, "joins", "code" to code).list("joins").map { Waiting(it.text("join"), it.text("name"), it.text("publicKey")) }

    suspend fun approve(m: Member, join: String, publicKey: String, wrapped: String, name: String) {
        call(m, "approve", "join" to join, "publicKey" to publicKey, "wrapped" to wrapped, "name" to name)
    }

    suspend fun refuse(m: Member, join: String) { call(m, "refuse", "join" to join) }
    suspend fun setRecovery(m: Member, recovery: String, wrapped: String) { call(m, "setRecovery", "recovery" to recovery, "wrapped" to wrapped) }

    suspend fun household(m: Member): Overview = call(m, "household").let { r ->
        Overview(
            r.list("devices").map { ListedDevice(it.text("id"), it["name"] as? String, it.long("used"), it["me"] == true) },
            r.list("logins").map { ListedLogin(it.text("login"), it["label"] as? String) }, r["recovery"] == true,
        )
    }

    /** A way into the household's room, for once; null when there is no other device. */
    suspend fun live(m: Member): String? = call(m, "live")["ticket"] as? String

    /** Where the room of [ticket] is. */
    fun liveAddress(ticket: String) = "${base.replaceFirst("http", "ws")}/v1/live/$ticket"

    suspend fun rename(m: Member, name: String) { call(m, "rename", "name" to name) }
    suspend fun removeDevice(m: Member, id: String) { call(m, "removeDevice", "id" to id) }
    suspend fun link(m: Member, login: String, label: String) { call(m, "link", "login" to login, "label" to label) }
    suspend fun unlink(m: Member, login: String) { call(m, "unlink", "login" to login) }
    suspend fun erase(m: Member) { call(m, "erase") }

    private fun item(o: Map<*, *>) = ServerItem(o.text("id"), o.long("rev"), o["data"] as? String)
    private fun Map<*, *>.text(name: String): String = this[name] as? String ?: throw Refused("bad_answer", 200)
    private fun Map<*, *>.long(name: String): Long = (this[name] as? Double)?.toLong() ?: throw Refused("bad_answer", 200)
    private fun Map<*, *>.list(name: String): List<Map<*, *>> = (this[name] as? List<*>).orEmpty().map { it as? Map<*, *> ?: throw Refused("bad_answer", 200) }
}
