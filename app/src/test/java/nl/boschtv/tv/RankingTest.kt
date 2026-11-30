package nl.boschtv.tv

import nl.boschtv.tv.core.Genre
import nl.boschtv.tv.data.alike
import nl.boschtv.tv.data.daypart
import nl.boschtv.tv.data.db.ProgressEntity
import nl.boschtv.tv.data.engagement
import nl.boschtv.tv.data.genreAffinity
import nl.boschtv.tv.data.genreBase
import nl.boschtv.tv.data.neighbours
import nl.boschtv.tv.data.quality
import nl.boschtv.tv.data.spread
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDateTime

class RankingTest {
    private val day = 86_400_000L
    private val now = 1_800_000_000_000L

    private fun film(fraction: Double, daysAgo: Int, finished: Boolean = false) =
        ProgressEntity(1, "m:1", "m:t1", null, null, null, null, null, null, (fraction * 6_000_000).toLong(), 6_000_000, finished, now - daysAgo * day)

    private fun episode(n: Int, daysAgo: Int, finished: Boolean = true, fraction: Double = 1.0) =
        ProgressEntity(1, "e:$n", "s:t1", 1, n, null, null, null, null, (fraction * 2_400_000).toLong(), 2_400_000, finished, now - daysAgo * day)

    // ---- how much a title was liked

    @Test fun finishedFilmCountsFully() = assertEquals(1f, engagement(listOf(film(1.0, 0, finished = true)), now), 0.01f)

    @Test fun filmBeingWatchedCountsForPart() {
        val w = engagement(listOf(film(0.4, 1)), now)
        assertTrue("positive, less than a finished film: $w", w > 0.3f && w < 0.6f)
    }

    @Test fun filmStoppedEarlyAndLeftCountsAgainst() = assertTrue(engagement(listOf(film(0.1, 30)), now) < 0f)

    @Test fun filmStartedYesterdayIsNotHeldAgainstIt() = assertTrue(engagement(listOf(film(0.1, 1)), now) > 0f)

    @Test fun seriesGrowsWithEveryEpisode() {
        val one = engagement(listOf(episode(1, 0)), now)
        val five = engagement((1..5).map { episode(it, 0) }, now)
        assertTrue("$one < $five", one < five)
        assertTrue("more than a film: $five", five > 1.2f)
    }

    @Test fun oneEpisodeTriedAndLeftCountsAgainst() =
        assertTrue(engagement(listOf(episode(1, 40, finished = false, fraction = 0.3)), now) < 0f)

    @Test fun oldFavouritesFadeButStay() {
        val recent = engagement(listOf(film(1.0, 1, finished = true)), now)
        val old = engagement(listOf(film(1.0, 900, finished = true)), now)
        assertTrue("$old < $recent", old < recent)
        assertTrue("still counts: $old", old >= 0.19f)
    }

    // ---- genres against the catalog

    private fun vec(vararg values: Pair<Genre, Float>) = FloatArray(Genre.entries.size).also { a -> values.forEach { (g, v) -> a[g.ordinal] = v } }

    @Test fun baseSharesAddUpToOne() {
        val base = genreBase(listOf(Genre.DRAMA.bit, Genre.DRAMA.bit or Genre.CRIME.bit, Genre.COMEDY.bit))
        assertEquals(1f, base.sum(), 0.001f)
        assertTrue(base[Genre.DRAMA.ordinal] > base[Genre.CRIME.ordinal])
    }

    @Test fun watchingMoreThanTheCatalogExplainsWinsOverWatchingAsMuch() {
        // A catalog that is half drama and a little crime; drama and crime watched equally often.
        val base = vec(Genre.DRAMA to 0.5f, Genre.CRIME to 0.05f, Genre.COMEDY to 0.45f)
        val taste = genreAffinity(vec(Genre.DRAMA to 5f, Genre.CRIME to 5f), FloatArray(Genre.entries.size), base)
        assertTrue("crime ${taste[Genre.CRIME.ordinal]} above drama ${taste[Genre.DRAMA.ordinal]}", taste[Genre.CRIME.ordinal] > taste[Genre.DRAMA.ordinal])
        assertTrue("comedy never watched in a catalog full of it: ${taste[Genre.COMEDY.ordinal]}", taste[Genre.COMEDY.ordinal] < 0f)
    }

