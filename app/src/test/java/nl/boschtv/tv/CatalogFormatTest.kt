package nl.boschtv.tv

import nl.boschtv.tv.core.Categories
import nl.boschtv.tv.core.ContentPrefs
import nl.boschtv.tv.core.Genre
import nl.boschtv.tv.core.Country
import nl.boschtv.tv.core.TvCountry
import nl.boschtv.tv.core.Language
import nl.boschtv.tv.core.ProviderProfile
import nl.boschtv.tv.core.Tags
import nl.boschtv.tv.core.Titles
import nl.boschtv.tv.data.CATALOG_FORMAT
import nl.boschtv.tv.data.Listing
import nl.boschtv.tv.data.listingScore
import nl.boschtv.tv.data.seriesAlts
import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * Guards [CATALOG_FORMAT]. A fixed set of provider names goes through everything a catalog update uses
 * to read them; the outcome is fingerprinted. When this fails, the reading changed: raise CATALOG_FORMAT
 * in Sync.kt (so TVs redo their catalog right after updating) and put the new fingerprint and format here.
 */
class CatalogFormatTest {
    @Test fun readingMatchesFormat() {
        assertEquals(
            "Provider names are read differently now: raise CATALOG_FORMAT in Sync.kt, then update FORMAT and FINGERPRINT here",
            "$FORMAT/$FINGERPRINT", "$CATALOG_FORMAT/${fingerprint()}",
        )
    }

    private fun fingerprint(): String {
        val out = StringBuilder()
        val prefs = listOf(ContentPrefs(), ContentPrefs(listOf(Language.DUTCH)), ContentPrefs(listOf(Language.ENGLISH)), ContentPrefs(listOf(Language.PERSIAN, Language.ENGLISH), listOf(TvCountry(Country.IRAN))))
        val profiles = listOf(ProviderProfile.LABELLED, ProviderProfile.of(SAMPLES))
        for (n in SAMPLES) {
            out.append(n).append('|').append(Titles.clean(n)).append('|').append(Titles.fold(n)).append('|')
                .append(Tags.of(n)).append('|').append(Tags.language(Tags.of(n))).append('|').append(Genre.mask(n)).append('|')
                .append(Titles.channel(n)).append('|').append(Titles.isDivider(n)).append('|').append(Titles.tmdbId(n))
            for (p in prefs) for (profile in profiles) {
                out.append('|').append(Categories.classify(n, p, profile)).append('|').append(Categories.countryOf(Categories.live(n), n, p, profile))
            }
            for (p in prefs) Tags.language(Tags.of(n))?.let { l -> out.append('|').append(p.rank(l)).append(p.own(l)) }
            out.append('\n')
        }
        out.append(profiles)
        for (lang in 0..1) for (labelled in listOf(true, false)) for (dubbed in listOf(true, false)) for (q in listOf(null, "4K"))
            out.append(listingScore(lang, labelled, dubbed, q)).append(',')
        val main = Listing(1, Language.DUTCH, true, null)
        out.append(seriesAlts(main, listOf(Listing(2, Language.DUTCH, true, "4K"), Listing(3, Language.DUTCH, true, "Dolby Vision"),
            Listing(4, Language.ENGLISH, true, null, lang = 1), Listing(5, Language.DUTCH, false, "4K"), Listing(1, Language.DUTCH, true, null)), 4))
        var h = -0x340d631b7bdddcdbL
        for (ch in out) { h = h xor ch.code.toLong(); h *= 0x100000001b3L }
        return java.lang.Long.toHexString(h)
    }

