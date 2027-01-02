package nl.boschtv.tv.ui

import android.content.res.Resources
import androidx.annotation.PluralsRes
import androidx.annotation.StringRes
import nl.boschtv.tv.R
import nl.boschtv.tv.core.Genre
import nl.boschtv.tv.core.Language
import nl.boschtv.tv.core.Mix
import nl.boschtv.tv.core.Service
import nl.boschtv.tv.data.Part
import nl.boschtv.tv.data.Sort
import nl.boschtv.tv.data.Wanted
import nl.boschtv.tv.data.Years
import nl.boschtv.tv.data.db.KIND_MOVIE
import nl.boschtv.tv.data.db.KIND_SERIES

/**
 * The app's texts in the TV's language, for code outside the screens (home rows, status messages,
 * errors). Screens use stringResource. The texts themselves are in res/values/strings.xml (English)
 * and res/values-<language>/strings.xml (translations).
 */
object Texts {
    private lateinit var res: Resources

    fun init(resources: Resources) { res = resources }

    fun get(@StringRes id: Int, vararg args: Any): String = res.getString(id, *args)
    fun plural(@PluralsRes id: Int, n: Int): String = res.getQuantityString(id, n, n)
}

/** Genre names as shown, in the TV's language. */
fun Genre.title(): String = Texts.get(when (this) {
    Genre.ACTION -> R.string.genre_ACTION
    Genre.ADVENTURE -> R.string.genre_ADVENTURE
    Genre.COMEDY -> R.string.genre_COMEDY
    Genre.DRAMA -> R.string.genre_DRAMA
    Genre.THRILLER -> R.string.genre_THRILLER
    Genre.CRIME -> R.string.genre_CRIME
    Genre.ROMANCE -> R.string.genre_ROMANCE
    Genre.SCIFI -> R.string.genre_SCIFI
    Genre.FANTASY -> R.string.genre_FANTASY
    Genre.HORROR -> R.string.genre_HORROR
    Genre.MYSTERY -> R.string.genre_MYSTERY
    Genre.FAMILY -> R.string.genre_FAMILY
    Genre.KIDS -> R.string.genre_KIDS
    Genre.ANIMATION -> R.string.genre_ANIMATION
    Genre.ANIME -> R.string.genre_ANIME
    Genre.DOCUMENTARY -> R.string.genre_DOCUMENTARY
    Genre.HISTORY -> R.string.genre_HISTORY
    Genre.WAR -> R.string.genre_WAR
    Genre.WESTERN -> R.string.genre_WESTERN
    Genre.MUSIC -> R.string.genre_MUSIC
    Genre.REALITY -> R.string.genre_REALITY
    Genre.SPORT -> R.string.genre_SPORT
})

fun nl.boschtv.tv.core.Mix.title(): String = Texts.get(when (this) {
    nl.boschtv.tv.core.Mix.ROMCOM -> R.string.mix_ROMCOM
    nl.boschtv.tv.core.Mix.ACTION_COMEDY -> R.string.mix_ACTION_COMEDY
    nl.boschtv.tv.core.Mix.CRIME_THRILLER -> R.string.mix_CRIME_THRILLER
    nl.boschtv.tv.core.Mix.SCIFI_ACTION -> R.string.mix_SCIFI_ACTION
    nl.boschtv.tv.core.Mix.ROMANTIC_DRAMA -> R.string.mix_ROMANTIC_DRAMA
    nl.boschtv.tv.core.Mix.HORROR_COMEDY -> R.string.mix_HORROR_COMEDY
    nl.boschtv.tv.core.Mix.CRIME_DRAMA -> R.string.mix_CRIME_DRAMA
    nl.boschtv.tv.core.Mix.WAR_DRAMA -> R.string.mix_WAR_DRAMA
    nl.boschtv.tv.core.Mix.FANTASY_ADVENTURE -> R.string.mix_FANTASY_ADVENTURE
    nl.boschtv.tv.core.Mix.FAMILY_ANIMATION -> R.string.mix_FAMILY_ANIMATION
    nl.boschtv.tv.core.Mix.MYSTERY_THRILLER -> R.string.mix_MYSTERY_THRILLER
})

/** "Comedy, Romance": the first few genres of a title. */
fun genreLine(mask: Long, max: Int = 3): String = Genre.of(mask).take(max).joinToString(", ") { it.title() }

