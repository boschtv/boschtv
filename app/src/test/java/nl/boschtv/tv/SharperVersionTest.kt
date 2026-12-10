package nl.boschtv.tv

import nl.boschtv.tv.core.Lang
import nl.boschtv.tv.core.SubtitleCheck
import nl.boschtv.tv.core.TrackInfo
import nl.boschtv.tv.data.Listing
import nl.boschtv.tv.data.filmAlts
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SharperVersionTest {
    private val main = Listing(1, Lang.HOME, true, null)

    @Test fun aFilmIn4kFromAListingForTheSameLanguageIsMarked() {
        val out = filmAlts(listOf("2;mkv;4K", "3;mp4;en", "4;mkv;Dolby Vision"),
            main, listOf(Listing(2, Lang.HOME, true, "4K"), Listing(3, Lang.EN, true, null), Listing(4, Lang.EN, true, "Dolby Vision")))
        assertEquals(listOf("2;mkv;4K;same", "3;mp4;en", "4;mkv;Dolby Vision"), out)
    }

    @Test fun aMultiOrOtherLanguage4kIsNotMarked() {
        val out = filmAlts(listOf("2;mkv;4K", "5;mkv;Dolby Vision"),
            main, listOf(Listing(2, Lang.HOME, false, "4K"), Listing(5, Lang.REGIONAL, true, "Dolby Vision")))
        assertEquals(listOf("2;mkv;4K", "5;mkv;Dolby Vision"), out)
    }

    @Test fun nothingIsMarkedWhenThePlayingListingNamesNoLanguage() {
        val out = filmAlts(listOf("2;mkv;4K"), Listing(1, Lang.HOME, false, null), listOf(Listing(2, Lang.HOME, true, "4K")))
        assertEquals(listOf("2;mkv;4K"), out)
    }

    @Test fun copiesAreLeftAlone() {
        val out = filmAlts(listOf("2;;copy;en 4K"), main, listOf(Listing(2, Lang.HOME, true, "4K")))
        assertEquals(listOf("2;;copy;en 4K"), out)
    }

    private fun t(lang: String?, name: String? = null, forced: Boolean = false) = TrackInfo(lang, name, forced)

    @Test fun subtitlesInTheViewersLanguageFit() {
        assertTrue(SubtitleCheck.fits(listOf(t("eng"), t("dut")), "nl"))
        assertTrue(SubtitleCheck.fits(listOf(t("nld")), "nl"))
        assertTrue(SubtitleCheck.fits(listOf(t("nl-NL")), "nl"))
    }

    @Test fun aFileWithoutSubtitleTracksFits() {
        // Subtitles burned into the picture, as most single-language listings have them.
        assertTrue(SubtitleCheck.fits(emptyList(), "nl"))
    }

    @Test fun onlyOtherLanguagesDoNotFit() {
        assertFalse(SubtitleCheck.fits(listOf(t("eng"), t("ger"), t("fre")), "nl"))
    }

    @Test fun onlyForcedDutchDoesNotFit() {
        assertFalse(SubtitleCheck.fits(listOf(t("eng"), t("dut", forced = true)), "nl"))
    }

    @Test fun aTrackOfUnknownLanguageGetsTheBenefitOfTheDoubt() {
        assertTrue(SubtitleCheck.fits(listOf(t("eng"), t(null)), "nl"))
        assertTrue(SubtitleCheck.fits(listOf(t("und", "Nederlands")), "nl"))
        assertFalse(SubtitleCheck.fits(listOf(t("eng"), t(null, "English")), "nl"))
    }
}