    @Test fun thumbsDownCountAgainstAGenre() {
        val none = FloatArray(Genre.entries.size)
        val liked = genreAffinity(vec(Genre.HORROR to 2f, Genre.COMEDY to 4f), none, null)
        val also = genreAffinity(vec(Genre.HORROR to 2f, Genre.COMEDY to 4f), vec(Genre.HORROR to 3f), null)
        assertTrue(also[Genre.HORROR.ordinal] < liked[Genre.HORROR.ordinal])
        assertTrue(also[Genre.HORROR.ordinal] < 0f)
    }

    @Test fun littleHistoryStaysCloseToNeutral() {
        val none = FloatArray(Genre.entries.size)
        val first = genreAffinity(vec(Genre.WESTERN to 0.7f), none, null)[Genre.WESTERN.ordinal]
        val many = genreAffinity(vec(Genre.WESTERN to 9f), none, null)[Genre.WESTERN.ordinal]
        assertTrue("$first well under $many", first < many / 2)
    }

    // ---- what favourites point to

    @Test fun namedByTwoFavouritesBeatsNamedByOne() {
        val near = neighbours(listOf(1f to listOf("a", "both"), 1f to listOf("b", "both")))
        assertTrue(near.getValue("both") > near.getValue("a"))
    }

    @Test fun higherInTheListCountsMore() {
        val near = neighbours(listOf(1f to listOf("first", "x", "y", "last")))
        assertTrue(near.getValue("first") > near.getValue("last"))
    }

    @Test fun whatADislikedTitlePointsToCountsAgainst() {
        val near = neighbours(listOf(1f to listOf("good"), -1f to listOf("bad")))
        assertTrue(near.getValue("bad") < 0f && near.getValue("good") > 0f)
    }

    @Test fun nothingKnownGivesNothing() = assertTrue(neighbours(listOf(1f to emptyList())).isEmpty())

    // ---- spreading a row out

    private data class T(val name: String, val genres: Long, val kind: Int = 0)

    @Test fun lookAlikesAreNotPutSideBySide() {
        val crime = Genre.CRIME.bit or Genre.DRAMA.bit
        val ranked = listOf(T("c1", crime) to 3.0f, T("c2", crime) to 2.9f, T("c3", crime) to 2.8f, T("comedy", Genre.COMEDY.bit, 1) to 2.5f)
        val out = spread(ranked, 4, { it.genres }, { it.kind })
        assertEquals("c1", out[0].name)
        assertEquals("comedy", out[1].name)
        assertEquals(4, out.toSet().size)
    }

    @Test fun aWeakTitleIsNotPulledForwardJustForBeingDifferent() {
        val crime = Genre.CRIME.bit
        val out = spread(listOf(T("c1", crime) to 3.0f, T("c2", crime) to 2.9f, T("odd", Genre.MUSIC.bit, 1) to 0.5f), 3, { it.genres }, { it.kind })
        assertEquals(listOf("c1", "c2", "odd"), out.map { it.name })
    }

    @Test fun sameGenresAndKindAreFullyAlike() = assertEquals(1f, alike(Genre.CRIME.bit, 0, Genre.CRIME.bit, 0), 0.001f)

    // ---- small things

    @Test fun partsOfTheWeek() {
        assertEquals(0, daypart(LocalDateTime.of(2026, 11, 30, 10, 0)))   // a Monday morning
        assertEquals(1, daypart(LocalDateTime.of(2026, 11, 30, 20, 0)))
        assertEquals(2, daypart(LocalDateTime.of(2026, 11, 30, 23, 30)))
        assertEquals(3, daypart(LocalDateTime.of(2026, 11, 29, 10, 0)))   // a Sunday morning
    }

    @Test fun ratingAroundNeutral() {
        assertTrue(quality(8.2) > 0.8f)
        assertTrue(quality(5.0) < -0.5f)
        assertTrue(quality(0.0) < 0f && quality(0.0) > -0.3f)
    }
}
