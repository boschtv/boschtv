package nl.boschtv.tv.core

import java.text.Normalizer

/**
 * Language / country labels in provider names. Providers write them in many ways:
 * "┃NL┃ NETFLIX", "|NL| Films", "[NL] Drama", "(NL) Kids", "NL: Movies", "NL | News", "Movies | NL",
 * "Movies [EN]", or as words: "Dutch Movies", "Nederlandse films", "German Cinema". Which codes and
 * words mean which language is in [Language].
 */
object Tags {
    // Explicit tag syntax: whatever sits between the bars or brackets is meant as a label.
    private val bar = Regex("""^\s*[┃|]\s*([^┃|]{1,14}?)\s*[┃|]""")
    private val bracket = Regex("""^\s*[\[(]\s*([A-Za-z]{2,5})\s*[\])]""")
    // A code and then the heavy bar, with none in front: "NL┃ Landman", "CA FR┃ TVA". That bar is never
    // part of a title, so whatever sits before it is meant as a label, just like "┃NL┃ Landman". One
    // label has a bar of its own: "VO|STFR┃ Landman", French for the original sound with French subtitles.
    private val lead = Regex("""^\s*([^┃|\s\[(][^┃|]{0,13}?|VO\|ST[A-Z]{0,4})\s*┃\s*""")
    // Looser forms: only accepted when the code is a known language, so "FBI: Most Wanted" stays a title.
    private val prefix = Regex("""^\s*([A-Z]{2,5})\s*(?:[|\-–•▎]\s|:\s*)""")
    private val suffix = Regex("""(?:\s[|┃\-–]\s*|\s[\[(])([A-Z]{2,5})[\])]?\s*$""")
    private val anyBar = Regex("""[┃|]\s*[^┃|]{1,14}?\s*[┃|]""")
    // The loosest form, a code and a space: "NL Landman", "DE Landman", "MULTI Landman".
    private val bare = Regex("""^\s*([A-Z]{2,5})\s+(?=\S)""")
    private val lower = Regex("""\p{Ll}""")

    /** A listing that carries several languages at once ("MULTI Landman"): a label, but no language. */
    const val MULTI = "MULTI"

    /** Labels that are not a country at all (PPV, UCL, 4K…): treated as no label. */
    private val notCountries = setOf("PPV", "UCL", "VIP", "VOD", "UHD", "4K", "8K", "HD", "FHD", "SD", "3D", "TOP", "NEW", "TV", "HEVC", "24/7", "LIVE", MULTI)

    /**
     * Codes that are also ordinary words at the start of a title ("IT Chapter Two", "US Marshals",
     * "NO Time to Die"): only read as a label with a separator ("IT: …", "┃IT┃ …"), never bare.
     * Longer codes are words too ("HOLLAND", "DUTCH", "HINDI"), so the bare form only takes two or three letters.
     */
    private val notBare = setOf("IT", "US", "IS", "NO", "IN", "ID", "MY", "AL", "BE", "CA", "BA", "SI", "AT", "AF", "KU", "PH", "AR", "ME", "SO", "FA", "AZ", "IL", "VE")

    /**
     * A code and a space, read as a label only when that cannot be part of the title. The rest of the
     * name must have small letters: "DE KAMPIOENEN" (all capitals) is a Dutch title, "DE Landman" is German.
     */
    private fun bareCode(name: String): String? {
        val m = bare.find(name) ?: return null
        val code = m.groupValues[1]
        if (code == MULTI) return code
        if (code.length > 3 || code in notBare || code !in Language.allCodes) return null
        return code.takeIf { lower.containsMatchIn(name.substring(m.range.last + 1)) }
    }

    /** Upper-cased label, or null when the name has none. */
    fun of(name: String): String? {
        (bar.find(name) ?: lead.find(name) ?: bracket.find(name))?.let { return it.groupValues[1].trim().uppercase() }
        prefix.find(name)?.groupValues?.get(1)?.uppercase()?.let { if (it in Language.allCodes || it == MULTI) return it }
        bareCode(name)?.let { return it }
        suffix.find(name)?.groupValues?.get(1)?.uppercase()?.let { if (it in Language.allCodes || it == MULTI) return it }
        return null
    }

