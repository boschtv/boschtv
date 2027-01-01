package nl.boschtv.tv

import nl.boschtv.tv.core.Language
import nl.boschtv.tv.core.Mark
import nl.boschtv.tv.data.COPY
import nl.boschtv.tv.data.SAME
import nl.boschtv.tv.data.Version
import nl.boschtv.tv.data.dubbedIn
import nl.boschtv.tv.data.soundOf
import nl.boschtv.tv.data.versionParts
import nl.boschtv.tv.data.yearApart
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
        assertEquals(listOf("2;mkv;4K;same", "3;mp4;copy;en", "4;mkv;copy;en Dolby Vision"), out)
    }

    @Test fun aMultiOrOtherLanguage4kIsNotMarked() {
        val out = filmAlts(main, listOf(Listing(2, Language.DUTCH, false, "4K"), Listing(5, Language.FLEMISH, true, "Dolby Vision")), 4)
        assertEquals(listOf("2;;4K", "5;;Dolby Vision"), out)
    }

    /** "MULTI" is what the provider says a file is: those copies say so, a plain one is never a guess. */
    @Test fun multiCopiesAreNamedAsTheProviderDoes() {
        val multi = Listing(2, Language.DUTCH, false, null, multi = true)
        assertEquals(listOf("2;;copy;multi", "3;;4K;multi", "4;;copy;multi HEVC", "5;;copy;"),
            filmAlts(main, listOf(multi, multi.copy(id = 3, quality = "4K"), multi.copy(id = 4, quality = "HEVC"), Listing(5, Language.DUTCH, false, null)), 4))
        // The one that plays says so too: with Dutch first it comes before an English listing.
        assertEquals(listOf("2;;main;multi", "3;;4K;multi", "4;;en", "5;;copy;"),
            filmAlts(multi, listOf(multi.copy(id = 3, quality = "4K"), Listing(4, Language.ENGLISH, true, null, lang = 1), Listing(5, Language.DUTCH, false, null)), 4))
        val playing = listOf(Version(2, null, "original", "multi"), Version(6, null, "4K"))
        assertEquals(listOf("multi" to "", "" to "4K"), listOf(0, 1).map { versionParts(playing, it) })
        val all = listOf(Version(1, null, "original"), Version(3, null, "4K", "multi"), Version(2, null, COPY, "multi"), Version(4, null, COPY, "multi HEVC"))
        assertEquals(listOf("multi" to "4K", "multi" to "", "multi" to "HEVC"), listOf(1, 2, 3).map { versionParts(all, it) })
    }

    @Test fun nothingIsMarkedWhenThePlayingListingNamesNoLanguage() {
        assertEquals(listOf("2;;4K"), filmAlts(main.copy(labelled = false), listOf(Listing(2, Language.DUTCH, true, "4K")), 4))
    }

    /** A Dutch copy of a film is in English as well: the English one is no button, but stays in the player's list. */
    @Test fun anotherLanguageIsAChoiceOnlyWhereItSoundsDifferent() {
        val en = Listing(2, Language.ENGLISH, true, null, lang = 1)
        assertEquals(listOf("2;;copy;en"), filmAlts(main, listOf(en), 4))
        assertEquals(listOf("2;;copy;nl"), filmAlts(main.copy(language = Language.ENGLISH), listOf(en.copy(language = Language.DUTCH)), 4))
        // Dubbed without saying so: German, and children's films.
        assertEquals(listOf("2;;en"), filmAlts(main.copy(language = Language.GERMAN), listOf(en), 4))
        assertEquals(listOf("2;;de"), filmAlts(main, listOf(en.copy(language = Language.GERMAN)), 4))
        assertEquals(listOf("2;;en"), filmAlts(main, listOf(en), 4, children = true))
        // The Dutch copy says it is dubbed, or says nothing at all.
        assertEquals(listOf("2;;en"), filmAlts(main.copy(dubbed = true), listOf(en), 4))
        assertEquals(listOf("2;;en"), filmAlts(main.copy(labelled = false), listOf(en), 4))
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

    /** What is heard in the version that plays, and the language a dub is in. */
    @Test fun soundOfTheVersionThatPlays() {
        val all = listOf(Version(1, null, "dub:fa"), Version(2, null, "4K", SAME), Version(3, null, "4K"), Version(4, null, "original"))
        assertEquals(listOf("dub:fa", "dub:fa", null, "original", null), listOf(0, 1, 2, 3, 9).map { soundOf(all, it) })
        // A copy the provider says nothing about, or only its quality, is the title's own one elsewhere.
        val copies = listOf(Version(1, null, "sub:fa"), Version(2, null, COPY, ""), Version(3, null, COPY, "4K"), Version(4, null, COPY, "dub:fa"), Version(5, null, COPY, "multi"))
        assertEquals(listOf(copies[0].sound, copies[0].sound, "dub:fa"), listOf(1, 2, 3).map { soundOf(copies, it) })
        assertEquals(copies[4].sound, soundOf(copies, 4))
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
