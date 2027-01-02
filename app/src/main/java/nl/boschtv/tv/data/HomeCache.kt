package nl.boschtv.tv.data

import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import nl.boschtv.tv.core.Service
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * The home rows as they were last shown, per subscription, profile and page, so the app opens on them at
 * once while the fresh ones are worked out (on a slow TV box that takes a moment). Only what a tile shows
 * is kept; a stored file that cannot be read is simply ignored. Not in the cache folder: Android empties
 * that when a TV box is short of storage, and then every page had to be worked out again.
 */
class HomeCache(context: Context) {
    private val dir = File(context.noBackupFilesDir, "home")

    init { runCatching { File(context.cacheDir, "home").takeIf { it.exists() && !dir.exists() }?.renameTo(dir) } }   // where they were kept before

    private fun file(name: String) = File(dir, "$name.json")

    suspend fun load(name: String): List<HomeRow>? = withContext(Dispatchers.IO) {
        runCatching {
            val f = file(name)
            if (!f.exists()) return@runCatching null
            val rows = JSONArray(f.readText())
            List(rows.length()) { i -> row(rows.getJSONObject(i)) }
        }.getOrNull()
    }

    suspend fun save(name: String, rows: List<HomeRow>) = withContext(Dispatchers.IO) {
        runCatching {
            dir.mkdirs()
            val out = JSONArray()
            rows.forEach { out.put(json(it)) }
            val tmp = File(dir, "$name.tmp")
            tmp.writeText(out.toString())
            tmp.renameTo(file(name))
        }
    }

    /** Whether [name] was kept less than [ageMs] ago. */
    suspend fun kept(name: String, ageMs: Long, now: Long = System.currentTimeMillis()): Boolean = withContext(Dispatchers.IO) {
        now - file(name).lastModified() in 0 until ageMs
    }

    /** Forgets every page: their titles are in another language. */
    suspend fun clear() = withContext(Dispatchers.IO) {
        dir.listFiles()?.forEach { it.delete() }
        Unit
    }

    /** Forgets the pages of [subscription]: another provider has other titles. */
    suspend fun forget(subscription: Int) = withContext(Dispatchers.IO) {
        dir.listFiles { f -> f.name.startsWith("s$subscription-") }?.forEach { it.delete() }
        Unit
    }

    private fun json(r: HomeRow) = JSONObject().apply {
        put("id", r.id); put("title", r.title); put("style", r.style.name); r.note?.let { put("note", it) }; if (r.start > 0) put("start", r.start)
        put("services", JSONArray(r.services.map { it.name }))
        put("cards", JSONArray().apply { r.cards.forEach { put(json(it)) } })
    }

    private fun json(c: Card) = JSONObject().apply {
        put("key", c.key); put("kind", c.kind); put("title", c.title); c.year?.let { put("year", it) }
        c.poster?.let { put("poster", it) }; c.backdrop?.let { put("backdrop", it) }
        put("rating", c.rating); put("genres", c.genres); put("services", c.services); put("flags", c.flags)
        put("lang", c.lang); put("addedTs", c.addedTs); c.plot?.let { put("plot", it) }
        c.progress?.let { put("progress", it.toDouble()) }; c.label?.let { put("label", it) }
        c.wideImage?.let { put("wideImage", it) }; c.logo?.let { put("logo", it) }
        c.soon?.let { put("soon", JSONObject().put("day", it.day).put("code", it.code).put("name", it.name)) }
    }

    private fun row(o: JSONObject): HomeRow {
        val services = o.getJSONArray("services").let { a -> List(a.length()) { a.getString(it) } }
            .mapNotNull { n -> Service.entries.firstOrNull { it.name == n } }
        val cards = o.getJSONArray("cards").let { a -> List(a.length()) { card(a.getJSONObject(it)) } }
        return HomeRow(o.getString("id"), o.getString("title"), cards, RowStyle.valueOf(o.getString("style")), services, note = o.optString("note").ifEmpty { null }, start = o.optInt("start").coerceIn(0, (cards.size - 1).coerceAtLeast(0)))
    }

    private fun card(o: JSONObject) = Card(
        key = o.getString("key"), kind = o.getInt("kind"), title = o.getString("title"),
        year = if (o.has("year")) o.getInt("year") else null, poster = o.optString("poster").ifEmpty { null },
        backdrop = o.optString("backdrop").ifEmpty { null }, rating = o.getDouble("rating"), genres = o.getLong("genres"),
        services = o.getLong("services"), flags = o.getInt("flags"), lang = o.getInt("lang"), addedTs = o.getLong("addedTs"),
        plot = o.optString("plot").ifEmpty { null }, progress = if (o.has("progress")) o.getDouble("progress").toFloat() else null,
        label = o.optString("label").ifEmpty { null }, wideImage = o.optString("wideImage").ifEmpty { null },
        logo = if (o.has("logo")) o.getString("logo") else null,
        soon = o.optJSONObject("soon")?.let { Soon(it.getLong("day"), it.getString("code"), it.getString("name")) },
    )
}