/** Language names as shown; the ones without a text of ours in the TV's own words, the ones that cannot be chosen in English. */
fun Language.title(): String = when (this) {
    Language.DUTCH -> R.string.lang_DUTCH
    Language.FLEMISH -> R.string.lang_FLEMISH
    Language.ENGLISH -> R.string.lang_ENGLISH
    Language.GERMAN -> R.string.lang_GERMAN
    Language.FRENCH -> R.string.lang_FRENCH
    Language.SPANISH -> R.string.lang_SPANISH
    Language.ITALIAN -> R.string.lang_ITALIAN
    Language.PORTUGUESE -> R.string.lang_PORTUGUESE
    Language.POLISH -> R.string.lang_POLISH
    Language.TURKISH -> R.string.lang_TURKISH
    Language.ARABIC -> R.string.lang_ARABIC
    Language.PERSIAN -> R.string.lang_PERSIAN
    Language.BALKAN -> R.string.lang_BALKAN
    else -> null
}?.let { Texts.get(it) } ?: java.util.Locale.forLanguageTag(if (this == Language.NORWEGIAN) "no" else iso).takeIf { selectable }   // not "Norwegian Bokmål"
    ?.let { l -> l.getDisplayLanguage(AppLanguage.locale).takeIf { it.isNotBlank() && it != iso } }?.replaceFirstChar(Char::uppercase) ?: label

/** "Persian": the language without what stands behind it between brackets. */
private fun Language.short() = title().substringBefore(" (")

/** What it is in, on a tile: "Spanish", "Spanish +2"; null when the provider does not say. */
fun spokenIn(languages: List<Language>): String? = languages.firstOrNull()?.let { if (languages.size > 1) "${it.short()} +${languages.size - 1}" else it.short() }

/** Country names as the TV writes them; the regions that are no country have a text of ours. */
fun nl.boschtv.tv.core.Country.title(): String = when (this) {
    nl.boschtv.tv.core.Country.LATIN_AMERICA -> R.string.country_LATIN_AMERICA
    nl.boschtv.tv.core.Country.CARIBBEAN -> R.string.country_CARIBBEAN
    nl.boschtv.tv.core.Country.BALKANS -> R.string.country_BALKANS
    nl.boschtv.tv.core.Country.KURDISTAN -> R.string.country_KURDISTAN
    nl.boschtv.tv.core.Country.ARAB_WORLD -> R.string.country_ARAB_WORLD
    nl.boschtv.tv.core.Country.ASIA -> R.string.country_ASIA
    nl.boschtv.tv.core.Country.AFRICA -> R.string.country_AFRICA
    nl.boschtv.tv.core.Country.INTERNATIONAL -> R.string.country_INTERNATIONAL
    else -> null
}?.let { Texts.get(it) }
    ?: java.util.Locale("", iso.orEmpty()).getDisplayCountry(AppLanguage.locale).takeIf { it.isNotBlank() && it != iso } ?: label

fun Sort.title(): String = Texts.get(when (this) {
    Sort.NEW -> R.string.sort_new
    Sort.RATING -> R.string.sort_rating
    Sort.YEAR -> R.string.sort_year
    Sort.AZ -> R.string.sort_az
    Sort.TOP -> R.string.sort_top
    Sort.MATCH -> R.string.sort_match
})

/**
 * Names for the versions in the player's list: [shown], positions in [all] (Catalog.allVersions), all with the
 * same sound (AudioSplit), so the names leave the sound out. Each is called after what it is: the quality the
 * provider gives it, else the size of its picture ([file]), after "Several languages" or a language when the list
 * has more than one, and before the subtitles in its picture when the list differs in them (they are a choice under
 * Subtitles, pictureSubs). Those still alike get what sets them apart: HDR, codec, then bitrate, and a number only
 * when nothing does. "Loading…" while the provider is asked about a file with nothing to call it by ([asking]);
 * "Regular" and "Other copy" when it turns out to have nothing to say.
 */
fun versionNames(
    all: List<nl.boschtv.tv.data.Version>, shown: List<Int>,
    file: (Int) -> nl.boschtv.tv.core.FileInfo? = { null }, asking: (Int) -> Boolean = { false },
): List<String> {
    val made = shown.map { nl.boschtv.tv.data.versionParts(all, it) }
    val several = made.map { it.first }.filter { it != "original" && !it.startsWith("sub:") }.distinct().size > 1
    val subs = made.map { it.first }.distinct().size > 1
    val files = shown.map(file)
    val waiting = HashSet<Int>()
    var regular = false
    val names = made.mapIndexedTo(ArrayList()) { n, (what, quality) ->
        val spoken = Language.ofToken(what)
        val kind = when {
            what == "multi" -> versionLabel(what)
            spoken != null && several && shown[n] != 0 -> spoken.short()
            else -> null
        }
        // "HEVC" says how it is packed, not how sharp it is.
        val sharp = if (quality.isEmpty() || quality == "HEVC") files[n]?.resolution else null
        val parts = listOfNotNull(kind, sharp, quality.ifEmpty { files[n]?.codec?.takeIf { sharp == null } })
        val inside = if (subs && what.startsWith("sub:")) versionLabel(what) else null
        when {
            parts.isNotEmpty() || inside != null -> (parts + listOfNotNull(inside)).joinToString(" · ")
            asking(shown[n]) -> { waiting += n; Texts.get(R.string.loading) }
            regular -> Texts.get(R.string.version_copy)
            else -> { regular = true; Texts.get(R.string.version_regular) }
        }
    }
    fun alike() = names.indices.filter { it !in waiting }.groupBy { names[it] }.values.filter { it.size > 1 }
    for (part in listOf<(nl.boschtv.tv.core.FileInfo) -> String?>({ it.hdr }, { it.codec }, { it.rate })) {
        for (group in alike()) {
            val said = group.map { n -> files[n]?.let(part) }
            if (said.distinct().size > 1) group.forEachIndexed { at, n -> said[at]?.takeIf { it !in names[n] }?.let { names[n] = "${names[n]} · $it" } }
        }
    }
    for (group in alike()) {
        val open = group.filter { asking(shown[it]) }   // what sets it apart may still come
        open.forEach { names[it] = "${names[it]} · ${Texts.get(R.string.loading)}" }
        (group - open.toSet()).drop(1).forEachIndexed { at, n -> names[n] = "${names[n]} ${at + 2}" }
    }
    return names
}

