package nl.boschtv.tv

import nl.boschtv.tv.core.Genre
import nl.boschtv.tv.core.JsonObj
import nl.boschtv.tv.core.XmlTv
import nl.boschtv.tv.core.XmlTvProgramme
import nl.boschtv.tv.data.LiveProgrammeDiscovery
import nl.boschtv.tv.data.LiveProgrammeGenre
import nl.boschtv.tv.data.liveGenreHighlights
import nl.boschtv.tv.data.liveProgrammeGenres
import nl.boschtv.tv.data.topLiveHighlights
import nl.boschtv.tv.data.xtreamProgrammeCategories
import nl.boschtv.tv.data.db.ChannelEntity
import nl.boschtv.tv.data.db.ChannelGroupEntity
import nl.boschtv.tv.data.db.ProgrammeEntity
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class LiveProgrammeDiscoveryTest {
    private val now = 100_000_000L
    private fun channel(id: Long, name: String = "NPO $id", guide: String = "npo$id.nl") =
        ChannelEntity(id, name, "", null, "dutch", guide, id.toInt(), id.toInt(), false, 1)
    private fun programme(id: Long = 1, title: String = "An actual programme", categories: String? = null, start: Long = now - 60_000, stop: Long = start + 3600_000) =
        ProgrammeEntity(id, start, stop, title, null, categories = categories)

    @Test fun actionMoviesRequireMovieAndActionMetadata() {
        val genres = liveProgrammeGenres(programme(categories = "Movie\nAction"))
        assertTrue(LiveProgrammeGenre.ACTION_MOVIES in genres)
        assertTrue(LiveProgrammeGenre.MOVIES in genres)
        assertEquals(Genre.ACTION, LiveProgrammeGenre.ACTION_MOVIES.genre)
        assertFalse(LiveProgrammeGenre.ACTION_MOVIES in liveProgrammeGenres(programme(categories = "Action")))
        assertFalse(LiveProgrammeGenre.ACTION_MOVIES in liveProgrammeGenres(programme(categories = "Movie\nDrama")))
        assertTrue(LiveProgrammeGenre.ACTION_MOVIES in liveProgrammeGenres(programme(categories = "Actiefilm")))
    }

    @Test fun seriesAndEpisodesNeverBecomeActionMovies() {
        assertFalse(LiveProgrammeGenre.ACTION_MOVIES in liveProgrammeGenres(programme(categories = "Series\nAction")))
        assertFalse(LiveProgrammeGenre.MOVIES in liveProgrammeGenres(programme(categories = "Movie\nAction\nEpisode")))
        assertFalse(LiveProgrammeGenre.MOVIES in liveProgrammeGenres(programme(title = "Action Show S01E02", categories = "Movie\nAction")))
    }

    @Test fun otherGenresUseOnlyExplicitProgrammeCategories() {
        assertEquals(setOf(LiveProgrammeGenre.DOCUMENTARIES), liveProgrammeGenres(programme(categories = "Documentary")))
        assertEquals(setOf(LiveProgrammeGenre.KIDS), liveProgrammeGenres(programme(categories = "Children")))
        assertEquals(setOf(LiveProgrammeGenre.NEWS), liveProgrammeGenres(programme(categories = "Nieuws / Actualiteiten")))
        assertTrue(liveProgrammeGenres(programme(title = "Action Movie Documentary News")).isEmpty())
    }

    @Test fun realityNeedsExplicitCategoryRatherThanShowTitleOrTalkGenre() {
        listOf("Reality", "Reality-TV", "Realityshow").forEach { category ->
            assertEquals(setOf(LiveProgrammeGenre.REALITY), liveProgrammeGenres(programme(categories = category)))
        }
        assertFalse(LiveProgrammeGenre.REALITY in liveProgrammeGenres(programme(categories = "Talk show")))
        assertTrue(liveProgrammeGenres(programme(title = "Popular Reality Show")).isEmpty())
    }

    @Test fun xtreamReadsNamedCategoryFieldsWithoutGuessingFromIdsOrTitles() {
        val labels = xtreamProgrammeCategories(JsonObj(mapOf(
            "category" to "Movie", "genres" to listOf("Action", mapOf("name" to "Drama")),
            "category_id" to "News", "title" to "Documentary", "stream_icon" to "Kids",
        )))
        assertEquals("Movie\nAction\nDrama", labels)
        assertNull(xtreamProgrammeCategories(JsonObj(mapOf("category_id" to 1.0, "title" to "Action"))))
    }

    @Test fun xmlCategoriesStayInsideTheirProgrammeAndReset() {
        val rows = mutableListOf<XmlTvProgramme>()
        val xml = """<tv>
            <channel id="npo1.nl"><category>Sports</category></channel>
            <programme channel="npo1.nl" start="20261130120000 +0000" stop="20261130130000 +0000">
                <title>Film</title><category lang="en">Movie</category><category>Action</category><category>action</category>
                <rating><category>News</category></rating>
            </programme>
            <programme channel="npo1.nl" start="20261130130000 +0000" stop="20261130140000 +0000"><title>Next</title></programme>
        </tv>"""
        XmlTv.read(xml.byteInputStream()) { rows += it }
        assertEquals("Movie\nAction", rows[0].categories)
        assertNull(rows[1].categories)
    }

    @Test fun channelFoldersNeverSupplyProgrammeGenre() {
        val rows = liveGenreHighlights(
            listOf(channel(1, "Action Movies HD")), listOf(programme(title = "Die Hard")), now,
            groups = listOf(ChannelGroupEntity("dutch", "Dutch Movies Action", 1)),
        )
        assertTrue(rows.isEmpty())
    }

    @Test fun railsDeduplicateQualityCopiesAndExcludeFrenchCoverage() {
        val channels = listOf(channel(1, "NPO 1 HD", "npo1.nl"), channel(2, "NPO 1 4K", "npo1.nl"), channel(3, "TIPIK", "tipik.be"))
        val programmes = channels.map { programme(it.id, categories = "Movie\nAction") }
        val row = liveGenreHighlights(channels, programmes, now, setOf(2)).single { it.genre == LiveProgrammeGenre.ACTION_MOVIES }
        assertEquals(1, row.events.size)
        assertEquals(1L, row.events.single().channel.id)
        assertEquals(40, row.events.single().priority)
    }

    @Test fun railsKeepCurrentAndNextDayBroadcastsAndPreserveLaterRepeat() {
        val current = programme(categories = "Movie\nAction")
        val repeat = programme(categories = "Movie\nAction", start = now + 2 * 3600_000L)
        val ended = programme(categories = "Movie\nAction", start = now - 3600_000L, stop = now)
        val far = programme(categories = "Movie\nAction", start = now + 24 * 3600_000L + 1)
        val row = liveGenreHighlights(listOf(channel(1)), listOf(far, repeat, ended, current), now)
            .single { it.genre == LiveProgrammeGenre.ACTION_MOVIES }
        assertEquals(listOf(current, repeat), row.events.map { it.programme })
    }

    @Test fun sharedCategoryCacheStillRejectsEpisodicTitles() {
        val rows = LiveProgrammeDiscovery(listOf(channel(1), channel(2))).genreRows(listOf(
            programme(1, "Film", "Movie\nAction"), programme(2, "Series S01E02", "Movie\nAction"),
        ), now)
        assertEquals(listOf("Film"), rows.single { it.genre == LiveProgrammeGenre.ACTION_MOVIES }.events.map { it.programme.title })
    }

    @Test fun topPicksAreCurrentDistinctStationsCappedAtTenAndUseHistory() {
        val channels = (1L..12L).map { channel(it) } + channel(13, "NPO 1 4K", "npo1.nl")
        val programmes = channels.map { programme(it.id) } + programme(2, "Upcoming match", start = now + 60_000)
        val top = topLiveHighlights(channels, programmes, now, channels.map { it.id }.toSet(), limit = 99, recentIds = listOf(12))
        assertEquals(10, top.size)
        assertEquals(12L, top.first().channel.id)
        assertEquals(1, top.count { it.channel.epgId == "npo1.nl" })
        assertTrue(top.all { it.programme.start <= now && it.programme.stop > now })
    }

    @Test fun topPicksDoNotPromoteUnknownFeedsOrUnidentifiedLeagueListings() {
        val unknown = channel(1, "EnjoyTV 001").copy(epgId = null)
        val known = channel(2)
        val programmes = listOf(programme(1, "Champions League: Ajax - PSV"), programme(2, "News"))
        assertTrue(topLiveHighlights(listOf(unknown, known), programmes, now).isEmpty())
        assertEquals(1L, topLiveHighlights(listOf(unknown, known), programmes, now, setOf(1)).first().channel.id)
        assertTrue(topLiveHighlights(listOf(known), listOf(programme(2, "Eredivisie")), now, setOf(2)).isEmpty())
    }

    @Test fun sameBroadcastCollapsesAcrossConflictingProviderGuideIds() {
        val channels = listOf(channel(1, "ZIGGO SPORT 3", "ziggo3.provider-a.nl"), channel(2, "Ziggo Sport 3 HD", "ziggo3.provider-b.nl"))
        val programmes = channels.map { programme(it.id, "Ziggo Sport Race Café: Na de GP") }
        assertEquals(1, topLiveHighlights(channels, programmes, now, setOf(1, 2)).size)
        val movies = programmes.map { it.copy(title = "The same action film", categories = "Movie\nAction") }
        val genres = liveGenreHighlights(channels, movies, now)
        assertTrue(genres.isNotEmpty())
        assertTrue(genres.all { it.events.size == 1 })
    }

    @Test fun conflictingRegionalProgrammesStayDistinctDespiteSameStationName() {
        val channels = listOf(channel(1, "Regional TV", "regional.north.nl"), channel(2, "REGIONAL TV HD", "regional.south.nl"))
        val programmes = listOf(programme(1, "Northern movie", "Movie\nAction"), programme(2, "Southern movie", "Movie\nAction"))
        assertEquals(2, topLiveHighlights(channels, programmes, now, setOf(1, 2)).size)
        assertEquals(2, liveGenreHighlights(channels, programmes, now).single { it.genre == LiveProgrammeGenre.ACTION_MOVIES }.events.size)
    }

    @Test fun recommendationsNeverFillEmptySlotsFromProviderOrder() {
        val channels = (1L..12L).map { channel(it) }
        val programmes = channels.map { programme(it.id) }
        assertTrue(topLiveHighlights(channels, programmes, now).isEmpty())
        assertEquals(listOf(12L), topLiveHighlights(channels, programmes, now, favoriteIds = setOf(12)).map { it.channel.id })
    }

    @Test fun recommendationsFollowRecentViewingOrderThenFavoritesRatherThanChannelNumbers() {
        val channels = (1L..5L).map { channel(it) }
        val programmes = channels.map { programme(it.id) }
        val picks = topLiveHighlights(channels, programmes, now, familiarIds = setOf(1), recentIds = listOf(5, 3), favoriteIds = setOf(4))
        assertEquals(listOf(5L, 3L, 4L, 1L), picks.map { it.channel.id })
    }

    @Test fun confirmedCurrentEventCanBeRecommendedWithoutHistory() {
        val channels = listOf(channel(1), channel(2))
        val programmes = listOf(programme(1, "Ordinary show"), programme(2, "Live Formule 1 GP Qatar: race"))
        assertEquals(listOf(2L), topLiveHighlights(channels, programmes, now).map { it.channel.id })
    }

    @Test fun duplicateBroadcastRepresentativePreservesRecencyAndFavoriteEvidence() {
        val channels = listOf(channel(1, "ZIGGO SPORT 3", "ziggo3.provider-a.nl"), channel(2, "Ziggo Sport 3 HD", "ziggo3.provider-b.nl"))
        val programmes = channels.map { programme(it.id, "Ziggo Sport Race Café: Na de GP") }
        val recent = topLiveHighlights(channels, programmes, now, familiarIds = setOf(1, 2), recentIds = listOf(2), favoriteIds = setOf(1))
        assertEquals(listOf(2L), recent.map { it.channel.id })
        val favorite = topLiveHighlights(channels, programmes, now, familiarIds = setOf(1, 2), favoriteIds = setOf(2))
        assertEquals(listOf(2L), favorite.map { it.channel.id })
    }
}
