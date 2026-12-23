package nl.boschtv.tv

import nl.boschtv.tv.core.ChannelCopies
import nl.boschtv.tv.core.ChannelReach
import nl.boschtv.tv.core.Country
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ChannelReachTest {
    private fun rank(country: Country, name: String) = ChannelReach.rank(country, ChannelCopies.key(name))

    @Test fun theMostWatchedComeFirstWhateverTheProviderCallsThem() {
        assertEquals(0, rank(Country.NETHERLANDS, "NPO 1 FHD"))
        assertTrue(rank(Country.NETHERLANDS, "RTL 4 HD")!! < rank(Country.NETHERLANDS, "SBS 6 4K")!!)
        assertTrue(rank(Country.NETHERLANDS, "Ziggo Sport 8K")!! < rank(Country.NETHERLANDS, "Ziggo Sport 2")!!)
        assertEquals(0, rank(Country.BELGIUM, "Eén HD"))
        assertNull(rank(Country.NETHERLANDS, "Bar Fight TV"))
    }
}
