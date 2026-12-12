package nl.boschtv.tv.core

import kotlin.math.ln

/** One subtitle file OpenSubtitles offers for a film or episode. */
data class SubCandidate(
    val fileId: Long,
    val language: String,
    val release: String,
    val fps: Double?,
    val downloads: Int,
    val trusted: Boolean,
    val hearingImpaired: Boolean = false,
    /** Made by a machine, or covering only the foreign-language bits: never picked. */
    val machine: Boolean = false,
    val foreignOnly: Boolean = false,
)

/**
 * Which of OpenSubtitles' files to take. Two bars:
 *  - [best]: the most likely good one, for a file that has no subtitles in the viewer's language at all
 *    (anything decent beats nothing).
 *  - [good]: only one we trust to fit a sharper version, so the 4K picture can stay instead of going back
 *    to the regular file that has the subtitles for sure: the frame rate must match (otherwise the lines
 *    drift) and enough people must have used it, or a trusted uploader made it.
 */
object SubtitlePick {
    private const val GOOD_DOWNLOADS = 50

    fun best(all: List<SubCandidate>, fileFps: Double?, quality: String?): SubCandidate? =
        all.filter(::usable).maxByOrNull { score(it, fileFps, quality) }

    fun good(all: List<SubCandidate>, fileFps: Double?, quality: String?): SubCandidate? =
        all.filter { usable(it) && fpsFits(it.fps, fileFps) && (it.trusted || it.downloads >= GOOD_DOWNLOADS) }
            .maxByOrNull { score(it, fileFps, quality) }

    /** Everything worth offering when the viewer picks for themselves, the likeliest first. */
    fun ranked(all: List<SubCandidate>, fileFps: Double?, quality: String?): List<SubCandidate> =
        all.filter(::usable).sortedByDescending { score(it, fileFps, quality) }

    private fun usable(c: SubCandidate) = !c.machine && !c.foreignOnly

    /** Same playing speed, or the subtitles do not say and the film is at film speed (the usual case). */
    fun fpsFits(subFps: Double?, fileFps: Double?): Boolean {
        val f = fileFps?.takeIf { it > 0 } ?: return true
        val s = subFps?.takeIf { it > 0 } ?: return f in 23.5..24.5 || f in 47.0..49.0
        return SubtitleCues.scale(s, f) == 1.0
    }

    private fun score(c: SubCandidate, fileFps: Double?, quality: String?): Double {
        var s = ln(1.0 + c.downloads)
        if (c.trusted) s += 2.0
        if (c.hearingImpaired) s -= 1.0   // sound descriptions most viewers do not want
        if (fileFps != null && fileFps > 0) s += if (fpsFits(c.fps, fileFps)) 2.0 else -3.0
        s += releaseMatch(c.release, quality)
        return s
    }

    /** A release of the same kind as the playing file (a 4K web copy for a 4K web copy) is more likely to line up. */
    private fun releaseMatch(release: String, quality: String?): Double {
        val r = release.lowercase()
        val uhd = Regex("""2160p|\buhd\b|\b4k\b""").containsMatchIn(r)
        return when (quality) {
            "4K", "Dolby Vision", "8K" -> if (uhd) 1.5 else 0.0
            else -> if (uhd) -0.5 else 0.0
        }
    }
}
