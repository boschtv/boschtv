package nl.boschtv.tv.core

import java.text.Normalizer

/**
 * How search reads text: what a viewer types and what a provider wrote are often spelled differently. Apart from
 * [Titles.fold], which names favourites and history and so can never change.
 *
 * - Everywhere: small letters, no accents. Greek "ς" is "σ", Russian "ё" is "е".
 * - Arabic and Persian: "ي" and "ی", "ك" and "ک", "ة" and "ه" and the forms of alef are one letter; vowel marks and
 *   the stretch line do not count; "۳" is 3; a word is found with or without the half-space or space in it.
 * - Hebrew: a final letter is the letter ("ם" is "מ"); vowel points and the marks of an abbreviation do not count.
 */
object SearchText {
    private val split = Regex("""[^\p{L}\p{N}]+""")
    private val marks = Regex("""\p{M}+""")
    /** The stretch line, the half-space and its opposite, and the marks that only set the direction of the text. */
    private val unseen = Regex("[\u0640\u200B-\u200F\u202A-\u202E\u2060\u2066-\u2069\u061C\uFEFF]+")
    private val abbreviation = Regex("([\u05D0-\u05EA])['\"\u2018\u2019\u201C\u201D\u05F3\u05F4]+")

    private const val FROM = "\u064A\u0649\u06D2\u0643\u0629\u06C3\u06D5\u06C1\u06BE\u0671\u05DA\u05DD\u05DF\u05E3\u05E5\u03C2"
    private const val TO = "\u06CC\u06CC\u06CC\u06A9\u0647\u0647\u0647\u0647\u0647\u0627\u05DB\u05DE\u05E0\u05E4\u05E6\u03C3"

    fun fold(s: String): String {
        val plain = marks.replace(Normalizer.normalize(s.lowercase(), Normalizer.Form.NFD), "")
        if (plain.all { it < '\u0370' }) return plain
        return abbreviation.replace(unseen.replace(plain, ""), "$1").map { c ->
            when (c) {
                in '\u06F0'..'\u06F9' -> '0' + (c - '\u06F0')
                in '\u0660'..'\u0669' -> '0' + (c - '\u0660')
                else -> FROM.indexOf(c).let { if (it < 0) c else TO[it] }
            }
        }.joinToString("")
    }

    /** What was typed, as words to find: folded, punctuation gone. */
    fun words(text: String): List<String> = fold(text).split(split).filter { it.isNotEmpty() }

    /**
     * Each word found in [haystack] (already folded), as the start of a word or a whole number; a longer one also
     * inside a word. Arabic and Hebrew write "the" and "and" onto the word, so there three letters are enough.
     */
    fun all(words: List<String>, haystack: String): Boolean {
        val parts = haystack.split(split).filter { it.isNotEmpty() }
        return words.withIndex().all { (i, w) ->
            parts.any { it.startsWith(w) } || (w.length >= (if (w.any(::joins)) 3 else 4) && haystack.contains(w)) ||
                (w.any(::arabic) && (spaced(w, parts) || (i > 0 && parts.any { it.startsWith(words[i - 1] + w) })))
        }
    }

    /** [w] written with a space in it: "می شود" for "میشود". */
    private fun spaced(w: String, parts: List<String>): Boolean = parts.indices.any { i ->
        var rest = w
        var at = i
        while (at < parts.size && rest.startsWith(parts[at])) rest = rest.removePrefix(parts[at++])
        rest.isEmpty() || (at > i && at < parts.size && parts[at].startsWith(rest))
    }

    private fun arabic(c: Char) = c in '\u0600'..'\u06FF' || c in '\u0750'..'\u077F' || c in '\u08A0'..'\u08FF'
    private fun hebrew(c: Char) = c in '\u05D0'..'\u05EA'
    /** Letters that can have marks or a half-space between them, and small words written onto them. */
    private fun joins(c: Char) = arabic(c) || hebrew(c)
    private fun other(c: Char) = joins(c) || c in '\u0370'..'\u052F'

    /** Every way a letter of these alphabets can be written: "ی" is "ىيیے" and more, "α" is "ΆΑάα" and more. */
    private val written: Map<Char, String> by lazy {
        listOf('\u0370'..'\u052F', '\u05D0'..'\u05EA', '\u0600'..'\u06FF', '\u0750'..'\u077F', '\u08A0'..'\u08FF', '\u1F00'..'\u1FFF', '\uFB1D'..'\uFB4F')
            .flatten().mapNotNull { c -> fold(c.toString()).singleOrNull()?.let { it to c } }
            .groupBy({ it.first }, { it.second }).mapValues { (_, all) -> all.joinToString("") }
    }

    /**
     * A GLOB for the database, which knows none of these rules: finds at least all text with the longest of [words]
     * in another alphabet than A to Z, however it is written there. What it finds still has to pass [all]. Null when
     * every word is in A to Z (or in an alphabet without rules here).
     */
    fun glob(words: List<String>): String? {
        val w = words.filter { it.any(::other) }.maxByOrNull { it.length } ?: return null
        val between = if (w.any(::joins)) "*" else ""
        return w.map { c -> if (other(c) || c in '0'..'9') "[" + (written[c].orEmpty() + c).toList().distinct().joinToString("") + "]" else "*" }
            .joinToString(between, "*", "*")
    }
}
