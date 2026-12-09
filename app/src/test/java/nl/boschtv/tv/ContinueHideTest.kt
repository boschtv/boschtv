package nl.boschtv.tv

import nl.boschtv.tv.data.db.ProgressEntity
import nl.boschtv.tv.data.CONTINUE_MAX_AGE_MS
import nl.boschtv.tv.data.freshInContinue
import nl.boschtv.tv.data.shownInContinue
import org.junit.Assert.assertEquals
import org.junit.Test

class ContinueHideTest {
    private fun row(key: String, at: Long) = ProgressEntity(1, "e:$key:1:4", key, 1, 4, null, null, null, null, 600_000, 2_100_000, false, at)

    @Test fun hiddenTitleIsLeftOut() {
        assertEquals(listOf("b"), shownInContinue(listOf(row("a", 100), row("b", 100)), mapOf("a" to 200L)).map { it.titleKey })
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
}
