package nl.boschtv.tv

import nl.boschtv.tv.data.AudioSplit
import nl.boschtv.tv.data.COPY
import nl.boschtv.tv.data.OtherSound
import nl.boschtv.tv.data.SAME
import nl.boschtv.tv.data.Version
import nl.boschtv.tv.data.splitByAudio
import nl.boschtv.tv.data.spokenIn
import org.junit.Assert.assertEquals
import org.junit.Test

class AudioSplitTest {
    private val sub = Version(1, null, "sub:fa")
    private val dub = Version(2, null, "dub:fa")
    private val dub4k = Version(3, null, COPY, "dub:fa 4K")
    private val original = Version(4, null, "original")

    private fun split(all: List<Version>, playing: Int, track: String?, tracks: List<String>, wanted: List<String>,
        heard: (Int) -> Set<String> = { emptySet() }, uhd: Boolean = true, made: String? = null) = splitByAudio(all, playing, track, tracks, heard, wanted, made) { uhd }

    @Test fun aDubIsAnotherSoundAndItsCopiesAreItsVersions() {
        val all = listOf(sub, dub, dub4k, original)
        // The original sound plays: its copies are the versions, the dub is one line, in its sharpest copy.
        assertEquals(AudioSplit(listOf(0, 3), listOf(OtherSound(2, "fas"))), split(all, 0, null, emptyList(), listOf("fas", "eng")))
        // A screen without 4K gets the regular one.
        assertEquals(listOf(OtherSound(1, "fas")), split(all, 0, null, emptyList(), listOf("fas"), uhd = false).others)
        // The dub plays: the other way around.
        assertEquals(AudioSplit(listOf(1, 2), listOf(OtherSound(0, null))), split(all, 1, "fas", listOf("fas"), listOf("fas")))
    }

    @Test fun aLanguageIsOneLineWhetherATrackOrAFile() {
        val all = listOf(Version(1, null, "nl"), Version(2, null, "4K", SAME), Version(3, null, "en"), Version(4, null, COPY, "en 4K"))
        val mine = listOf("nld", "eng")
        assertEquals(AudioSplit(listOf(0, 1), listOf(OtherSound(3, "eng"))), split(all, 0, "nld", listOf("nld"), mine))
        // The Dutch file has English sound as well: no second line for it.
        assertEquals(emptyList<OtherSound>(), split(all, 0, "nld", listOf("nld", "eng"), mine).others)
        // That track plays: the English files are copies of what is heard.
        assertEquals(AudioSplit(listOf(0, 1, 2, 3), emptyList()), split(all, 0, "eng", listOf("nld", "eng"), mine))
    }

    @Test fun whatAFileTurnedOutToHaveBeatsWhatTheProviderSays() {
        val all = listOf(Version(1, null, "nl"), Version(2, null, "en"), Version(3, null, COPY, "multi"))
        val heard = listOf(setOf("eng"), setOf("eng"), linkedSetOf("eng", "nld", "fra"))
        // "Dutch" with English sound: the same sound as the English one, and Dutch is in the one with several.
        assertEquals(AudioSplit(listOf(0, 1, 2), listOf(OtherSound(2, "nld"))), split(all, 0, "eng", listOf("eng"), listOf("nld", "eng"), { heard[it] }))
    }

    @Test fun itsOwnSoundAndTheLanguageItWasMadeInAreOneLine() {
        val all = listOf(sub, Version(5, null, "en"), dub)
        val mine = listOf("fas", "eng")
        // Not known what it was made in: the subtitled copy and the English one stay apart.
        assertEquals(AudioSplit(listOf(0), listOf(OtherSound(1, "eng"), OtherSound(2, "fas"))), split(all, 0, null, emptyList(), mine))
        // An English film: one sound in two versions, whichever of them plays.
        val both = AudioSplit(listOf(0, 1), listOf(OtherSound(2, "fas")))
        assertEquals(both, split(all, 0, null, emptyList(), mine, made = "eng"))
        assertEquals(both, split(all, 1, "eng", listOf("eng"), mine, made = "eng"))
        assertEquals(AudioSplit(listOf(2), listOf(OtherSound(0, "eng"))), split(all, 2, "fas", listOf("fas"), mine, made = "eng"))
        // A Korean one: English is a sound of its own.
        assertEquals(listOf(OtherSound(1, "eng"), OtherSound(2, "fas")), split(all, 0, null, emptyList(), mine, made = "kor").others)
    }

    @Test fun nothingPlaysYet() {
        assertEquals(AudioSplit(listOf(0, 1), emptyList()), split(listOf(sub, dub), -1, null, emptyList(), emptyList()))
    }

    @Test fun languageOfASound() {
        assertEquals(listOf("fas", "nld", "eng", null, null), listOf("dub:fa", "dub", "en", "original", null).map { spokenIn(it) })
        assertEquals(listOf("original", null, "original"), listOf("original", "4K", "sub:fa").map { Version(1, null, it).sound })
    }
}
