package nl.boschtv.tv.data

import nl.boschtv.tv.core.Titles
import kotlin.math.abs

/** A film as the provider lists it, under the key its TMDB number gives. */
internal interface Listed {
    val key: String
    val name: String
    val year: Int?
}

/**
 * Finds films listed under another film's TMDB number: "Avengers: Endgame Encore" with that of "Avengers:
 * Doomsday". As one film with two files, one device would play the one and another device the other.
 *
 * A different name alone is no reason: "Binnenstebuiten 2" and "Inside Out 2" are one film. An edition of a film
 * none of the number's other names is ("Avengers: Endgame Encore") is in the wrong place. Otherwise the list itself
 * has to have the film under another number: the one this is an edition of, or one of the very same name and year
 * while this number's other names are from other years.
 *
 * Every film is offered to [suspect] first and then to [see]; [found] gives the ones that are in the wrong place.
 */
internal class WrongNumbers<T : Listed> {
    private class Suspect<T>(val film: T, val others: List<T>, val anyYear: Boolean) { var sure = false }

    private val wanted = HashMap<String, MutableList<Suspect<T>>>()
    val any get() = wanted.isNotEmpty()

    /** [others]: what else is listed under the number of [film], by other names. */
    fun suspect(film: T, others: List<T>) {
        if (others.isEmpty() && !editionWord.containsMatchIn(film.name)) return
        val words = Titles.words(film.name)
        val plain = plain(words)
        val year = film.year
        if (plain.size < words.size && others.none { Titles.words(it.name) == plain }) {
            val named = others.filter { o -> Titles.words(o.name).let { plain(it).size == it.size } }
            want(plain, Suspect(film, others, anyYear = true).also { it.sure = named.isNotEmpty() && named.none { o -> Titles.sameTitle(plain.joinToString(" "), listOf(o.name)) } })
        } else if (year != null && others.any { !same(it, film) } && others.all { o -> same(o, film) || o.year?.let { abs(it - year) > 1 } == true }) {
            want(words, Suspect(film, others, anyYear = false))
        }
    }

    fun see(film: T) {
        wanted[Titles.words(film.name).joinToString(" ")]?.forEach { s ->
            if (film.key != s.film.key && (s.anyYear || film.year == s.film.year)) s.sure = true
        }
    }

    fun found(): List<T> = wanted.values.flatten().filter { it.sure }.groupBy { it.film.key }.values.flatMap { sure ->
        val stray = sure.mapTo(ArrayList()) { it.film }
        val all = sure[0].others + sure[0].film
        // "Avengers: Endgame Encore" goes along with "Avengers: Endgame".
        for (o in all) if (o !in stray && sure.any { s -> Titles.words(s.film.name) == plain(Titles.words(o.name)) }) stray += o
        val rest = all.filter { it !in stray }
        // Every name is another film's: then there is no telling whose number it is.
        if (rest.isEmpty() && all.size > 1) emptyList() else stray.filter { s -> rest.none { same(it, s) } }
    }

    private fun want(words: List<String>, s: Suspect<T>) { wanted.getOrPut(words.joinToString(" ")) { ArrayList(1) } += s }

    private fun same(a: T, b: T) = Titles.sameTitle(a.name, listOf(b.name))

    /** "avengers endgame encore" without what only says which edition it is; as it was when nothing else is left. */
    private fun plain(words: List<String>): List<String> {
        val end = words.dropLastWhile { it in EDITIONS || it in BESIDE || year.matches(it) }
        return if (end.isNotEmpty() && words.drop(end.size).any { it in EDITIONS }) end else words
    }

    private companion object {
        val EDITIONS = setOf("encore", "extended", "remastered", "imax", "uncut", "unrated")
        /** What can stand beside those: "Extended Cut", "Encore Re-Release 2026". */
        val BESIDE = setOf("edition", "version", "cut", "re", "release")
        val year = Regex("(19|20)\\d\\d")
        val editionWord = Regex(EDITIONS.joinToString("|"), RegexOption.IGNORE_CASE)
    }
}
