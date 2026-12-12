package nl.boschtv.tv

import nl.boschtv.tv.core.JsonObj
import nl.boschtv.tv.core.SubCandidate
import nl.boschtv.tv.core.SubtitleCues
import nl.boschtv.tv.core.SubtitlePick
import nl.boschtv.tv.data.OnlineSubtitles
import nl.boschtv.tv.data.SubtitleWanted
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class OnlineSubtitlesTest {
    private val srt = "\uFEFF1\r\n00:00:01,000 --> 00:00:03,500\r\n<i>Hallo</i> daar\r\n{\\an8}<font color=\"#fff\">tweede</font> regel\r\n\r\n" +
        "2\r\n00:00:05,000 --> 00:00:06,000\r\nNog een\r\n\r\nkapot blok zonder tijd\r\n\r\n" +
        "3\r\n00:00:05,500 --> 00:00:07,000\r\nOverlapt\r\n"

    @Test fun readsSrtKeepingOnlySimpleStyles() {
        val c = SubtitleCues.parseSrt(srt)
        assertEquals(3, c.cues.size)
        assertEquals("<i>Hallo</i> daar\ntweede regel", c.cues[0].text)
        assertEquals(1000L, c.cues[0].startMs)
        assertEquals(3500L, c.cues[0].endMs)
    }

    @Test fun findsTheLinesOnScreen() {
        val c = SubtitleCues.parseSrt(srt)
        assertTrue(c.at(500).isEmpty())
        assertEquals("Nog een", c.at(5200).single().text)
        assertEquals(listOf("Nog een", "Overlapt"), c.at(5800).map { it.text })
        assertEquals("Overlapt", c.at(6500).single().text)
        assertTrue(c.at(9000).isEmpty())
    }

    @Test fun timingShiftsAndStretches() {
        val c = SubtitleCues.parseSrt(srt)
        // Two seconds later: the first line now shows from 3 s.
        assertTrue(c.at(2500, offsetMs = 2000).isEmpty())
        assertEquals("Nog een", c.at(7200, offsetMs = 2000).single().text)
        // Made for a 25 fps copy, played at film speed: everything a little later.
        val s = SubtitleCues.scale(25.0, 23.976)
        assertEquals(25.0 / 24.0, s, 1e-9)
        assertTrue(c.at(5100, scale = s).isEmpty())    // 5100 / 1.0417 = 4896 ms: before "Nog een"
        assertEquals(1.0, SubtitleCues.scale(23.976, 24.0), 0.0)
        assertEquals(1.0, SubtitleCues.scale(null, 25.0), 0.0)
    }

    private fun cand(id: Long, fps: Double?, downloads: Int, trusted: Boolean = false, release: String = "", machine: Boolean = false) =
        SubCandidate(id, "nl", release, fps, downloads, trusted, machine = machine)

    @Test fun picksAPopularMatchAtTheRightSpeed() {
        val all = listOf(
            cand(1, 25.0, 5000),                                  // popular, but drifts on this file
            cand(2, 23.976, 900, release = "Film.2160p.WEB-DL"),
            cand(3, 23.976, 40),
            cand(4, 23.976, 99999, machine = true),               // machine-made: never
        )
        assertEquals(2L, SubtitlePick.best(all, 23.976, "4K")?.fileId)
        assertEquals(2L, SubtitlePick.good(all, 23.976, "4K")?.fileId)
    }

    @Test fun aSharperFileOnlyKeepsSubtitlesItCanTrust() {
        // Little used and not from a trusted uploader: fine when there is nothing else, not to keep 4K.
        val few = listOf(cand(3, 23.976, 12))
        assertEquals(3L, SubtitlePick.best(few, 23.976, "4K")?.fileId)
        assertNull(SubtitlePick.good(few, 23.976, "4K"))
        // Trusted, but made for another speed: lines would drift.
        assertNull(SubtitlePick.good(listOf(cand(5, 25.0, 0, trusted = true)), 23.976, "4K"))
        assertEquals(6L, SubtitlePick.good(listOf(cand(6, 23.976, 0, trusted = true)), 23.976, "4K")?.fileId)
    }

    @Test fun searchAddressIsSortedAndLowerCase() {
        val film = OnlineSubtitles.searchUrl(SubtitleWanted("m:t27205", "27205", false, "Inception", 2010, language = "nl"))
        assertEquals("https://api.opensubtitles.com/api/v1/subtitles?languages=nl&tmdb_id=27205", film.toString())
        val ep = OnlineSubtitles.searchUrl(SubtitleWanted("s:t1396:1:1", "1396", true, "Breaking Bad", 2008, 1, 1, "nl"))
        assertEquals("https://api.opensubtitles.com/api/v1/subtitles?episode_number=1&languages=nl&parent_tmdb_id=1396&season_number=1", ep.toString())
        val byName = OnlineSubtitles.searchUrl(SubtitleWanted("m:n:x:2001", null, false, "Some Film", 2001, language = "pt"))
        assertEquals("https://api.opensubtitles.com/api/v1/subtitles?languages=pt-pt&query=some%20film&year=2001", byName.toString())
    }

    @Test fun readsTheSearchAnswer() {
        val json = JsonObj(mapOf("data" to listOf(mapOf("attributes" to mapOf(
            "language" to "nl", "release" to "Inception.2010.2160p", "fps" to 23.976, "download_count" to 5234.0,
            "from_trusted" to true, "hearing_impaired" to false, "machine_translated" to false, "ai_translated" to false,
            "files" to listOf(mapOf("file_id" to 8494475.0)),
        )), mapOf("attributes" to mapOf("files" to emptyList<Any>())))))
        val c = OnlineSubtitles.candidates(json).single()
        assertEquals(8494475L, c.fileId)
        assertEquals(5234, c.downloads)
        assertTrue(c.trusted)
        assertEquals(23.976, c.fps!!, 0.0)
    }

    @Test fun loginBodyEscapesThePassword() {
        assertEquals("""{"username":"floris","password":"a\"b\\c"}""", OnlineSubtitles.loginJson("floris", "a\"b\\c"))
    }

    @Test fun phonePageTextIsEscaped() {
        assertEquals("&lt;b&gt; &amp; &quot;x&quot;", nl.boschtv.tv.setup.esc("<b> & \"x\""))
    }
}