    /** The language a label stands for; [Language.OTHER] for an unknown country code, null for no label. */
    fun language(tag: String?): Language? = when {
        tag == null || tag in notCountries -> null
        // "FR-4K", "TR-3D": a language with a quality behind it.
        else -> Language.ofCode(tag) ?: Language.ofCode(tag.substringBefore('-')) ?: Language.ofWords(tag) ?: if (tag.length <= 3 && tag.all { it.isLetter() }) Language.OTHER else null
    }

    /** Removes every tag marker from a name. */
    fun strip(name: String): String {
        fun known(code: String) = code.uppercase().let { it in Language.allCodes || it == MULTI }
        // Labels can come two at a time: "NL┃ ┃NL┃ Cooper & Fry", "NL┃ [NL] Landman", "[NL] ┃NL┃ Landman".
        // After the first, only a language goes, so "NL┃ UFC ┃ WWE" keeps "UFC WWE".
        var n = lead.replace(name, "")
        while (true) {
            val m = bracket.find(n) ?: lead.find(n)?.takeIf { known(it.groupValues[1].trim()) } ?: break
            n = n.removeRange(m.range).trimStart()
        }
        if (bar.containsMatchIn(n)) return anyBar.replace(n, " ").replace('┃', ' ').trim()
        var s = n
        prefix.find(s)?.let { if (known(it.groupValues[1])) s = s.removeRange(it.range) }
        // "MULTI NL Landman": strip every bare label in front, not just the first.
        while (true) { val m = bare.find(s) ?: break; if (bareCode(s) == null) break; s = s.removeRange(m.range) }
        suffix.find(s)?.let { if (known(it.groupValues[1])) s = s.removeRange(it.range) }
        return s.replace('┃', ' ').trim()
    }
}

/**
 * What a provider says it did to a copy: put subtitles in the picture ("(Sub)", "ˢᵘᵇ") or replaced its
 * sound ("(Dub)", "ᵈᵘᵇ"). In which language it does not say: that of its own catalog ([ProviderProfile.base]).
 */
enum class Mark {
    SUB, DUB;

    companion object {
        private val dub = Regex("""(?i)[(\[]\s*dub(?:bed)?\s*[)\]]|ᵈᵘᵇ""")
        private val sub = Regex("""(?i)[(\[]\s*sub(?:s|bed|titled)?\s*[)\]]|ˢᵘᵇ""")

        fun of(name: String): Mark? = when {
            dub.containsMatchIn(name) -> DUB
            sub.containsMatchIn(name) -> SUB
            else -> null
        }

        fun strip(name: String) = sub.replace(dub.replace(name, " "), " ")
    }
}

data class CleanTitle(val name: String, val year: Int?, val dubbed: Boolean, val quality: String?, val mark: Mark? = null)

object Titles {
    private val dub = Regex("""(?i)nl[ -]?gesproken|nl[ -]audio|vlaams gesproken""")
    private val uhd = Regex("""(?i)\b(4k|uhd|2160p)\b""")
    private val dolby = Regex("""(?i)\bdolby(\s+vision)?\b""")
    private val hevc = Regex("""(?i)\b(hevc|x265|h265)\b""")
    private val yearParen = Regex("""[(\[]\s*((?:19|20)\d{2})(?:\s*[-–~]\s*(?:(?:19|20)\d{2})?)?\s*[)\]]""")
    private val yearTail = Regex("""\s[-–]\s*((?:19|20)\d{2})\s*$""")
    private val square = Regex("""\[[^\]]*]""")
    private val capsParen = Regex("""\((?=[^)]*[A-Z])[A-Z0-9+ \-]{2,16}\)""")
    private val dubParen = Regex("""(?i)\([^)]*gesproken[^)]*\)""")
    // Not the mark that keeps two Persian letters apart inside a word.
    private val junk = Regex("""(?!\u200C)[\p{So}\p{Sk}\p{Lm}\p{Cf}]""")
    private val arabic = Regex("""[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]""")
    private val latin = Regex("""[A-Za-z]""")
    // "Klute - کلوت": the same title once more, in the provider's own script.
    private val otherScript = Regex("""\s[-–]\s*[^A-Za-z–-]*[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF][^A-Za-z]*$""")
    // "1356 تلافی", "پی 22 1393", "کلاه قرمزی 1397~1388": the year by the Persian calendar, 621 years behind.
    private val persianYears = Regex("""^(1[34]\d{2})(?:\s*[~-]\s*(1[34]\d{2}))?\s+(?=\S)|\s+[(]?(1[34]\d{2})(?:\s*[~-]\s*(1[34]\d{2}))?[)]?$""")
    // "1. The Shawshank Redemption", "12.Angry Men": its place in the list, never "2.0" or "12.12: The Day".
    private val rank = Regex("""^\d{1,3}\.(?:\s+|(?=\p{L}))(?=\S)""")
    private val spaces = Regex("""\s{2,}""")
    private val episodeCode = Regex("""(?i)^.*?\bS\d{1,3}\s?E\d{1,4}\b\s*[-–:]?\s*""")
    private val episodeCodeOnly = Regex("""(?i)\bS\d{1,3}\s?E\d{1,4}\b""")
    private val marks = Regex("""\p{Mn}+""")
    private val nonAlnum = Regex("""[^a-z0-9]+""")
    private val anyScript = Regex("""[^\p{L}\p{Nd}]+""")

