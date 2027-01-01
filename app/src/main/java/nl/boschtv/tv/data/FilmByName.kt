package nl.boschtv.tv.data

import nl.boschtv.tv.core.Titles

/**
 * Which of TMDB's films goes by the name a provider lists, for a film without a TMDB number or with another
 * film's. Pure rules, the same in both apps (FilmByName.ts). Strict on purpose: another film's description
 * is worse than none.
 */
object FilmByName {
    /** One film in TMDB's answer to a search. [names]: in the viewer's language and the original. */
    class Candidate(val id: Long, val names: List<String>, val year: Int?)

    /** Whether [a] and [b] are one name: every word alike, or the same letters ("Spiderman", "Spider-Man"). */
    fun same(a: String, b: String): Boolean {
        val x = Titles.words(a).joinToString("")
        return x.isNotEmpty() && x == Titles.words(b).joinToString("")
    }

    /** The film of exactly that name: of that year, else of the year before or after. Without a year only when there is just one. */
    fun pick(name: String, year: Int?, found: List<Candidate>): Candidate? {
        val named = found.filter { c -> c.names.any { same(name, it) } }
        if (year == null) return named.singleOrNull()
        return named.firstOrNull { it.year == year } ?: named.singleOrNull { it.year != null && kotlin.math.abs(it.year - year) <= 1 }
    }

    /**
     * The films [name] may be another release of: "Avengers Endgame Encore" begins with "Avengers: Endgame".
     * So does a sequel, so this alone is not enough: TMDB's other titles for the film must have the whole name.
     * The year says nothing here, as it is that of the new release.
     */
    fun releasesOf(name: String, found: List<Candidate>): List<Candidate> {
        val w = Titles.words(name)
        return found.filter { c -> c.names.any { n -> Titles.words(n).let { it.isNotEmpty() && it.size < w.size && w.subList(0, it.size) == it } } }.take(2)
    }
}
