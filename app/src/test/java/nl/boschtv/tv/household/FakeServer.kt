package nl.boschtv.tv.household

import nl.boschtv.tv.data.household.json
import nl.boschtv.tv.data.household.parseJson
import java.util.UUID

/** The sync server (sync/src) as far as a device notices, in memory: the same calls, answers and refusals. */
class FakeServer(private val appKey: String) {
    private class No(val status: Int, val code: String) : Exception(code)
    private class Item(val rev: Long, val data: String)
    private class Device(val id: String, val secret: String, var name: String?)
    private class Join(val id: String, val secret: String, val home: Home?, val name: String, val publicKey: String, val code: String) {
        var state = "waiting"
        var device: String? = null
        var theirs: String? = null
        var wrapped: String? = null
    }

    private class Home {
        var rev = 0L
        val items = LinkedHashMap<String, Item>()
        val devices = LinkedHashMap<String, Device>()
        val logins = LinkedHashMap<String, String?>()
        var recovery: Pair<String, String>? = null
    }

    private val homes = ArrayList<Home>()
    private val joins = ArrayList<Join>()

    @Synchronized fun answer(name: String, body: String): Pair<Int, String> = try {
        val b = parseJson(body) as Map<*, *>
        if (b["app"] != appKey) throw No(403, "app_unknown")
        200 to json(call(name, b) + ("now" to System.currentTimeMillis()))
    } catch (e: No) {
        e.status to json(mapOf("error" to e.code, "now" to System.currentTimeMillis()))
    }

    private fun Map<*, *>.s(k: String) = this[k] as? String ?: throw No(400, "bad_request")
    private fun byLogin(login: String) = homes.find { login in it.logins }
    private fun Home.enter(secret: String, name: String?): String = "1." + UUID.randomUUID().toString().take(8).also { devices[it] = Device(it, secret, name) }

    private fun call(name: String, b: Map<*, *>): Map<String, Any?> {
        when (name) {
            "lookup" -> return mapOf("known" to (byLogin(b.s("login")) != null))
            "create" -> {
                val login = b["login"] as? String
                if (login != null && byLogin(login) != null) throw No(409, "login_taken")
                val home = Home().also(homes::add)
                if (login != null) home.logins[login] = b["label"] as? String
                return mapOf("device" to home.enter(b.s("secret"), b["name"] as? String))
            }
            "join" -> {
                val home = (b["login"] as? String)?.let { byLogin(it) ?: throw No(404, "login_unknown") }
                val j = Join(UUID.randomUUID().toString(), b.s("secret"), home, b.s("name"), b.s("publicKey"), b.s("code")).also(joins::add)
                return mapOf("join" to j.id, "expires" to 0)
            }
            "joinState", "cancelJoin" -> {
                val j = joins.find { it.id == b["join"] && it.secret == b["secret"] } ?: throw No(404, "join_unknown")
                if (name == "cancelJoin") { joins -= j; return emptyMap() }
                return mapOf("state" to j.state, "device" to j.device, "publicKey" to j.theirs, "wrapped" to j.wrapped).filterValues { it != null }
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
            "joins" -> {
                val code = b["code"] as? String
                val waiting = joins.filter { it.state == "waiting" && if (code != null) it.code == code else it.home === home }
                return mapOf("joins" to waiting.map { mapOf("join" to it.id, "code" to it.code, "name" to it.name, "publicKey" to it.publicKey, "expires" to 0) })
            }
            "approve", "refuse" -> {
                val j = joins.find { it.id == b["join"] && it.state == "waiting" } ?: throw No(404, "join_unknown")
                if (name == "refuse") { j.state = "refused"; return emptyMap() }
                j.theirs = b.s("publicKey"); j.wrapped = b.s("wrapped")
                j.device = home.enter(j.secret, b["name"] as? String)
                j.state = "approved"
            }
            "setRecovery" -> home.recovery = b.s("recovery") to b.s("wrapped")
            "household" -> return mapOf(
                "devices" to home.devices.values.map { mapOf("id" to it.id, "name" to it.name, "created" to 0, "used" to 0, "me" to (it === me)) },
                "logins" to home.logins.map { mapOf("login" to it.key, "label" to it.value) }, "recovery" to (home.recovery != null),
            )
            "removeDevice" -> { home.devices -= b.s("id"); if (home.devices.isEmpty()) homes -= home }
            "rename" -> me.name = b.s("name")
            "link" -> byLogin(b.s("login")).let { if (it != null && it !== home) throw No(409, "login_taken"); home.logins[b.s("login")] = b["label"] as? String }
            "unlink" -> home.logins -= b.s("login")
            "erase" -> homes -= home
            else -> throw No(404, "unknown_call")
        }
        return emptyMap()
    }

    private companion object { const val PART = 500 }
}
