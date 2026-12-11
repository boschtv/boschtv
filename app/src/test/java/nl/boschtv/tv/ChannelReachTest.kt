package nl.boschtv.tv

import nl.boschtv.tv.core.ChannelCopies
import nl.boschtv.tv.core.ChannelReach
import nl.boschtv.tv.core.Language
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ChannelReachTest {
    private fun rank(lang: Language, name: String) = ChannelReach.rank(lang, ChannelCopies.key(name))

    @Test fun theMostWatchedComeFirstWhateverTheProviderCallsThem() {
        assertEquals(0, rank(Language.DUTCH, "NPO 1 FHD"))
        assertTrue(rank(Language.DUTCH, "RTL 4 HD")!! < rank(Language.DUTCH, "SBS 6 4K")!!)
        assertTrue(rank(Language.DUTCH, "Ziggo Sport 8K")!! < rank(Language.DUTCH, "Ziggo Sport 2")!!)
        assertEquals(0, rank(Language.FLEMISH, "Eén HD"))
        assertNull(rank(Language.DUTCH, "Bar Fight TV"))
    }
}
