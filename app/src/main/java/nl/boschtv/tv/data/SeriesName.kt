package nl.boschtv.tv.data

import nl.boschtv.tv.core.Titles

/**
 * Whether a series goes by another one's name in the provider's list: "Mayfair Witches" listed as "Anne+", with the
 * TMDB number of the first. The titles of its episodes tell ("Mayfair Witches - S01E01"). Pure rules, the same in
 * both apps (SeriesName.ts). Only ever for a name that differs from TMDB's: that alone may just be a translation.
 */
object SeriesName {
    /** What the series is really called, and the year it began. */
    data class Real(val name: String, val year: Int?)

    /** The series most of [episodes] (their titles as the provider wrote them) name; null when they name none. */
    fun inEpisodes(episodes: List<String>): String? {
        val said = episodes.mapNotNull(Titles::seriesOfEpisode).groupBy { Titles.words(it).joinToString("") }
        return said.filterKeys { it.isNotEmpty() }.values.maxByOrNull { it.size }?.takeIf { it.size * 2 > episodes.size }?.first()
    }

    /**
     * Whether [said] is one of [names]: the same name, or one with more around it ("Anne Rice's Mayfair Witches").
     * Not for a name of one word: "Dark Matter" is not "Dark".
     */
    fun fits(said: String, names: List<String>): Boolean {
        val words = Titles.words(said)
        return names.any { n -> FilmByName.same(said, n) || Titles.words(n).let { it.size > 1 && words.containsAll(it) } }
    }
}
