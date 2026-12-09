package nl.boschtv.tv

import nl.boschtv.tv.core.GuideGenre
import nl.boschtv.tv.core.XmlTv
import nl.boschtv.tv.core.XmlTvProgramme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class GuideTest {
    @Test fun genresFromDutchCategories() {
        val film = GuideGenre.of(listOf("Film", "Komedie"))
        assertTrue(GuideGenre.any(film, GuideGenre.FILM) && GuideGenre.any(film, GuideGenre.COMEDY))
        assertFalse(GuideGenre.any(film, GuideGenre.SERIES))
        val drama = GuideGenre.of(listOf("Dramaseries"))
        assertTrue(GuideGenre.any(drama, GuideGenre.SERIES) && GuideGenre.any(drama, GuideGenre.DRAMA))
        assertTrue(GuideGenre.any(GuideGenre.of(listOf("Kinderen", "Animatie")), GuideGenre.KIDS))
        assertTrue(GuideGenre.any(GuideGenre.of(listOf("Erotiek")), GuideGenre.ADULT))
        assertTrue(GuideGenre.any(GuideGenre.of(listOf("Home & Garden")), GuideGenre.LIFESTYLE))
        assertEquals(0L, GuideGenre.of(listOf("Overig")))
    }

    @Test fun matchesAreFootball() {
        val match = GuideGenre.of(listOf("Sport", "Voetbal"), "UEFA Champions League", "Arsenal - Real Madrid")
        assertTrue(GuideGenre.any(match, GuideGenre.FOOTBALL))
        // Without categories (the provider's guide) the title still says news or sport.
        assertTrue(GuideGenre.any(GuideGenre.of(emptyList(), "NOS Journaal"), GuideGenre.NEWS))
        assertTrue(GuideGenre.any(GuideGenre.of(emptyList(), "UEFA Champions League"), GuideGenre.SPORT))
        assertEquals(0L, GuideGenre.of(emptyList(), "Wie is de Mol?"))
    }

    @Test fun readsTheFullGuide() {
        val xml = """<?xml version="1.0" encoding="UTF-8"?>
<tv>
  <channel id="NPO.1.nl"><display-name lang="nl">NPO 1</display-name><icon src="https://x/logo.png" /></channel>
  <programme start="20261209002500 +0000" stop="20261209011000 +0000" channel="NPO.1.nl">
    <title lang="nl">Pauw &amp; De Wit</title>
    <sub-title lang="nl">Aflevering 167</sub-title>
    <desc lang="nl">Talkshow over de actualiteit.</desc>
    <credits><actor>Jeroen Pauw</actor><director>X<icon src="https://x/person.jpg"/></director></credits>
    <date>2026</date>
    <category lang="nl">Talkshow</category>
    <icon src="https://x/p.jpg" />
    <episode-num system="onscreen">S2 E167</episode-num>
  </programme>
  <programme start="20261209011000 +0000" stop="20261209020000 +0000" channel="NPO.1.nl">
    <title>Nieuws</title>
    <episode-num system="onscreen">E573486692</episode-num>
  </programme>
  <programme start="20261209020000 +0000" stop="20261209030000 +0000" channel="NPO.1.nl">
    <title>Serie</title>
    <episode-num system="xmltv_ns">1.4.</episode-num>
  </programme>
</tv>"""
        val channels = ArrayList<Pair<String, List<String>>>()
        val all = ArrayList<XmlTvProgramme>()
        XmlTv.read(xml.byteInputStream(), onChannel = { id, names -> channels += id to names }) { all += it }
        assertEquals(listOf("NPO.1.nl" to listOf("NPO 1")), channels)
        assertEquals(3, all.size)
        val p = all[0]
        assertEquals("Pauw & De Wit", p.title)
        assertEquals("Aflevering 167", p.subtitle)
        assertEquals(listOf("Talkshow"), p.categories)
        assertEquals("S2 E167", p.episode)
        assertEquals("https://x/p.jpg", p.image)
        assertEquals(2026, p.year)
        assertNull(all[1].episode)        // an internal number, not an episode
        assertEquals("S2 E5", all[2].episode)
    }
}
