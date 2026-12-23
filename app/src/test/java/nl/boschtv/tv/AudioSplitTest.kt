package nl.boschtv.tv

import nl.boschtv.tv.data.AudioSplit
import nl.boschtv.tv.data.COPY
import nl.boschtv.tv.data.OtherSound
import nl.boschtv.tv.data.PictureSubs
import nl.boschtv.tv.data.SAME
import nl.boschtv.tv.data.SubsAt
import nl.boschtv.tv.data.Version
import nl.boschtv.tv.data.pictureSubs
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

    @Test fun aDubWithTheOriginalSoundBesideItIsStillWhereTheDubIsHeard() {
        val heard = listOf(setOf("eng"), setOf("fas", "eng"))
        // Also for a viewer who does not follow Persian: the line does not go once the file has played.
        assertEquals(AudioSplit(listOf(0, 1), listOf(OtherSound(1, "fas"))), split(listOf(sub, dub), 0, "eng", listOf("eng"), listOf("nld", "eng"), { heard[it] }, made = "eng"))
    }

    private fun subs(all: List<Version>, playing: Int, versions: List<Int>, spoken: String?, heard: (Int) -> Set<String> = { emptySet() },
        texts: (Int) -> Set<String> = { emptySet() }, uhd: Boolean = true) = pictureSubs(all, playing, versions, spoken, heard, texts) { uhd }

    @Test fun subtitlesInThePictureAreAChoiceOfTheirOwn() {
        val plain = Version(5, null, "en")
        val sub4k = Version(6, null, COPY, "sub:fa 4K")
        val all = listOf(sub, dub, dub4k, plain, sub4k)
        // Off: the plain English file first, then a dub that may have the original sound beside it.
        assertEquals(PictureSubs("fa", listOf(0, 4), listOf(3, 2, 1), emptyList()), subs(all, 0, listOf(0, 3, 4), "eng"))
        // The plain one plays: the subtitled picture is offered, in its sharpest copy.
        assertEquals(PictureSubs(null, listOf(3), emptyList(), listOf(SubsAt(4, "fa"))), subs(all, 3, listOf(0, 3, 4), "eng"))
        assertEquals(listOf(SubsAt(0, "fa")), subs(all, 3, listOf(0, 3, 4), "eng", uhd = false).others)
        // Dubs that played and have no English: no way without them. The same while the sound is not known.
        assertEquals(emptyList<Int>(), subs(all, 0, listOf(0, 4), "eng", { if (it == 1 || it == 2) setOf("fas") else emptySet() }).without)
        assertEquals(emptyList<Int>(), subs(all, 0, listOf(0, 4), null).without)
        // A dub that turned out to have it is a version with this sound, without them.
        assertEquals(listOf(1), subs(listOf(sub, dub), 0, listOf(0, 1), "eng", { if (it == 1) setOf("fas", "eng") else setOf("eng") }).without)
    }

    @Test fun aTrackIsNotInThePictureAndACopyIsWhatItsOriginalIs() {
        val all = listOf(sub, Version(7, null, COPY, ""), Version(8, null, "4K", SAME), Version(9, null, "other"))
        assertEquals(PictureSubs("fa", listOf(0, 1, 2, 3), emptyList(), emptyList()), subs(all, 1, listOf(0, 1, 2, 3), "eng"))
        // The file has Persian as a track after all: that is the one to switch off.
        assertEquals(null, subs(all, 0, listOf(0), "eng", texts = { setOf("fas") }).here)
    }

    @Test fun nothingPlaysYet() {
        assertEquals(AudioSplit(listOf(0, 1), emptyList()), split(listOf(sub, dub), -1, null, emptyList(), emptyList()))
    }

    @Test fun languageOfASound() {
        assertEquals(listOf("fas", "nld", "eng", null, null), listOf("dub:fa", "dub", "en", "original", null).map { spokenIn(it) })
        assertEquals(listOf("original", null, "original"), listOf("original", "4K", "sub:fa").map { Version(1, null, it).sound })
    }
}