/** Version buttons on a film: stored as short tokens ("en", "dub:fa", "4K"), shown in the TV's language. */
fun versionLabel(token: String): String = when (token) {
    "original", "Origineel" -> Texts.get(R.string.version_original)
    "en", "Engels", "Engels gesproken" -> Texts.get(R.string.version_english)
    "dub", "Nederlands gesproken" -> Texts.get(R.string.version_dubbed)
    "other", "Andere versie" -> Texts.get(R.string.version_other)
    "multi" -> Texts.get(R.string.version_multi)
    else -> {
        val spoken = Language.ofToken(token.substringAfter(':'))
        when {
            spoken == null -> token
            token.startsWith("dub:") -> Texts.get(R.string.version_dubbed_in, spoken.short())
            token.startsWith("sub:") -> Texts.get(R.string.version_subs_in, spoken.short())
            else -> Texts.get(R.string.version_audio, spoken.short())
        }
    }   // quality names (4K, Dolby Vision, HEVC) read the same everywhere
}

/** "Horror, Crime and Thriller". */
fun listed(names: List<String>): String =
    if (names.size < 2) names.firstOrNull().orEmpty() else Texts.get(R.string.and_list, names.dropLast(1).joinToString(", "), names.last())

/** "1994", "1990s", or "2020 to 2025" for what is left of a decade. */
fun Years.title(): String = when {
    from == to -> "$from"
    from % 10 == 0 && to == from + 9 -> DECADES[from]?.let { Texts.get(it) } ?: Texts.get(R.string.years_range, from, to)
    else -> Texts.get(R.string.years_range, from, to)
}

private val DECADES = mapOf(
    1900 to R.string.years_1900s, 1910 to R.string.years_1910s, 1920 to R.string.years_1920s, 1930 to R.string.years_1930s,
    1940 to R.string.years_1940s, 1950 to R.string.years_1950s, 1960 to R.string.years_1960s, 1970 to R.string.years_1970s,
    1980 to R.string.years_1980s, 1990 to R.string.years_1990s, 2000 to R.string.years_2000s, 2010 to R.string.years_2010s,
    2020 to R.string.years_2020s,
)

fun kindTitle(kind: Int?): String = Texts.get(when (kind) { KIND_MOVIE -> R.string.tab_movies; KIND_SERIES -> R.string.tab_series; else -> R.string.everything })

/** The names of what was chosen in one filter: "1930s and 1940s". */
fun Wanted.named(part: Part): String = when (part) {
    Part.KIND -> kindTitle(kind)
    Part.GENRES -> Mix.of(genres)?.title() ?: listed(Genre.of(genres).map { it.title() })
    Part.YEARS -> listed(years.map { it.title() })
}

/** What the search page shows, in words: "“bat” in Horror, 1930s and 1940s". The kind is said by the count next to it. */
fun Wanted.heading(): String {
    val service = Service.of(services).firstOrNull()?.label
    val chosen = listOfNotNull(service, Part.GENRES.takeIf { it in parts }?.let { named(it) }, Part.YEARS.takeIf { it in parts }?.let { named(it) }).joinToString(", ")
    return when {
        typed && chosen.isNotEmpty() -> Texts.get(R.string.text_in, text.trim(), chosen)
        typed && kind != null -> Texts.get(R.string.text_in, text.trim(), kindTitle(kind))
        chosen.isNotEmpty() -> chosen
        kind != null -> kindTitle(kind)
        else -> Texts.get(R.string.films_and_series)
    }
}

/** "48 films", "3 series", or "51 titles" for both. */
fun Wanted.counted(n: Int): String = Texts.plural(when (kind) { KIND_MOVIE -> R.plurals.n_films; KIND_SERIES -> R.plurals.n_series; else -> R.plurals.n_titles }, n)
