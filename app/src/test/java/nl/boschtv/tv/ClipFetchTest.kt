package nl.boschtv.tv

import nl.boschtv.tv.player.ClipFetch
import nl.boschtv.tv.player.ClipTries
import nl.boschtv.tv.player.LiveSession
import okhttp3.HttpUrl.Companion.toHttpUrl
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ClipFetchTest {
    private val base = "http://cdn.example/timeshift/x/index.m3u8?token=t".toHttpUrl()

    private val minutes = """
        #EXTM3U
        #EXT-X-TARGETDURATION:60
        #EXTINF:60.0,
        piece_0.ts
        #EXTINF:60.0,
        piece_1.ts
        #EXTINF:60.0,
        /other/piece_2.ts
        #EXT-X-ENDLIST
    """.trimIndent()

    @Test fun `pieces carry their start and resolve against the list`() {
        val p = ClipFetch.pieces(base, minutes)
        assertEquals(3, p.size)
        assertEquals(listOf(0L, 60_000L, 120_000L), p.map { it.start })
        assertEquals("http://cdn.example/timeshift/x/piece_1.ts", p[1].url.toString())
        assertEquals("http://cdn.example/other/piece_2.ts", p[2].url.toString())
    }

    @Test fun `only the pieces around the moment`() {
        val p = ClipFetch.pieces(base, minutes)
        // A card 49 s into the first minute: 20 s before to 25 s after runs into the second piece.
        assertEquals(listOf(0L, 60_000L), ClipFetch.needed(p, 26_000, 76_000).map { it.start })
        assertEquals(listOf(60_000L), ClipFetch.needed(p, 61_000, 110_000).map { it.start })
    }

    @Test fun `a long piece is cut on whole TS packets`() {
        val size = 188L * 100_000   // ~18.8 MB for a minute
        val r = ClipFetch.cut(size, 60_000, 30_000, 60_000)
        assertEquals(0L, r.first % 188)
        assertEquals(size / 2 - (size / 2) % 188, r.first)
        assertEquals(size - 1, r.last)
    }

    @Test fun `a list of qualities leads to its first one`() {
        val master = "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=5000000\nhd/index.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=1000000\nsd/index.m3u8\n"
        assertEquals("http://cdn.example/timeshift/x/hd/index.m3u8", ClipFetch.variant(base, master).toString())
        assertNull(ClipFetch.variant(base, minutes))
    }

    private fun src(copy: Long) = LiveSession.ClipSource(copy, "http://p/$copy", 0, 45_000)

    @Test fun `a copy without its catch-up gives way to the next copy`() {
        val asked = ArrayList<Long>()
        val tries = ClipTries()
        assertTrue(tries.first(listOf(src(1), src(2))) { asked += it.copy; it.copy == 2L })
        assertEquals(listOf(1L, 2L), asked)
        // The next moment on the same channel does not ask the missing copy again.
        asked.clear()
        assertTrue(tries.first(listOf(src(1), src(2))) { asked += it.copy; it.copy == 2L })
        assertEquals(listOf(2L), asked)
        assertEquals(1, tries.misses)
    }

    @Test fun `after three misses the provider is not asked again`() {
        var asked = 0
        val tries = ClipTries()
        assertFalse(tries.first(listOf(src(1), src(2))) { asked++; false })
        assertFalse(tries.first(listOf(src(3), src(4))) { asked++; false })
        assertFalse(tries.first(listOf(src(5))) { asked++; true })
        assertEquals(3, asked)
    }
}
