package nl.boschtv.tv

import nl.boschtv.tv.data.db.ProgressEntity
import nl.boschtv.tv.data.CONTINUE_MAX_AGE_MS
import nl.boschtv.tv.data.Card
import nl.boschtv.tv.data.HomeRow
import nl.boschtv.tv.data.freshInContinue
import nl.boschtv.tv.data.shownInContinue
import nl.boschtv.tv.data.withoutTaken
import org.junit.Assert.assertEquals
import org.junit.Assert.assertSame
import org.junit.Test

class ContinueHideTest {
    private fun row(key: String, at: Long) = ProgressEntity(1, "e:$key:1:4", key, 1, 4, null, null, null, null, 600_000, 2_100_000, false, at)

    @Test fun hiddenTitleIsLeftOut() {
        assertEquals(listOf("b"), shownInContinue(listOf(row("a", 100), row("b", 100)), mapOf("a" to 200L)).map { it.titleKey })
    }

    /** Home that is still on screen: the title goes at once, the row with its last title. */
    @Test fun takenOutOfTheRowsOnScreen() {
        fun card(key: String) = Card(key, 0, key, 2020, null, null, 7.0, 0, 0, 0, 0, 0, null)
        fun row(id: String, vararg keys: String) = HomeRow(id, id, keys.map(::card))
        val rows = listOf(row("continue", "a", "b"), row("popular", "a", "c"))
        fun show(taken: Set<String>) = withoutTaken(rows, taken).map { r -> r.id + ":" + r.cards.joinToString(",") { it.key } }
        assertEquals(listOf("continue:b", "popular:a,c"), show(setOf("a")))
        assertEquals(listOf("popular:a,c"), show(setOf("a", "b")))
        assertSame(rows, withoutTaken(rows, setOf("c")))
    }

    @Test fun watchingAgainBringsItBack() {
        assertEquals(listOf("a"), shownInContinue(listOf(row("a", 300)), mapOf("a" to 200L)).map { it.titleKey })
    }

    @Test fun nothingHiddenKeepsAll() {
        assertEquals(2, shownInContinue(listOf(row("a", 1), row("b", 2)), emptyMap()).size)
    }

    @Test fun untouchedForThreeMonthsIsLeftOut() {
        val now = 10 * CONTINUE_MAX_AGE_MS
        val rows = listOf(row("old", now - CONTINUE_MAX_AGE_MS - 1), row("recent", now - 3600_000))
        assertEquals(listOf("recent"), freshInContinue(rows, now).map { it.titleKey })
    }

    @Test fun aFilmShowsItsPictureOfNowAnEpisodeItsOwn() {
        fun card(backdrop: String?) = Card("k", 0, "k", 2020, null, backdrop, 7.0, 0, 0, 0, 0, 0, null)
        val film = ProgressEntity(1, "m:f", "f", null, null, null, "endgame", 5, "mkv", 100_000, 6_000_000, false, 5)
        assertEquals("doomsday", nl.boschtv.tv.data.wideOf(film, card("doomsday"), null))
        assertEquals("endgame", nl.boschtv.tv.data.wideOf(film, card(null), null))
        val episode = film.copy(season = 1, number = 2, image = "kept")
        assertEquals("still", nl.boschtv.tv.data.wideOf(episode, card("series"), "still"))
        assertEquals("kept", nl.boschtv.tv.data.wideOf(episode, card("series"), null))
    }
}
