package nl.boschtv.tv.core

/**
 * Whether a sharper version of a film or episode has the viewer's subtitles. Providers mostly burn the
 * subtitles of a listing made for one language into the picture; such a file has no subtitle tracks at all
 * and is taken as it comes (it was chosen because its listing is for exactly that language). A file that
 * does carry subtitle tracks, but none in the viewer's language (or only forced ones, which translate just
 * the odd foreign line), is a release for somebody else: the regular version plays instead.
 */
object SubtitleCheck {
    private val bibliographic = mapOf("dut" to "nld", "ger" to "deu", "fre" to "fra", "chi" to "zho", "per" to "fas", "cze" to "ces", "gre" to "ell", "rum" to "ron", "slo" to "slk", "alb" to "sqi", "arm" to "hye", "baq" to "eus", "bur" to "mya", "geo" to "kat", "ice" to "isl", "mac" to "mkd", "mao" to "mri", "may" to "msa", "wel" to "cym", "tib" to "bod")

    /** "nl", "nl-NL", "nld", "dut" all become "nld"; null for no language or "und". */
    fun norm(code: String?): String? {
        val c = code?.trim()?.lowercase()?.substringBefore('-')?.substringBefore('_')?.ifBlank { null } ?: return null
        if (c == "und" || c == "mul" || c == "zxx") return null
        if (c.length == 3) return bibliographic[c] ?: c
        return runCatching { java.util.Locale(c).isO3Language }.getOrNull()?.ifBlank { null } ?: c
    }

    /** [want]: the viewer's language ("nl"). */
    fun fits(tracks: List<TrackInfo>, want: String): Boolean {
        if (tracks.isEmpty()) return true
        val w = norm(want) ?: return true
        val full = tracks.filter { !it.forced }
        if (full.any { norm(it.language) == w }) return true
        // A track whose language the file does not say may well be the right one: not enough to switch on.
        return full.any { norm(it.language) == null && !labelledOther(it.name, w) }
    }

    /** The track's own name says a language, and not the wanted one ("English", "Deutsch"). */
    private fun labelledOther(name: String?, w: String): Boolean {
        val n = name?.trim()?.lowercase()?.ifBlank { null } ?: return false
        val named = java.util.Locale.getAvailableLocales().firstOrNull { l ->
            l.language.isNotEmpty() && (l.getDisplayLanguage(java.util.Locale.ENGLISH).lowercase() == n || l.getDisplayLanguage(l).lowercase() == n)
        } ?: return false
        return norm(named.language) != w
    }
}
