package nl.boschtv.tv.household

import nl.boschtv.tv.core.JsonObj
import nl.boschtv.tv.core.asObj
import nl.boschtv.tv.data.household.*
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.io.File

/** The examples of contracts/sync/format.json, made by the TypeScript apps' code. */
class FormatTest {
    private val root = parseJson(File("../contracts/sync/format.json").readText()).asObj()!!
    private val lock = root.obj("household")!!.bytes("lock")
    private val ids = root.obj("household")!!.bytes("ids")

    @Test fun `the keys of a household`() {
        val keys = HouseholdKeys(root.obj("household")!!.bytes("key"))
        assertArrayEquals(lock, keys.lock)
        assertArrayEquals(ids, keys.ids)
    }

    @Test fun `what a login gives`() {
        val all = root.list("logins").map { it.asObj()!! }
        val key = root.obj("household")!!.bytes("key")
        assertEquals(3, all.size)
        for (l in all) {
            val made = loginKeys(l.raw("host"), l.raw("user"), l.raw("pass"))
            assertEquals(l.raw("code"), made.code)
            assertArrayEquals(l.bytes("key"), made.key)
            assertArrayEquals(key, unwrapLogin(made.key, l.bytes("wrapped")))
            assertArrayEquals(l.bytes("wrapped"), wrapForLogin(made.key, key, l.bytes("wrapped").copyOf(12)))
            assertNull("another login", unwrapLogin(ByteArray(32), l.bytes("wrapped")))
        }
    }

    @Test fun `the recovery code`() {
        val r = root.obj("recovery")!!
        assertEquals(r.raw("code"), cleanCode(r.raw("typed")))
        val made = Recovery(r.raw("typed"))
        assertEquals(r.raw("id"), made.id)
        assertArrayEquals(r.bytes("key"), made.key)
        assertArrayEquals(root.obj("household")!!.bytes("key"), open(made.key, r.bytes("wrapped"), "recovery"))
        assertEquals(24, newRecoveryCode().length)
        assertEquals("ABCD-EFGH-JK", showCode("ABCDEFGHJK"))
    }

    @Test fun `names`() {
        val l = root.obj("label")!!
        assertEquals(l.raw("text"), open(lock, l.bytes("sealed"), "label")!!.decodeToString())
    }

    @Test fun `items`() {
        val all = root.list("items").map { it.asObj()!! }
        assertEquals(6, all.size)
        for (e in all) {
            val item = item(e.obj("item")!!)
            val id = e.raw("id")
            assertEquals(id, idOf(ids, item))
            assertEquals(Opened.Is(item), decode(lock, id, e.bytes("data")))
            val mine = encode(lock, id, item)
            assertEquals(Opened.Is(item), decode(lock, id, mine))
            assertEquals("another item's", Opened.Damaged, decode(lock, "x$id", mine))
            mine[mine.size / 2] = (mine[mine.size / 2] + 1).toByte()
            assertEquals("changed", Opened.Damaged, decode(lock, id, mine))
            mine[0] = (READS + 1).toByte()
            assertEquals(Opened.Newer, decode(lock, id, mine))
        }
        assertEquals(Opened.Damaged, decode(lock, "", ByteArray(0)))
        assertEquals(Opened.Damaged, decode(lock, "", byteArrayOf(1, 2, 3)))
    }

    @Test fun `merging`() {
        val all = root.list("merges").map { it.asObj()!! }
        assertEquals(160, all.size)
        for (e in all) {
            val a = item(e.obj("a")!!)
            val b = item(e.obj("b")!!)
            val merged = item(e.obj("merged")!!)
            assertEquals(merged, merge(a, b))
            assertEquals(packed(merged), packed(merge(a, b)))
            assertEquals(merged, merge(merged, b))
        }
    }

    @Test fun `text as a browser writes it`() {
        assertEquals("[\"a\\\"\\\\\\n\\u0001/é😀\\ud83d\",null,true,12]", json(listOf("a\"\\\n\u0001/é😀\ud83d", null, true, 12L)))
        assertEquals("{\"b\":1,\"a\":[]}", json(linkedMapOf("b" to 1, "a" to emptyList<Any>())))
        assertNull(fromBase64("a"))
        assertNull(fromBase64("ab=="))
        for (n in 0..70) random(n).let { assertArrayEquals(it, fromBase64(toBase64(it))) }
    }

    private fun JsonObj.raw(key: String) = map[key] as String
    private fun JsonObj.bytes(key: String) = fromBase64(raw(key))!!
    private fun JsonObj.mark(key: String) = obj(key)?.let { Mark(it.int("value")!!, it.long("changed")!!) }

    private fun item(o: JsonObj): Item = when (o.raw("kind")) {
        "profile" -> ProfileItem(
            o.raw("profile"), o.raw("name"), o.raw("avatar"), o.int("color")!!, o.bool("kids"), o.long("createdAt")!!,
            o.long("changed")!!, o.bool("deleted"), o.long("cleared")!!, o.int("place")!!, o.long("placed")!!,
        )
        "channels" -> ChannelsItem(
            o.raw("profile"),
            o.list("channels").map { it.asObj()!! }.map { Channel(it.raw("channel"), it.map["epgId"] as String?, it.bool("on"), it.long("at")!!, it.long("changed")!!) },
        )
        "watched" -> WatchedItem(
            o.raw("profile"), o.int("month")!!,
            o.list("sittings").map { it.asObj()!! }.map { Sitting(it.raw("key"), it.long("start")!!, it.long("minutes")!!, it.int("done")!!) },
        )
        else -> TitleItem(
            o.raw("profile"), o.raw("key"), o.raw("name"), o.int("year"), o.long("tmdb"),
            o.list("seen").map { it.asObj()!! }.map {
                Seen(it.int("season")!!, it.int("number")!!, it.long("positionMs")!!, it.long("durationMs")!!, it.bool("finished"), it.long("at")!!, it.long("changed")!!, it.long("marked")!!)
            },
            o.mark("list"), o.mark("thumb"), o.long("hidden")!!, o.long("cleared")!!,
        )
    }
}
