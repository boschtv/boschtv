package nl.boschtv.tv

import nl.boschtv.tv.core.Language
import nl.boschtv.tv.core.Mark
import nl.boschtv.tv.data.COPY
import nl.boschtv.tv.data.SAME
import nl.boschtv.tv.data.Version
import nl.boschtv.tv.data.dubbedIn
import nl.boschtv.tv.data.soundOf
import nl.boschtv.tv.data.yearApart
import nl.boschtv.tv.data.otherSounds
import nl.boschtv.tv.core.SubtitleCheck
import nl.boschtv.tv.core.TrackInfo
import nl.boschtv.tv.data.Listing
import nl.boschtv.tv.data.filmAlts
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SharperVersionTest {
    private val main = Listing(1, Language.DUTCH, true, null)

    @Test fun aFilmIn4kFromAListingForTheSameLanguageIsMarked() {
        val out = filmAlts(main, listOf(Listing(2, Language.DUTCH, true, "4K", container = "mkv"), Listing(3, Language.ENGLISH, true, null, lang = 1, container = "mp4"),
            Listing(4, Language.ENGLISH, true, "Dolby Vision", lang = 1, container = "mkv")), 4)
        assertEquals(listOf("2;mkv;4K;same", "3;mp4;en", "4;mkv;copy;en Dolby Vision"), out)
    }

    @Test fun aMultiOrOtherLanguage4kIsNotMarked() {
        val out = filmAlts(main, listOf(Listing(2, Language.DUTCH, false, "4K"), Listing(5, Language.FLEMISH, true, "Dolby Vision")), 4)
        assertEquals(listOf("2;;4K", "5;;Dolby Vision"), out)
    }

    @Test fun nothingIsMarkedWhenThePlayingListingNamesNoLanguage() {
        assertEquals(listOf("2;;4K"), filmAlts(main.copy(labelled = false), listOf(Listing(2, Language.DUTCH, true, "4K")), 4))
    }

    /** "2026 Movies (Sub)" and "(Dub)" of one film: both can be chosen, and each says what it is. */
    @Test fun dubbedAndSubtitledCopiesAreVersions() {
        val sub = Listing(1, Language.PERSIAN, true, null, Mark.SUB)
        val dub = Listing(2, Language.PERSIAN, true, null, Mark.DUB)
        assertEquals(listOf("1;;main;sub:fa", "2;;dub:fa"), filmAlts(sub, listOf(dub, dub.copy(quality = "4K")), 4).take(2))
        assertEquals(listOf("1;;main;sub:fa", "3;;original"), filmAlts(sub, listOf(Listing(3, Language.PERSIAN, true, null)), 4))
        // Without a mark on either there is nothing to say: the lists stay as they were.
        assertEquals(listOf("9;;copy;"), filmAlts(main, listOf(main.copy(id = 9)), 4))
    }

    /** What the player offers under Audio: every other sound once, and nothing when no version is dubbed. */
    @Test fun soundOfOtherVersions() {
        val sub = Version(1, null, "sub:fa"); val dub = Version(2, null, "dub:fa"); val dub4k = Version(3, null, COPY, "dub:fa 4K")
        assertEquals(listOf(1), otherSounds(listOf(sub, dub, dub4k), 0))
        assertEquals(listOf(0), otherSounds(listOf(sub, dub, dub4k), 1))
        assertEquals("original", Version(4, null, "original").sound)
        assertEquals(null, Version(5, null, "4K").sound)
        assertEquals(emptyList<Int>(), otherSounds(listOf(Version(1, null, "original"), Version(2, null, "en"), Version(3, null, "4K")), 0))
    }

    /** What is heard in the version that plays, and the language a dub is in. */
    @Test fun soundOfTheVersionThatPlays() {
        val all = listOf(Version(1, null, "dub:fa"), Version(2, null, "4K", SAME), Version(3, null, "4K"), Version(4, null, "original"))
        assertEquals(listOf("dub:fa", "dub:fa", null, "original", null), listOf(0, 1, 2, 3, 9).map { soundOf(all, it) })
        assertEquals(listOf("fa", "nl", null, null), listOf("dub:fa", "dub", "original", null).map { dubbedIn(it) })
    }

    /** A subtitled and a dubbed copy that disagree by one year are one film; anything less sure stays as it is. */
    @Test fun aSubtitledAndADubbedCopyAYearApartAreOneFilm() {
        val sub = setOf<Mark?>(Mark.SUB); val dub = setOf<Mark?>(Mark.DUB)
        fun pairs(vararg of: Pair<String, Set<Mark?>>) = yearApart(linkedMapOf(*of))
        assertEquals(listOf("m:n:v for vendetta:2005" to "m:n:v for vendetta:2006"), pairs("m:n:v for vendetta:2006" to dub, "m:n:v for vendetta:2005" to sub))
        val none = emptyList<Pair<String, String>>()
        // Two subtitled ones, or one that says nothing: maybe a film and its remake.
        assertEquals(none, pairs("m:n:a:2005" to sub, "m:n:a:2006" to sub))
        assertEquals(none, pairs("m:n:a:2005" to setOf(null), "m:n:a:2006" to dub))
        assertEquals(none, pairs("m:n:a:2005" to sub + dub, "m:n:a:2006" to dub))
        // Further apart, three of one name, without a year, or known by number.
        assertEquals(none, pairs("m:n:a:2005" to sub, "m:n:a:2007" to dub))
        assertEquals(none, pairs("m:n:a:2005" to sub, "m:n:a:2006" to dub, "m:n:a:2007" to dub))
        assertEquals(none, pairs("m:n:a:0" to sub, "m:n:a:1" to dub))
        assertEquals(none, pairs("m:t1" to sub, "m:t2" to dub))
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
