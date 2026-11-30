package nl.boschtv.tv

import nl.boschtv.tv.data.*
import nl.boschtv.tv.data.db.*
import nl.boschtv.tv.core.Genre
import org.junit.Assert.*
import org.junit.Test

class HomeOrderingTest {
    private fun row(id: String, kind: Int = KIND_MOVIE) = HomeRow(id, id,
        listOf(Card(id, kind, id, null, null, null, 0.0, 0, 0, 0, 0, 0, null)))
    private val rows = listOf(row("continue"), row("m1"), row("m2"), row("m3"), row("s1", KIND_SERIES), row("s2", KIND_SERIES), HomeRow("services", "services", emptyList()))
    private val live = listOf("live-quick", "live-recent", "live-now", "live-next")

    @Test fun mixedKeepsContinueAndIncludesEveryRowOnce() {
        val ordered = orderHomeRows(rows, live, "mixed", 1, 100)
        assertEquals("continue", ordered.first())
        assertEquals((rows.map { it.id } + live).toSet(), ordered.toSet())
        assertEquals(rows.size + live.size, ordered.size)
        assertTrue(ordered.indexOf("live-quick") < ordered.indexOf("live-recent"))
    }

    @Test fun viewingPreferenceChangesLivePlacementWithoutShufflingVodPopularity() {
        val liveFirst = orderHomeRows(rows, live, "mixed", 1, 100, HomeSignals(live = 8f))
        val movieFirst = orderHomeRows(rows, live, "mixed", 1, 100, HomeSignals(movies = 8f))
        val seriesFirst = orderHomeRows(rows, live, "mixed", 1, 100, HomeSignals(series = 8f))
        assertEquals("live-quick", liveFirst[1])
        assertEquals("m1", movieFirst[1])
        assertEquals("m1", seriesFirst[1])
        assertEquals(rows.map { it.id }, seriesFirst.filterNot { it in live })
        assertEquals(liveFirst.toSet(), movieFirst.toSet())
        assertEquals(liveFirst.toSet(), seriesFirst.toSet())
    }

    @Test fun coldStartKeepsPopularOrderAndNeverPromotesUnwatchedAnimeByDateOrProfile() {
        val withAnime = rows + row("genre-ANIME", KIND_SERIES)
        val a = orderHomeRows(withAnime, live, "mixed", 4, 100)
        assertEquals(withAnime.map { it.id }, a.filterNot { it in live })
        assertEquals(a, orderHomeRows(withAnime, live, "mixed", 4, 101))
        assertEquals(a, orderHomeRows(withAnime, live, "mixed", 5, 102))
    }

    @Test fun onlyPositivelySupportedGenreCanRiseBelowContinueAndTopLists() {
        val top = row("top10-series", KIND_SERIES).copy(style = RowStyle.TOP)
        val withGenres = rows + top + row("genre-ANIME", KIND_SERIES) + row("genre-CRIME", KIND_SERIES)
        val signals = HomeSignals(series = 8f, genres = mapOf(Genre.CRIME.bit to .8f))
        val ordered = orderHomeRows(withGenres, live, "mixed", 1, 100, signals)
        assertEquals(listOf("continue", "top10-series", "genre-CRIME"), ordered.take(3))
        assertTrue(ordered.indexOf("genre-ANIME") > ordered.indexOf("services"))
        assertEquals((withGenres.map { it.id } + live).toSet(), ordered.toSet())
        assertEquals(ordered, orderHomeRows(withGenres, live, "mixed", 1, 101, signals))
    }

    @Test fun explicitModesOverrideViewingPreference() {
        assertEquals(live.take(2) + "continue" + live.drop(2) + rows.drop(1).map { it.id }, orderHomeRows(rows, live, "live", 1, 100, HomeSignals(movies = 100f)))
        assertEquals(rows.take(3).map { it.id } + live + rows.drop(3).map { it.id }, orderHomeRows(rows, live, "movies", 1, 100, HomeSignals(live = 100f)))
    }

