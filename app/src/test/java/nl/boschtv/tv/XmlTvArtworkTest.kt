package nl.boschtv.tv

import nl.boschtv.tv.core.XmlTv
import nl.boschtv.tv.core.XmlTvProgramme
import nl.boschtv.tv.core.programmeImageUrl
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class XmlTvArtworkTest {
    private fun programme(body: String, channel: String = "npo1.nl") =
        """<programme channel="$channel" start="20261130120000 +0000" stop="20261130130000 +0000"><title>News</title>$body</programme>"""

    private fun read(body: String, wanted: (String) -> Boolean = { true }): List<XmlTvProgramme> {
        val out = mutableListOf<XmlTvProgramme>()
        XmlTv.read("<tv>$body</tv>".byteInputStream(), wanted) { out += it }
        return out
    }

    @Test fun usesOnlyDirectProgrammeIcon() {
        val xml = """<channel id="npo1.nl"><icon src="https://example.com/channel.png"/></channel>""" + programme("""
            <rating><value>12</value><icon src="https://example.com/rating.png"/></rating>
            <icon src="https://example.com/programme.jpg"/>
            <star-rating><value>5/5</value><icon src="https://example.com/stars.png"/></star-rating>
            <credits><actor><image type="person">https://example.com/actor.jpg</image></actor></credits>
        """)
        assertEquals("https://example.com/programme.jpg", read(xml).single().image)
    }

    @Test fun channelAndRatingIconsNeverBecomeProgrammeArtwork() {
        val xml = """<channel id="npo1.nl"><icon src="https://example.com/channel.png"/></channel>""" +
            programme("""<rating><icon src="https://example.com/rating.png"/></rating>""")
        assertNull(read(xml).single().image)
    }

    @Test fun prefersBackdropToPosterIconAndLandscapeStill() {
        val item = read(programme("""
            <icon src="https://example.com/icon.png"/>
            <image type="poster" orient="P">https://example.com/poster.jpg</image>
            <image type="still" orient="L">https://example.com/still.jpg</image>
            <image type="backdrop" orient="P">https://example.com/portrait-backdrop.jpg</image>
            <image type="backdrop" orient="L">https://example.com/backdrop.jpg</image>
            <image type="backdrop" orient="L">https://example.com/later-backdrop.jpg</image>
            <image type="poster">https://example.com/later-poster.jpg</image>
        """)).single()
        assertEquals("https://example.com/backdrop.jpg", item.image)
    }

    @Test fun landscapeImageWinsOverPortraitWhenNoBackdropExists() {
        val item = read(programme("""
            <image type="poster" orient="P">https://example.com/poster.jpg</image>
            <image orient="L">https://example.com/landscape.jpg</image>
        """)).single()
        assertEquals("https://example.com/landscape.jpg", item.image)
    }

    @Test fun imageResetsForEachProgrammeIncludingSkippedChannels() {
        val rows = read(programme("""<icon src="https://example.com/first.jpg"/>""") +
            programme("""<image type="backdrop">https://example.com/skipped.jpg</image>""", "other") + programme("")) { it == "npo1.nl" }
        assertEquals(2, rows.size)
        assertEquals("https://example.com/first.jpg", rows[0].image)
        assertNull(rows[1].image)
    }

    @Test fun rejectsInvalidUrlsWithoutDiscardingValidFallback() {
        val item = read(programme("""
            <icon src="http://example.com/valid.jpg"/>
            <image type="backdrop">file:///tmp/not-an-image.jpg</image>
            <image type="backdrop">javascript:alert(1)</image>
            <image type="backdrop">//example.com/relative.jpg</image>
            <image type="backdrop">https:///missing-host.jpg</image>
        """)).single()
        assertEquals("http://example.com/valid.jpg", item.image)
        listOf(null, "", "poster.jpg", "data:image/png;base64,AAAA", "content://images/1", "https://", "https://example.com/bad image.jpg").forEach {
            assertNull(it, programmeImageUrl(it))
        }
        assertEquals("https://example.com/art.jpg?size=large", programmeImageUrl("  https://example.com/art.jpg?size=large  "))
    }
}
