package nl.boschtv.tv.core

/**
 * The letters of the search keyboard. A to Z is always there; another alphabet comes with the viewer's own
 * choices: a language of films and series, or a country of the TV channels ([offered]). [label] is what the key
 * that switches to it says. Letters that search reads as another one ([SearchText.fold]) have no key: "ё" is "е".
 */
enum class Alphabet(val label: String, val language: Language?, private val letters: String, val rtl: Boolean = false) {
    LATIN("ABC", null, "abcdefghijklmnopqrstuvwxyz"),
    PERSIAN("فا", Language.PERSIAN, "ابپتثجچحخدذرزژسشصضطظعغفقکگلمنوهی", rtl = true),
    ARABIC("عر", Language.ARABIC, "ابتثجحخدذرزسشصضطظعغفقكلمنهويةىء", rtl = true),
    RUSSIAN("АБВ", Language.RUSSIAN, "абвгдежзийклмнопрстуфхцчшщъыьэюя"),
    GREEK("ΑΒΓ", Language.GREEK, "αβγδεζηθικλμνξοπρστυφχψω"),
    HEBREW("אבג", Language.HEBREW, "אבגדהוזחטיכךלמםנןסעפףצץקרשת", rtl = true);

    /**
     * The keys as they stand, six to a row, the digits after the letters. An alphabet written from right to left
     * has its first letter at the right; its digits still count from left to right.
     */
    val rows: List<List<String>> = (letters + DIGITS).map { it.toString() }.chunked(ROW).map { line ->
        if (!rtl) line else line.filter { it in DIGITS } + line.filter { it !in DIGITS }.reversed()
    }

    /** The first letter, where the remote starts: its place in the first row. */
    val first: Int get() = if (rtl) rows[0].lastIndex else 0

    /** What is listened for with this alphabet: its own language; with A to Z the first one that has no other alphabet here. */
    fun speech(prefs: ContentPrefs): String {
        if (language != null) return language.locale
        val others = offered(prefs).mapNotNull { it.language }
        return (prefs.languages.firstOrNull { it !in others } ?: Language.ENGLISH).locale
    }

    companion object {
        /** The alphabets for these choices: A to Z, then the others in the viewer's order. A country for sport only brings none. */
        fun offered(prefs: ContentPrefs): List<Alphabet> {
            val own = entries.filter { it.language != null }
            return (listOf(LATIN) + prefs.languages.mapNotNull { l -> own.firstOrNull { it.language == l } } +
                prefs.tv.filter { !it.sportOnly }.flatMap { tv -> own.filter { tv.country.speaks(it.language!!) } }).distinct()
        }

        /** The one last used ([name]) when it is still [offered]; else A to Z. */
        fun chosen(name: String?, offered: List<Alphabet>): Alphabet = offered.firstOrNull { it.name == name } ?: LATIN
    }
}

private const val DIGITS = "1234567890"
private const val ROW = 6