    private companion object {
        const val FORMAT = 10L
        const val FINGERPRINT = "3512f52310871261"
        val SAMPLES = listOf(
        "(NL) Kids",
        "4K",
        "Action",
        "Action & Adventure / Animation",
        "Animación",
        "Bilim Kurgu",
        "CA EN┃ CBC",
        "CA FR┃ TVA",
        "Comedy",
        "Comédie",
        "DE KAMPIOENEN",
        "DE Landman",
        "DE Landman (2024)",
        "DE: Kino",
        "DE┃ HULU",
        "DE┃ Landman",
        "De Luizenmoeder",
        "Documentaries",
        "Drama [EN]",
        "Dutch Movies",
        "EN The Rings of Power",
        "EN: In Theaters",
        "EN┃ APPLE TV+",
        "EN┃ FOX",
        "Enfants",
        "FBI: Most Wanted",
        "FOR ADULTS",
        "FR: Films",
        "FR┃ Landman (2024)",
        "FR┃HORROR | HORREUR",
        "German Cinema",
        "Horror",
        "IT Chapter Two",
        "KOMÖDIE",
        "Kids",
        "Komedie, Romantiek",
        "Krimi",
        "Landman [NL]",
        "MULTI Landman",
        "MULTI NL Landman",
        "MULTI The Lord of the Rings: The Rings of Power",
        "MULTI┃ NETFLIX",
        "MULTI┃ The Lord of the Rings: The Rings of Power (2022)",
        "Movies 2024",
        "Movies | NL",
        "NL",
        "NL Landman",
        "NL | Nu in de bioscoop",
        "NL: Most Wanted",
        "NL: Movies 2024",
        "NL┃ DE HOPI SNELLE SHOW! (2026)",
        "NL┃ HULU",
        "NL┃ Landman",
        "NL┃ Landman [NL]",
        "NL┃ NPO 1",
        "NL┃ UFC ┃ WWE",
        "VO|STFR┃ Sirāt (2025)",
        "NL┃ [NL] Landman",
        "NL┃ [REC]",
        "NL┃ ┃NL┃ Cooper & Fry (2025)",
        "Nederlandse films",
        "Netflix Series",
        "News",
        "PAKISTAN┃ URDU TV SHOWS",
        "Sci-Fi & Fantasy",
        "Sports",
        "Star Wars saga",
        "TELUGU┃ The Lord of the Rings: The Rings of Power (2022)",
        "TOP 100",
        "TR-3D┃ Venom: Zehirli Öfke",
        "TV-Series",
        "Turkse series",
        "UFO Sightings",
        "US Marshals",
        "Warner Bros",
        "[DE] Landman",
        "[DE] SERIES",
        "[EN] Box Office",
        "[MULTI] Landman",
        "[NL] Landman",
        "[NL] Landman (2024)",
        "[NL] NL┃ Landman",
        "[NL] SERIES",
        "[NL] ┃NL┃ Landman",
        "|NL| Films",
        "Épouvante",
        "┃BE┃ VLAAMS",
        "┃BE┃ VLAAMSE FILMS",
        "┃DE┃ KINO",
        "┃EN┃ ACTION",
        "┃EN┃ All Hallows' Eve 2 (2015)",
        "┃EN┃ CINEMA",
        "┃EN┃ DRAMA",
        "┃EN┃ NEW RELEASED",
        "┃EN┃ THRILLER┃MYSTERY",
        "┃FR┃ CINÉ",
        "┃HINDI┃ MOVIES",
        "┃MULTI┃ Landman",
        "┃NL┃ BIOSCOOP",
        "┃NL┃ BOLLYWOOD",
        "┃NL┃ DRAMA ┃ ROMANTIEK",
        "┃NL┃ FILMS",
        "┃NL┃ Guarding Stars - 2026",
        "┃NL┃ JEUGD | BABY",
        "┃NL┃ KERSTFILMS",
        "┃NL┃ Little House on the Prairie (Het kleine huis op de prairie)",
        "┃NL┃ Marvel's The Punisher HEVC",
        "┃NL┃ My Youth [마이 유스]",
        "┃NL┃ NEDERLAND HD | TERUGKIJKEN ⏺",
        "┃NL┃ NETFLIX",
        "┃NL┃ NETFLIX KIDS",
        "┃NL┃ NPO 1 HD  ⏺ʳᵉᶜ",
        "┃NL┃ RTL 4 HD",
        "┃NL┃ Rumble (NL GESPROKEN)",
        "┃NL┃ SINTERKLAAS",
        "┃NL┃ TURKS NU TE ZIEN",
        "┃NL┃ The Gorge 4K - 2025",
        "┃PPV┃ UFC PPV",
        "┃TR┃ DIZI",
        "┃UK┃ SKY CINEMA",
        "┃USA┃ HBO",
        "☰☰☰☰ ┃NL┃ JEUGD PAKKET HD ☰☰☰☰",
        )
    }
}
