package nl.boschtv.tv.ui

import android.content.res.Resources
import androidx.annotation.PluralsRes
import androidx.annotation.StringRes
import nl.boschtv.tv.R
import nl.boschtv.tv.core.Genre
import nl.boschtv.tv.core.Language
import nl.boschtv.tv.data.Sort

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
    ?.let { l -> l.getDisplayLanguage(java.util.Locale.getDefault()).takeIf { it.isNotBlank() && it != iso } }?.replaceFirstChar(Char::uppercase) ?: label

/** "Persian": the language without what stands behind it between brackets. */
private fun Language.short() = title().substringBefore(" (")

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
    ?: java.util.Locale("", iso.orEmpty()).getDisplayCountry(java.util.Locale.getDefault()).takeIf { it.isNotBlank() && it != iso } ?: label

fun Sort.title(): String = Texts.get(when (this) {
    Sort.NEW -> R.string.sort_new
    Sort.RATING -> R.string.sort_rating
    Sort.YEAR -> R.string.sort_year
    Sort.AZ -> R.string.sort_az
    Sort.TOP -> R.string.sort_top
})

/**
 * Names for the versions in the player's list: [shown], positions in [all] (Catalog.allVersions), all with the
 * same sound (AudioSplit), so the names leave the sound out. The title's own one is "Regular", the others say what
 * sets them apart ("4K", "Persian subtitles in the picture", "Several languages"); a language only when the
 * list has more than one (a copy with subtitles in the picture says that instead). The same file elsewhere is "Copy 2", "Copy 3"; never two alike.
 */
fun versionNames(all: List<nl.boschtv.tv.data.Version>, shown: List<Int>): List<String> {
    // What it is ("en", "sub:fa", "multi", "dub:fa") and its quality ("4K", "Dolby Vision").
    fun parts(v: nl.boschtv.tv.data.Version): Pair<String, String> {
        val said = (if (v.label == nl.boschtv.tv.data.COPY) v.desc.orEmpty() else v.label).trim()
        val first = said.substringBefore(' ')
        val what = first == "original" || first == "other" || first == "multi" || first.startsWith("dub") || first.startsWith("sub:") || Language.ofToken(first) != null
        return if (what) first to said.drop(first.length).trim() else "" to said
    }
    val own = all.firstOrNull()?.let { parts(it).first }.orEmpty()
    val made = shown.map { i ->
        val (what, quality) = parts(all[i])
        // Said to be the same as the title's own file: what that one is, it is too.
        (if (what.isEmpty() && (all[i].label == nl.boschtv.tv.data.COPY || all[i].desc == nl.boschtv.tv.data.SAME)) own else what) to quality
    }
    val several = made.map { it.first }.filter { it != "original" && !it.startsWith("sub:") }.distinct().size > 1
    val plain = Texts.get(R.string.version_regular)
    var copies = 1
    var regular = false
    val seen = HashMap<String, Int>()
    return made.mapIndexed { n, (what, quality) ->
        val spoken = Language.ofToken(what)
        val kind = when {
            what.startsWith("sub:") || what == "multi" || what == "other" -> versionLabel(what)
            spoken != null && several && shown[n] != 0 -> spoken.short()
            else -> ""
        }
        val name = listOf(kind, quality).filter { it.isNotEmpty() }.joinToString(" · ")
            .ifEmpty { if (regular) Texts.get(R.string.version_copy, ++copies) else plain }
        regular = regular || name == plain
        val times = (seen[name] ?: 0) + 1
        seen[name] = times
        if (times > 1) "$name $times" else name
    }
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
