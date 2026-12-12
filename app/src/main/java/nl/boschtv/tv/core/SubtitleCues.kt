package nl.boschtv.tv.core

/** One subtitle line: shown from [startMs] until [endMs]. [text] keeps <i>, <b> and <u> tags; other markup is gone. */
data class SubCue(val startMs: Long, val endMs: Long, val text: String)

/**
 * A subtitle file downloaded on its own (SRT, the format OpenSubtitles sends), with lookup by time.
 * The times can be shifted ([offsetMs], the viewer's timing correction) and stretched ([scale], when the
 * subtitles were made for a release at another frame rate: a 25 fps European copy runs 4% faster than
 * the 23.976 fps original, so its lines slowly drift away from a film that plays at the original speed).
 */
class SubtitleCues(val cues: List<SubCue>) {

    /** The lines on screen at [positionMs] of the film. */
    fun at(positionMs: Long, offsetMs: Long = 0, scale: Double = 1.0): List<SubCue> {
        if (cues.isEmpty()) return emptyList()
        // Film time -> subtitle time: undo the stretch and the shift.
        val t = ((positionMs - offsetMs) / scale).toLong()
        // The last cue that starts at or before t; lines overlap now and then, so look back a little.
        var lo = 0; var hi = cues.size - 1; var last = -1
        while (lo <= hi) {
            val mid = (lo + hi) ushr 1
            if (cues[mid].startMs <= t) { last = mid; lo = mid + 1 } else hi = mid - 1
        }
        if (last < 0) return emptyList()
        val out = ArrayList<SubCue>(2)
        var i = last
        while (i >= 0 && last - i < 8) {
            val c = cues[i]
            if (t < c.endMs) out.add(0, c)
            i--
        }
        return out
    }

    companion object {
        private val time = Regex("""(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})\s*-->\s*(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})""")
        private val keep = Regex("""(?i)</?(i|b|u)>""")
        private val tag = Regex("""<[^>]*>""")
        private val assTag = Regex("""\{\\[^}]*\}""")

        /** Reads an SRT file. Broken blocks are skipped; a file with no lines at all gives an empty list. */
        fun parseSrt(raw: String): SubtitleCues {
            val text = raw.removePrefix("\uFEFF").replace("\r\n", "\n").replace('\r', '\n')
            val out = ArrayList<SubCue>()
            for (block in text.split(Regex("""\n\s*\n"""))) {
                val lines = block.trim('\n').lines()
                val at = lines.indexOfFirst { time.containsMatchIn(it) }
                if (at < 0) continue
                val m = time.find(lines[at])!!.groupValues
                val start = ms(m[1], m[2], m[3], m[4]); val end = ms(m[5], m[6], m[7], m[8])
                val body = lines.drop(at + 1).joinToString("\n") { clean(it) }.trim()
                if (body.isEmpty() || end <= start) continue
                out += SubCue(start, end, body)
            }
            out.sortBy { it.startMs }
            return SubtitleCues(out)
        }

        /**
         * How much to stretch subtitles made at [subFps] for a film playing at [fileFps]; 1.0 when either is
         * unknown or they are the same rate (23.976 and 24 count as the same film speed).
         */
        fun scale(subFps: Double?, fileFps: Double?): Double {
            if (subFps == null || fileFps == null || subFps <= 0 || fileFps <= 0) return 1.0
            val a = speed(subFps); val b = speed(fileFps)
            if (a == b) return 1.0
            return a / b
        }

        /** Frame rates that mean the same playing speed: film (23.976/24), PAL (25), and their doubles. */
        private fun speed(fps: Double): Double = when {
            fps in 23.5..24.5 || fps in 47.0..49.0 -> 24.0
            fps in 24.5..25.5 || fps in 49.0..51.0 -> 25.0
            else -> fps
        }

        private fun ms(h: String, m: String, s: String, f: String): Long =
            ((h.toLong() * 60 + m.toLong()) * 60 + s.toLong()) * 1000 + f.padEnd(3, '0').take(3).toLong()

        /** Keeps <i>, <b>, <u>; drops fonts, colours and positioning ({\an8}). */
        private fun clean(line: String): String {
            val kept = keep.replace(line) { "\u0001${it.value.lowercase().trim('<', '>')}\u0002" }
            return tag.replace(assTag.replace(kept, ""), "").replace("\u0001", "<").replace("\u0002", ">").trim()
        }
    }
}
