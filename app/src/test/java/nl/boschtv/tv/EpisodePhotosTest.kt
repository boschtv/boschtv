package nl.boschtv.tv

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import nl.boschtv.tv.data.EpisodePhotos
import nl.boschtv.tv.data.db.EpisodeEntity
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.util.Collections

class EpisodePhotosTest {
    private fun ep(n: Int, image: String? = "http://dead/$n.jpg", key: String = "s:t1") =
        EpisodeEntity(id = "$key/$n", titleKey = key, season = 1, number = n, name = "E$n", container = null, durationSecs = 0, image = image, plot = null)

    private val asked = Collections.synchronizedList(ArrayList<List<EpisodeEntity>>())
    private val stored = Collections.synchronizedList(ArrayList<EpisodeEntity>())

    private fun photos(answer: (EpisodeEntity) -> String?) = EpisodePhotos(CoroutineScope(Dispatchers.Default),
        { eps -> asked += eps; eps.map { it.copy(image = answer(it)) } }, { stored += it }, waitMs = 30)

    private suspend fun until(done: () -> Boolean) = withTimeout(5_000) { while (!done()) delay(5) }

    @Test
    fun `a photo that does not load is replaced, a row in one go`() = runBlocking {
        val p = photos { if (it.number == 3) null else "tmdb/${it.number}" }
        val row = (1..3).map { ep(it) }
        row.forEach(p::missing)
        row.forEach(p::missing)
        // At once: no longer the dead one.
        assertNull(EpisodePhotos.of(row[0], p.instead.value))
        until { stored.size == 2 }
        assertEquals(listOf(listOf<String?>(null, null, null)), asked.map { l -> l.map { it.image } })
        assertEquals(listOf("tmdb/1", "tmdb/2", null), row.map { EpisodePhotos.of(it, p.instead.value) })
        assertEquals(listOf("tmdb/1", "tmdb/2"), stored.map { it.image })
        // The provider's list, read again: the dead links count as no photo.
        assertEquals(listOf(null, "http://fine/9.jpg"), p.without(listOf(ep(1), ep(9, "http://fine/9.jpg"))).map { it.image })
    }

    @Test
    fun `without an answer the series picture stays, and the next one is still looked up`() = runBlocking {
        val p = photos { if (it.titleKey == "s:t1") error("TMDB is down") else "tmdb/${it.number}" }
        p.missing(ep(1))
        until { asked.size == 1 }
        assertNull(EpisodePhotos.of(ep(1), p.instead.value))
        p.missing(ep(2, key = "s:t2"))
        until { stored.size == 1 }
        // No photo to begin with, or a blank one: nothing to look up here.
        p.missing(ep(4, null)); p.missing(ep(5, ""))
        assertNull(EpisodePhotos.of(ep(5, ""), p.instead.value))
        delay(80)
        assertEquals(2, asked.size)
    }
}