    /** [ranked]: the title comes from a list in order ("IMDB Top 250"), where a number in front is its place. */
    fun clean(raw: String, ranked: Boolean = false): CleanTitle {
        val mark = Mark.of(raw)
        var s = Tags.strip(if (mark == null) raw else Mark.strip(raw))
        if (ranked) s = rank.replace(s, "")
        val dubbed = dub.containsMatchIn(s)
        val quality = when {
            dolby.containsMatchIn(s) -> "Dolby Vision"
            uhd.containsMatchIn(s) -> "4K"
            hevc.containsMatchIn(s) -> "HEVC"
            else -> null
        }
        var year = yearParen.findAll(s).lastOrNull()?.groupValues?.get(1)?.toIntOrNull()
        s = yearParen.replace(s, " ")
        s = square.replace(s, " ")
        s = dubParen.replace(s, " ")
        s = capsParen.replace(s, " ")
        s = uhd.replace(s, " ")
        s = dolby.replace(s, " ")
        s = hevc.replace(s, " ")
        s = junk.replace(s, " ")
        s = spaces.replace(s, " ").trim()
        if (year == null) yearTail.find(s)?.let { year = it.groupValues[1].toIntOrNull(); s = s.removeRange(it.range) }
        s = s.trim(' ', '-', '–', ':', '|').trim()
        if (arabic.containsMatchIn(s)) {
            otherScript.find(s)?.let { m ->
                if (latin.containsMatchIn(s.substring(0, m.range.first))) s = s.removeRange(m.range).trim()
            }
            if (arabic.containsMatchIn(s)) {
                val digits = westernDigits(s)
                persianYears.find(digits)?.let { m ->
                    s = digits.removeRange(m.range).trim()
                    // A series that ran for years counts from its first, whichever way round they are written.
                    if (year == null) year = m.groupValues.drop(1).mapNotNull { it.toIntOrNull() }.min() + 621
                }
            }
        }
        // Nothing left ("NL┃ [REC]"): the name without its label, rather than nothing at all.
        return CleanTitle(s.ifBlank { Tags.strip(raw).ifBlank { raw.substringAfterLast('┃').trim().ifBlank { raw.trim() } } }, year, dubbed, quality, mark)
    }

    fun channel(raw: String): String =
        spaces.replace(junk.replace(square.replace(Tags.strip(ChannelLabel.of(raw).rest), " "), " "), " ").trim().ifBlank { raw.trim() }

    /** "┃NL┃ Show (2026) - S01E02 - The title" -> "The title"; [fallback] when there is none. */
    fun episode(raw: String?, number: Int, fallback: (Int) -> String = { "Episode $it" }): String {
        val base = raw.orEmpty()
        val tail = if (episodeCode.containsMatchIn(base)) episodeCode.replace(base, "") else clean(base).name
        val t = spaces.replace(junk.replace(tail, " "), " ").trim()
        return t.ifBlank { fallback(number) }
    }

    /** "┃NL┃ Show (2026) - S01E02 - The title" -> "Show"; null when the title does not say which series it is of. */
    fun seriesOfEpisode(raw: String): String? {
        val code = episodeCodeOnly.find(raw) ?: return null
        val before = raw.substring(0, code.range.first).trim().trimEnd('-', '–', ':', '|', '.', ' ')
        return if (before.isEmpty()) null else clean(before).name
    }

