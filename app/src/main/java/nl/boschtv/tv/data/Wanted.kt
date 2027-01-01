package nl.boschtv.tv.data

import nl.boschtv.tv.core.Genre
import nl.boschtv.tv.core.SearchText
import nl.boschtv.tv.core.Titles

/** One year, or a stretch of them, as the search page offers them. */
data class Years(val from: Int, val to: Int) {
    companion object {
        /** Before this there were hardly any films; what a provider calls older is a mistake. */
        private const val OLDEST = 1900

        /** This year and the last one by themselves, then what is left of their decade, then whole decades. */
        fun choices(thisYear: Int): List<Years> = buildList {
            add(Years(thisYear, thisYear))
            add(Years(thisYear - 1, thisYear - 1))
            var to = thisYear - 2
            while (to >= OLDEST) { val from = to / 10 * 10; add(Years(from, to)); to = from - 1 }
        }
    }
}

/** What can be chosen on the search page besides the text. */
enum class Part { YEARS, GENRES, KIND }

/**
 * What the search page is asked for: what was typed and everything that was chosen, all of it together. Several
 * genres are all meant at once (a comedy that is a romance too), of several years any will do.
 */
data class Wanted(
    val text: String = "",
    val kind: Int? = null,
    val genres: Long = 0,
    val years: List<Years> = emptyList(),
    /** Null: what fits best with something typed, the newest without. */
    val sort: Sort? = null,
    val services: Long = 0,
    /** A child's profile: only what is made for children, whatever was typed. */
    val kids: Boolean = false,
) {
    /** What was typed as words; one letter finds everything, so it does not count yet. */
    val words: List<String> get() = SearchText.words(text).takeIf { w -> w.sumOf { it.length } >= 2 }.orEmpty()
    private val glob: String? get() = SearchText.glob(words)
    /** Found by name in another alphabet: what the database finds still has to be looked through. */
    val named: Boolean get() = glob != null
    val typed: Boolean get() = named || (words.isNotEmpty() && Titles.fold(text).length >= 2)
    val parts: List<Part> get() = listOfNotNull(Part.YEARS.takeIf { years.isNotEmpty() }, Part.GENRES.takeIf { genres != 0L }, Part.KIND.takeIf { kind != null })
    /** Something to look for; otherwise the page shows what there is to choose from. */
    val asked: Boolean get() = typed || parts.isNotEmpty() || (sort != null && sort != Sort.MATCH)
    val order: Sort get() = sort?.takeIf { typed || it != Sort.MATCH } ?: if (typed) Sort.MATCH else Sort.NEW

    fun without(part: Part): Wanted = when (part) {
        Part.YEARS -> copy(years = emptyList())
        Part.GENRES -> copy(genres = 0)
        Part.KIND -> copy(kind = null)
    }
    /** Only what was typed. */
    fun plain(): Wanted = copy(kind = null, genres = 0, years = emptyList())

    /** Kept in the order of [Years.choices], whatever was chosen first. */
    fun toggle(y: Years): Wanted = copy(years = (if (y in years) years - y else years + y).sortedByDescending { it.to })
    fun toggle(g: Genre): Wanted = copy(genres = genres xor g.bit)

    fun query(limit: Int = 30, offset: Int = 0): TitleQuery = TitleQuery(
        kind = kind, genresAll = genres, genresAny = if (kids) Genre.KIDS.bit else 0L,
        // Sport and children's titles only show when asked for, by name or by genre.
        genresNone = if (typed) 0L else Genre.SPORT.bit or Genre.KIDS.bit,
        services = services, years = years, dutchFirst = order == Sort.NEW,
        text = if (typed && !named) Titles.fold(text) else null, name = glob,
        sort = order, limit = limit, offset = offset,
    )
}
