package nl.boschtv.tv

import nl.boschtv.tv.data.Card
import nl.boschtv.tv.data.HomeRow
import nl.boschtv.tv.data.RowStyle
import nl.boschtv.tv.data.spreadOut
import org.junit.Assert.assertEquals
import org.junit.Test

class RowSpreadTest {
    private fun card(key: String) = Card(key, 1, key, 2024, null, null, 7.0, 0, 0, 0, 0, 0, null)
    private fun row(id: String, vararg keys: String, style: RowStyle = RowStyle.POSTER) = HomeRow(id, id, keys.map(::card), style)
    private fun HomeRow.keys() = cards.map { it.key }

    @Test fun titleInViewAboveMovesPastTheVisiblePart() {
        val rows = spreadOut(listOf(row("action", "a", "b", "c"), row("scifi", "a", "x", "y", "z")), inView = 2)
        assertEquals(listOf("x", "y", "a", "z"), rows[1].keys())
    }

    @Test fun titleStaysInEveryRowItBelongsTo() {
        val rows = spreadOut(listOf(row("action", "a", "b"), row("adventure", "a", "c"), row("scifi", "a", "d")), inView = 2)
        rows.forEach { assertEquals(true, "a" in it.keys()) }
        assertEquals(listOf("a", "b"), rows[0].keys())
        assertEquals(listOf("c", "a"), rows[1].keys())
        assertEquals(listOf("d", "a"), rows[2].keys())
    }

    @Test fun titleOnlyFurtherBackInAnEarlierRowDoesNotCount() {
        val rows = spreadOut(listOf(row("action", "b", "c", "a"), row("scifi", "a", "x")), inView = 2)
        assertEquals(listOf("a", "x"), rows[1].keys())
    }

    @Test fun rankedAndPersonalRowsKeepTheirOrder() {
        val rows = spreadOut(listOf(
            row("continue", "a", "b", style = RowStyle.WIDE),
            row("top10", "a", "c", style = RowStyle.TOP),
            row("mylist", "a", "d"),
            row("action", "a", "e"),
        ), inView = 2)
        assertEquals(listOf("a", "c"), rows[1].keys())
        assertEquals(listOf("a", "d"), rows[2].keys())
        assertEquals(listOf("e", "a"), rows[3].keys())
    }

    @Test fun rowsShownEarlyStayAsTheyAreWhenMoreCome() {
        val all = listOf(row("top", "a", "b", "c"), row("new", "a", "d", "e"), row("genre", "d", "a", "f", "g"), row("year", "f", "b", "h"))
        val whole = spreadOut(all, inView = 2)
        for (n in 1..all.size) assertEquals(whole.take(n).map { it.keys() }, spreadOut(all.take(n), inView = 2).map { it.keys() })
    }

    @Test fun filmSeriesKeepsItsOrderOfRelease() {
        val rows = spreadOut(listOf(row("action", "part1", "b"), row("col-10", "part1", "part2", "part3")), inView = 2)
        assertEquals(listOf("part1", "part2", "part3"), rows[1].keys())
    }
}
