package nl.boschtv.tv

import nl.boschtv.tv.data.db.ProgressEntity
import nl.boschtv.tv.data.inProgress
import nl.boschtv.tv.data.mayHaveMore
import nl.boschtv.tv.data.putBackRows
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class MarkSeasonsTest {
    private val length = 2_400_000L
    private val day = 86_400_000L
    private fun row(season: Int, number: Int, part: Double, at: Long, finished: Boolean = false) =
        ProgressEntity(1, "e:a:$season:$number", "a", season, number, null, null, null, null, (length * part).toLong(), length, finished, at)

    /** What is stored after [changes] were saved over [rows]. */
    private fun saved(rows: List<ProgressEntity>, changes: List<ProgressEntity>) =
        (rows.associateBy { it.contentId } + changes.associateBy { it.contentId }).values.toList()

    @Test fun nothingOfItWatchedIsNothingToGoOnWith() {
        assertNull(inProgress(listOf(row(1, 1, 0.0, 10), row(1, 2, 0.0, 20))))
        assertEquals(2, inProgress(listOf(row(1, 1, 1.0, 10, true), row(1, 2, 0.0, 20)))?.number)
    }

    @Test fun takenBackItIsAsBefore() {
        val before = listOf(row(1, 1, 1.0, 10, true), row(1, 2, 0.4, 20))
        // Season 1 ticked off: the second and third episode are seen, and season 2 was put ready.
        val now = listOf(row(1, 1, 1.0, 10, true), row(1, 2, 1.0, 500, true), row(1, 3, 1.0, 500, true), row(2, 1, 0.0, 510))
        val changes = putBackRows(now, before, setOf("e:a:1:1", "e:a:1:2", "e:a:1:3"))
        // What did not change is not saved, and other devices hear of the rest as something newer.
        assertEquals(setOf("e:a:1:2", "e:a:1:3", "e:a:2:1"), changes.map { it.contentId }.toSet())
        assertTrue(changes.filter { it.season == 1 }.all { it.changedAt > 500 && it.markedAt > 500 })
        val current = inProgress(saved(now, changes))
        assertEquals(1 to 2, current?.season to current?.number)
        assertEquals((length * 0.4).toLong(), current?.positionMs)
        assertEquals(20L, current?.updatedAt)
    }

    @Test fun takenBackFromAShowNeverWatchedLeavesNothing() {
        val now = listOf(row(1, 1, 1.0, 500, true), row(1, 2, 1.0, 500, true), row(2, 1, 0.0, 510))
        val after = saved(now, putBackRows(now, emptyList(), setOf("e:a:1:1", "e:a:1:2")))
        assertNull(inProgress(after))
        assertTrue(after.all { !it.finished && it.positionMs == 0L && it.updatedAt == 0L })
    }

    @Test fun aShowFromLongAgoIsAskedForAgainWhenSomethingCameIn() {
        val asked = 1_000 * day
        assertTrue(mayHaveMore((asked + day) / 1000, asked, asked + 2 * day))
        assertFalse(mayHaveMore((asked - day) / 1000, asked, asked + 30 * day))
        // The provider does not say: once a week.
        assertFalse(mayHaveMore(0, asked, asked + 3 * day))
        assertTrue(mayHaveMore(0, asked, asked + 8 * day))
    }
}