    @Test fun topListsStayHighInEveryModeAcrossDailyRotationAndViewingPreference() {
        val topMovies = row("top10-films").copy(style = RowStyle.TOP)
        val topSeries = row("top10-series", KIND_SERIES).copy(style = RowStyle.TOP)
        // Input position is intentionally mixed; all Top rows retain their relative order.
        val withTop = listOf(rows[1], topMovies, rows[0], rows[2], topSeries) + rows.drop(3)
        val pinned = listOf("continue", "top10-films", "top10-series")
        for (mode in listOf("mixed", "movies", "live")) for (day in 100L..102L) {
            val ordered = orderHomeRows(withTop, live, mode, 1, day, HomeSignals(live = 100f))
            if (mode == "live") {
                assertEquals(live.take(2), ordered.take(2))
                assertEquals(pinned, ordered.drop(2).take(3))
            } else assertEquals(pinned, ordered.take(3))
            assertEquals((withTop.map { it.id } + live).toSet(), ordered.toSet())
            assertEquals(withTop.size + live.size, ordered.size)
            if (mode == "live") assertEquals(live.drop(2), ordered.drop(5).take(2))
            if (mode == "movies") assertEquals(live, ordered.drop(3).take(live.size))
        }
    }

    @Test fun topListsStillLeadWithoutContinueWatching() {
        val top = row("top10-films").copy(style = RowStyle.TOP)
        val ordered = orderHomeRows(listOf(rows[1], top, top), live + live, "mixed", 4, 100, HomeSignals(live = 100f))
        assertEquals(top.id, ordered.first())
        assertEquals(2 + live.size, ordered.size)
    }

    @Test fun moviesFirstKeepsLiveAccessibleBeforeLongGenreCatalogue() {
        val top = row("top10-films").copy(style = RowStyle.TOP)
        val many = rows + Genre.entries.map { row("genre-${it.name}") }
        for (withTop in listOf(false, true)) {
            val input = if (withTop) listOf(top) + many else many
            val ordered = orderHomeRows(input, live, "movies", 1, 100)
            assertTrue(ordered.indexOf("live-quick") <= 3)
            assertTrue(ordered.indexOf("live-next") < ordered.indexOf("genre-ANIME"))
            assertEquals((input.map { it.id } + live).toSet(), ordered.toSet())
        }
    }

    @Test fun emptyOrMissingCategoriesNeverLoseRows() {
        assertEquals(emptyList<String>(), orderHomeRows(emptyList(), emptyList(), "mixed", 1, 100))
        assertEquals(live, orderHomeRows(emptyList(), live, "mixed", 1, 100))
        assertEquals(listOf("continue"), orderHomeRows(rows.take(1), emptyList(), "mixed", 1, 100))
    }

    private fun progress(at: Long, episode: Boolean = false, position: Long = 120_000, key: String = "title") = ProgressEntity(
        profileId = 1, contentId = key, titleKey = key, season = if (episode) 1 else null, number = if (episode) 1 else null,
        label = null, image = null, streamId = null, container = null, positionMs = position, durationMs = 3_600_000,
        finished = false, updatedAt = at,
    )

    @Test fun queuedEpisodesAndOldOrFutureHistoryDoNotCount() {
        val now = 100 * 86_400_000L
        val signals = deriveHomeSignals(listOf(progress(now, true, 0), progress(now + 1), progress(now - 29 * 86_400_000L)), emptyList(), now)
        assertEquals(HomeSignals(), signals)
    }

    @Test fun ZappingAndManyEpisodesOnOneDayDoNotDominate() {
        val now = 100 * 86_400_000L
        val channels = (1..20).map { RecentChannelEntity(1, "channel$it", null, now) }
        val episodes = (1..20).map { progress(now, true, key = "episode$it") }
        val signals = deriveHomeSignals(episodes + progress(now), channels, now)
        assertEquals(1f, signals.live, .0001f)
        assertEquals(1f, signals.movies, .0001f)
        assertEquals(1f, signals.series, .0001f)
    }
}
