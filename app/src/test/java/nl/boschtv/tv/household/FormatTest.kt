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

    @Test fun `the code of a login`() {
        val all = root.list("logins").map { it.asObj()!! }
        assertEquals(3, all.size)
        for (l in all) assertEquals(l.raw("code"), loginCode(l.raw("host"), l.raw("user"), l.raw("pass")))
    }

    @Test fun `joining`() {
        val join = root.obj("join")!!
        val new = keyPair(join.obj("newTv")!!.bytes("secret"))
        val old = keyPair(join.obj("oldTv")!!.bytes("secret"))
        assertArrayEquals(join.obj("newTv")!!.bytes("public"), new.publicKey)
        assertArrayEquals(join.obj("oldTv")!!.bytes("public"), old.publicKey)
        assertEquals(join.raw("code"), joinCode(new.publicKey))
        val key = root.obj("household")!!.bytes("key")
        assertArrayEquals(key, unwrapJoin(join.bytes("wrapped"), old.publicKey, new))
        val nonce = join.bytes("wrapped").copyOf(12)
        assertArrayEquals(join.bytes("wrapped"), wrapForJoin(key, new.publicKey, old, nonce).wrapped)
        assertNull("another device", unwrapJoin(join.bytes("wrapped"), old.publicKey, keyPair()))
        assertNull("a made-up public key", unwrapJoin(join.bytes("wrapped"), ByteArray(32), new))
        assertNull("too short", unwrapJoin(join.bytes("wrapped"), ByteArray(3), new))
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
        assertEquals(4, all.size)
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
            mine[0] = 2
            assertEquals(Opened.Newer, decode(lock, id, mine))
        }
        assertEquals(Opened.Damaged, decode(lock, "", ByteArray(0)))
        assertEquals(Opened.Damaged, decode(lock, "", byteArrayOf(1, 2, 3)))
    }

    @Test fun `merging`() {
        val all = root.list("merges").map { it.asObj()!! }
        assertEquals(120, all.size)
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
            o.long("changed")!!, o.bool("deleted"), o.long("cleared")!!,
        )
        "channels" -> ChannelsItem(
            o.raw("profile"),
            o.list("channels").map { it.asObj()!! }.map { Channel(it.raw("channel"), it.map["epgId"] as String?, it.bool("on"), it.long("at")!!, it.long("changed")!!) },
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
