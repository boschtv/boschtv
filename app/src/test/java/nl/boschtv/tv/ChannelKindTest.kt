package nl.boschtv.tv

import nl.boschtv.tv.core.ChannelKind
import nl.boschtv.tv.core.ChannelKinds
import nl.boschtv.tv.core.GuideGenre
import org.junit.Assert.assertEquals
import org.junit.Test

class ChannelKindTest {
    private fun kind(name: String, groups: List<String> = emptyList(), guide: List<Long> = emptyList()) = ChannelKinds.of(name, groups, guide)

    @Test fun namesSayWhatAChannelIs() {
        assertEquals(ChannelKind.SPORT, kind("Ziggo Sport 2"))
        assertEquals(ChannelKind.SPORT, kind("ESPN 4"))
        assertEquals(ChannelKind.KIDS, kind("Nick Jr"))
        assertEquals(ChannelKind.KIDS, kind("Disney Channel"))
        assertEquals(ChannelKind.DOCS, kind("Discovery"))
        assertEquals(ChannelKind.NEWS, kind("NPO Politiek en Nieuws"))
        assertEquals(ChannelKind.FILMS, kind("Film1 Premiere"))
        assertEquals(ChannelKind.EVENTS, kind("Viaplay PPV 3"))
    }

    @Test fun aChannelOfEverythingIsGeneral() {
        assertEquals(ChannelKind.GENERAL, kind("NPO 1", listOf("Nederland", "Nederland Ultra", "Basis TV+")))
        assertEquals(ChannelKind.GENERAL, kind("RTL 4", guide = listOf(GuideGenre.NEWS, GuideGenre.FILM, GuideGenre.REALITY, GuideGenre.SERIES, GuideGenre.NEWS)))
    }

    @Test fun theGuideDecidesWhenTheNameDoesNot() {
        val films = List(6) { GuideGenre.FILM } + GuideGenre.NEWS
        assertEquals(ChannelKind.FILMS, kind("Veronica", guide = films))
    }

    @Test fun aProviderListHelpsLast() {
        assertEquals(ChannelKind.KIDS, kind("Pebble", listOf("Jeugd")))
        assertEquals(ChannelKind.DOCS, kind("Love Earth", listOf("Natuur")))
        assertEquals(ChannelKind.SPORT, kind("Watch 3", listOf("Espn Watch")))
    }

    @Test fun dutchChannelsKeepTheirNumbers() {
        assertEquals(1, ChannelKinds.dutchNumber("NPO 1 FHD"))
        assertEquals(4, ChannelKinds.dutchNumber("RTL 4 4K"))
        assertEquals(9, ChannelKinds.dutchNumber("NET 5"))
        assertEquals(null, ChannelKinds.dutchNumber("RTL 4 +1"))
    }
}
