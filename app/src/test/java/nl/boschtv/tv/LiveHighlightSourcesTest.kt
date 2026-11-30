package nl.boschtv.tv

import nl.boschtv.tv.data.selectHighlights
import nl.boschtv.tv.data.db.ChannelEntity
import nl.boschtv.tv.data.db.ProgrammeEntity
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class LiveHighlightSourcesTest {
    private fun channel(id: Long, name: String, guide: String? = null) =
        ChannelEntity(id, name, "", null, "sports", guide, id.toInt(), id.toInt(), false, 1)
    private fun programme(id: Long, start: Long = 1000) = ProgrammeEntity(id, start, 5000, "Live Champions League: Ajax - PSV", null)

    @Test fun familiarDutchCoverageWinsOverProviderOrderAndPropagatesAcrossQualities() {
        val channels = listOf(channel(1, "Ziggo Sport 1", "ziggo1.nl"), channel(2, "ESPN 1 HD", "espn1.nl"), channel(3, "ESPN 1 4K", "espn1.nl"))
        val events = selectHighlights(channels, listOf(programme(1), programme(2)), setOf(3), 2000)
        assertEquals(2L, events.single().channel.id)
    }

    @Test fun recognizedSportsSourceWinsOverOtherDutchCoverageUnlessOtherStationIsFamiliar() {
        val channels = listOf(channel(1, "NPO 1", "npo1.nl"), channel(2, "Ziggo Sport 1", "ziggo1.nl"))
        val programmes = channels.map { programme(it.id) }
        assertEquals(2L, selectHighlights(channels, programmes, emptySet(), 2000).single().channel.id)
        assertEquals(1L, selectHighlights(channels, programmes, setOf(1), 2000).single().channel.id)
    }

    @Test fun anonymousLanguageIsNotPromotedBySportsKeywordsButFamiliarFeedRemains() {
        val unknown = channel(1, "Event feed 001")
        assertTrue(selectHighlights(listOf(unknown), listOf(programme(1)), emptySet(), 2000).isEmpty())
        assertEquals(1L, selectHighlights(listOf(unknown), listOf(programme(1)), setOf(1), 2000).single().channel.id)
    }

    @Test fun currentlyAiringEnglishCoverageWinsOverDutchCoverageThatHasNotStarted() {
        val channels = listOf(channel(1, "ESPN 1", "espn1.nl"), channel(2, "Sky Sports", "sky.uk"))
        val events = selectHighlights(channels, listOf(programme(1, 3000), programme(2)), emptySet(), 2000)
        assertEquals(2L, events.single().channel.id)
        assertEquals(1000L, events.single().programme.start)
    }
}
