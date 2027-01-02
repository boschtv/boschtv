package nl.boschtv.tv

import nl.boschtv.tv.core.ChannelCopies
import nl.boschtv.tv.core.CopyFact
import nl.boschtv.tv.data.ChannelVersion
import nl.boschtv.tv.data.db.ChannelEntity
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class ChannelCopiesTest {

    @Test fun copiesOfAChannelShareOneKey() {
        val key = ChannelCopies.key("NPO 1")
        for (n in listOf("NPO 1 HD", "NPO 1 FHD", "NPO1 4K", "NPO 1 SD", "NPO 1 HEVC", "NPO 1 HD (B)", "NPO 1 ᴴᴰ", "NPO 1 ꜰʜᴅ",
                "NPO 1 Full HD", "NPO 1 HD H.265", "NPO 1 50 FPS", "npo 1 uhd", "NPO 1 HD RAW", "NPO 1 HD backup", "NPO 1 1080p")) {
            assertEquals(n, key, ChannelCopies.key(n))
        }
    }

    @Test fun aPlusAfterTheQualityIsStillTheSameChannel() {
        assertEquals(ChannelCopies.key("ESPN 2"), ChannelCopies.key("ESPN 2 8K+ UHD"))
        assertEquals("ESPN 2", ChannelCopies.base("ESPN 2 8K+ UHD"))
        assertEquals(5, ChannelCopies.quality("ESPN 2 8K+ UHD").tier)
    }

    @Test fun aChannelWithAndWithoutItsOneIsOneChannel() {
        val f = { n: String -> ChannelCopies.family("0", n) }
        val one = ChannelCopies.numberOne(listOf(f("ESPN FHD") to "espn.nl", f("ESPN 1 HD") to "espn.nl", f("NPO 1") to "npo1.nl", f("NPO") to "npo.nl"))
        assertEquals(mapOf(f("ESPN") to f("ESPN 1")), one)
    }

    @Test fun differentChannelsStayApart() {
        assertNotEquals(ChannelCopies.key("RTL 4"), ChannelCopies.key("RTL 4 +1"))
        assertNotEquals(ChannelCopies.key("NPO 1"), ChannelCopies.key("NPO 2"))
        assertNotEquals(ChannelCopies.key("Plan"), ChannelCopies.key("Plan B"))
        assertNotEquals(ChannelCopies.key("Ziggo Sport"), ChannelCopies.key("Ziggo Sport 2"))
    }

    @Test fun theNameShownLeavesOutWhatOnlyOneCopySays() {
        assertEquals("NPO 1", ChannelCopies.base("NPO 1 FHD"))
        assertEquals("RTL 4", ChannelCopies.base("RTL 4 ᴴᴰ (B)"))
        assertEquals("Ziggo Sport 2", ChannelCopies.base("Ziggo Sport 2 Full HD HEVC"))
        assertEquals("Plan B", ChannelCopies.base("Plan B HD"))
        assertEquals("NPO 1", ChannelCopies.base("NPO 1 | 4K"))
        // Nothing but a mark: the name as it was.
        assertEquals("4K", ChannelCopies.base("4K"))
        // Group names merge the same way: "NL | HD" and "NL 4K" are one list.
        assertEquals(ChannelCopies.base("NL | HD"), ChannelCopies.base("NL 4K"))
    }

    @Test fun readsWhatACopyIs() {
        val uhd = ChannelCopies.quality("NPO 1 4K HEVC")
        assertEquals(4, uhd.tier); assertEquals(listOf("HEVC"), uhd.extras)
        assertEquals(3, ChannelCopies.quality("NPO 1 Full HD").tier)
        assertEquals(1, ChannelCopies.quality("NPO 1 SD").tier)
        assertTrue(ChannelCopies.quality("NPO 1 HD (B)").backup)
        assertEquals("Full HD · 50 fps", ChannelCopies.label(ChannelCopies.quality("NPO 1 FHD 50fps"), "Standard", "backup"))
        assertEquals("Standard", ChannelCopies.label(ChannelCopies.quality("NPO 1"), "Standard", "backup"))
        assertEquals("HD · backup", ChannelCopies.label(ChannelCopies.quality("NPO 1 HD (B)"), "Standard", "backup"))
    }

    @Test fun mergesInTheOrderChannelsFirstAppear() {
        val names = listOf("NPO 1 HD", "NPO 2 HD", "NPO 1 4K", "RTL 4 HD", "NPO 2 SD")
        val merged = ChannelCopies.merge(names, { it })
        assertEquals(listOf("NPO 1", "NPO 2", "RTL 4"), merged.map { it.name })
        assertEquals(listOf("NPO 1 HD", "NPO 1 4K"), merged[0].copies)
    }

    @Test fun aScopeKeepsSameNamedChannelsApart() {
        val merged = ChannelCopies.merge(listOf("nl:Discovery HD", "en:Discovery HD"), { it.substringAfter(':') }, { it.substringBefore(':') })
        assertEquals(2, merged.size)
    }

    @Test fun picksTheBestTheScreenShowsFirst() {
        val copies = listOf("NPO 1 SD", "NPO 1 4K", "NPO 1 HD", "NPO 1 FHD", "NPO 1 FHD (B)")
        // A Full HD screen: Full HD first, the 4K copy only after everything else that fits.
        assertEquals(listOf("NPO 1 FHD", "NPO 1 FHD (B)", "NPO 1 HD", "NPO 1 SD", "NPO 1 4K"), ChannelCopies.order(copies, { it }, maxTier = 3))
        // A 4K screen: the 4K copy first.
        assertEquals("NPO 1 4K", ChannelCopies.order(copies, { it }, maxTier = 4).first())
        // The viewer chose HD elsewhere: HD first on this channel too.
        assertEquals("NPO 1 HD", ChannelCopies.order(copies, { it }, maxTier = 4, preferredTier = 2).first())
        // An unlabelled copy counts as HD, after one that says HD.
        assertEquals(listOf("NPO 1 HD", "NPO 1"), ChannelCopies.order(listOf("NPO 1", "NPO 1 HD"), { it }, maxTier = 3))
    }

    @Test fun whatPlayedGoesByWhatItSent() {
        val copies = listOf("8K", "8K#2", "4K", "FHD")
        fun order(home: String? = null, vararg known: Pair<String, CopyFact>) =
            ChannelCopies.order(copies, { "Ziggo Sport 2 " + it.substringBefore('#') }, maxTier = 5, fact = { known.toMap()[it] ?: CopyFact() }, home = home)
        // Full HD under the name 8K: it keeps its place next to copies that have not played, and goes after a real 4K one.
        assertEquals(copies, order(null, "8K" to CopyFact(1080)))
        assertEquals(listOf("4K", "8K#2", "8K", "FHD"), order(null, "8K" to CopyFact(1080), "4K" to CopyFact(2160)))
        // The viewer's language before the picture; one in another language last.
        assertEquals(listOf("8K#2", "4K", "FHD", "8K"), order("nl", "8K" to CopyFact(spoken = "en")))
        assertEquals(listOf("FHD", "8K#2", "4K", "8K"), order("nl", "8K" to CopyFact(spoken = "en"), "FHD" to CopyFact(spoken = "nl"), "4K" to CopyFact(heard = listOf("nl", "en"))))
        assertEquals(4, CopyFact(CopyFact.lines(3840, 1600)).tier)
        assertEquals(3, CopyFact(CopyFact.lines(1920, 1080)).tier)
    }

    @Test fun copiesWithOneNameAreToldApart() {
        assertEquals(listOf("A 8K", "A 8K#2", "A HD"), ChannelCopies.marks(listOf("A 8K", "A 8K", "A HD")))
        assertEquals(listOf("8K", "8K (2)", "HD"), ChannelCopies.apart(listOf("8K", "8K", "HD")))
        assertEquals("Full HD", ChannelCopies.label(ChannelCopies.quality("Ziggo Sport 2 8K"), "Standard", "backup", real = 3))
    }

    @Test fun theOtherCommentaryOfAChannel() {
        fun v(id: Long, spoken: String?) = ChannelVersion(ChannelEntity(id = id, name = "Z $id", search = "", logo = null, groupId = "g", epgId = null, num = 1, sort = 1, archive = false, gen = 0), "8K", 5, "Z $id", CopyFact(spoken = spoken))
        val list = listOf(v(1, "nl"), v(2, "en"), v(3, "en"), v(4, null))
        assertEquals(listOf(2L), ChannelVersion.otherLanguages(list, list[0]).map { it.copy.id })
        assertEquals(listOf(1L), ChannelVersion.otherLanguages(list, list[1]).map { it.copy.id })
        assertTrue(list[1].foreignTo(list[0])); assertTrue(!list[3].foreignTo(list[0]))
    }
}