    private val placeholderEpisode = Regex("""^(?:episode|episodio|episodi|aflevering|afl|folge|capitulo|chapter|part|deel|ep|e|قسمت|الحلقة|حلقة|bolum|серия|серія|епизод|эпизод|επεισοδιο)?\s*\d+$""")

    /** "Episodio 3", "Aflevering 3", "E03", "3": a name that says no more than the episode's number. */
    fun isPlaceholderEpisodeName(name: String): Boolean = fold(name).let { it.isBlank() || placeholderEpisode.matches(it) }

    /** Lower-case, accent-free, alphanumeric form used for search and de-duplication. */
    fun fold(s: String): String {
        val n = marks.replace(Normalizer.normalize(s.lowercase(), Normalizer.Form.NFD), "")
        val latin = nonAlnum.replace(n, " ").trim()
        // "پی 22": a name in another script keeps its own letters, or only its number would be left.
        if (latin.any { it in 'a'..'z' } || n.none { it.isLetter() }) return latin
        return anyScript.replace(plainScript(n), " ").trim()
    }

    /** One spelling where Arabic and Persian keyboards differ: "ي" and "ی", "ك" and "ک", "۳" and "3". */
    fun plainScript(s: String): String = westernDigits(s).replace('ي', 'ی').replace('ى', 'ی').replace('ك', 'ک')

    private fun westernDigits(s: String): String = buildString(s.length) {
        for (c in s) append(when (c) { in '۰'..'۹' -> '0' + (c - '۰'); in '٠'..'٩' -> '0' + (c - '٠'); else -> c })
    }

    /**
     * Whether TMDB's [names] for a title (in the viewer's language, the original, English) name the film or
     * series the provider calls [provider]: all the words of one are in the other. A provider sometimes tags a
     * title with another one's TMDB id ("Avengers: Endgame Encore" with that of "Avengers: Doomsday"); its
     * logo and pictures would then show a different film.
     */
    fun sameTitle(provider: String, names: List<String?>): Boolean {
        val p = words(provider)
        if (p.isEmpty()) return true
        val known = names.filterNot { it.isNullOrBlank() }.map { words(it!!) }.filter { it.isNotEmpty() }
        return known.isEmpty() || known.any { n ->
            // "Spiderman" and "Spider-Man": the same letters without the spaces count too.
            p.containsAll(n) || n.containsAll(p) || p.joinToString("").let { pj -> n.joinToString("").let { nj -> pj.contains(nj) || nj.contains(pj) } }
        }
    }

    /** What a name is compared by: "Frozen 2" and "Frozen II", "Part One" and "Part 1", "Fast & Furious" and "Fast and Furious" are alike. */
    fun words(s: String): List<String> = fold(s).split(' ').filter { it.isNotEmpty() && it !in littleWords }.map { numbers[it] ?: it }

    private val littleWords = setOf("a", "an", "the", "and", "of", "de", "het", "een", "en", "der", "die", "das", "und", "la", "le", "les", "el", "los", "et", "y")
    private val numbers = listOf("one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten").withIndex().associate { it.value to "${it.index + 1}" } +
        listOf("i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x").withIndex().associate { it.value to "${it.index + 1}" }

    /** True for "☰☰☰ NL JEUGD PAKKET ☰☰☰"-style divider rows in channel lists. */
    /**
     * The provider's TMDB id, only when it really is one: digits, not zero. Some lists carry an IMDb id
     * ("tt0111161") or other text in that field; a key built from it would match nothing.
     */
    fun tmdbId(raw: String?): String? =
        raw?.trim()?.takeIf { it.isNotEmpty() && it.all { c -> c in '0'..'9' } }?.trimStart('0')?.takeIf { it.isNotEmpty() }

    fun isDivider(raw: String): Boolean {
        val t = raw.trim()
        if (t.isEmpty()) return true
        val symbols = t.count { !it.isLetterOrDigit() && !it.isWhitespace() && it != '┃' }
        return symbols >= 6 && (t.first() == t.last() || t.startsWith("#") || t.startsWith("=") || t.startsWith("*"))
    }
}
