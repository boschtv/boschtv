package nl.boschtv.tv

import nl.boschtv.tv.core.Categories
import nl.boschtv.tv.core.ContentPrefs
import nl.boschtv.tv.core.Country
import nl.boschtv.tv.core.Flags
import nl.boschtv.tv.core.Genre
import nl.boschtv.tv.core.Language
import nl.boschtv.tv.core.ProviderProfile
import nl.boschtv.tv.core.Service
import nl.boschtv.tv.core.Tags
import nl.boschtv.tv.core.Titles
import nl.boschtv.tv.data.xtream.CredentialParser
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class CoreTest {
    private val prefs = ContentPrefs()

    @Test fun cleansProviderTitles() {
        Titles.clean("┃NL┃ Guarding Stars - 2026").let { assertEquals("Guarding Stars", it.name); assertEquals(2026, it.year) }
        Titles.clean("┃EN┃ All Hallows' Eve 2 (2015)").let { assertEquals("All Hallows' Eve 2", it.name); assertEquals(2015, it.year) }
        Titles.clean("┃NL┃ The Gorge 4K - 2025").let { assertEquals("The Gorge", it.name); assertEquals("4K", it.quality); assertEquals(2025, it.year) }
        Titles.clean("┃NL┃ Rumble (NL GESPROKEN)").let { assertEquals("Rumble", it.name); assertTrue(it.dubbed) }
        assertEquals("Marvel's The Punisher", Titles.clean("┃NL┃ Marvel's The Punisher HEVC").name)
        assertEquals("My Youth", Titles.clean("┃NL┃ My Youth [마이 유스]").name)
        assertEquals("Little House on the Prairie (Het kleine huis op de prairie)", Titles.clean("┃NL┃ Little House on the Prairie (Het kleine huis op de prairie)").name)
    }

    @Test fun acceptsOnlyRealTmdbIds() {
        assertEquals("278", Titles.tmdbId("278"))
        assertEquals("278", Titles.tmdbId(" 278 "))
        assertEquals(null, Titles.tmdbId("tt0111161"))
        assertEquals(null, Titles.tmdbId("0"))
        assertEquals(null, Titles.tmdbId(""))
        assertEquals(null, Titles.tmdbId(null))
    }

    @Test fun cleansChannelsAndEpisodes() {
        assertEquals("NPO 1 HD", Titles.channel("┃NL┃ NPO 1 HD  ⏺ʳᵉᶜ"))
        assertTrue(Titles.isDivider("☰☰☰☰ ┃NL┃ JEUGD PAKKET HD ☰☰☰☰"))
        assertFalse(Titles.isDivider("┃NL┃ RTL 4 HD"))
        assertEquals("Aflevering 1", Titles.episode("┃NL┃ The Altruists (2026) - S01E01 - Aflevering 1", 1))
        assertEquals("Episode 3", Titles.episode("┃NL┃ Show - S01E03", 3))
    }

    @Test fun readsCategories() {
        Categories.classify("┃NL┃ NETFLIX KIDS", prefs).let {
            assertEquals(0, it.lang); assertEquals(Service.NETFLIX.bit, it.services); assertTrue(it.genres and Genre.KIDS.bit != 0L)
        }
        Categories.classify("┃NL┃ DRAMA ┃ ROMANTIEK", prefs).let { assertEquals(Genre.DRAMA.bit or Genre.ROMANCE.bit, it.genres) }
        Categories.classify("┃EN┃ THRILLER┃MYSTERY", prefs).let { assertEquals(1, it.lang); assertEquals(Genre.THRILLER.bit or Genre.MYSTERY.bit, it.genres) }
        assertTrue(Categories.classify("┃NL┃ BIOSCOOP", prefs).flags and Flags.CINEMA != 0)
        // Other providers' words for "now in cinemas".
        for (n in listOf("┃EN┃ CINEMA", "EN: In Theaters", "┃DE┃ KINO", "┃FR┃ CINÉ", "[EN] Box Office", "NL | Nu in de bioscoop"))
            assertTrue(n, Categories.flagsOf(n) and Flags.CINEMA != 0)
        assertEquals(0, Categories.flagsOf("┃EN┃ CINEMATIC UNIVERSE") and Flags.CINEMA)
        assertEquals(0, Categories.classify("┃EN┃ NEW RELEASED", prefs).flags and Flags.CINEMA)
        assertTrue(Categories.classify("┃NL┃ KERSTFILMS", prefs).flags and Flags.CHRISTMAS != 0)
        assertTrue(Categories.classify("┃NL┃ SINTERKLAAS", prefs).genres and Genre.KIDS.bit != 0L)
        // Not for us: other languages and the Turkish/Bollywood shelves inside the Dutch section.
        assertNull(Categories.classify("┃TR┃ DIZI", prefs).lang)
        assertNull(Categories.classify("┃NL┃ BOLLYWOOD", prefs).lang)
        assertNull(Categories.classify("┃NL┃ TURKS NU TE ZIEN", prefs).lang)
        assertNull(Categories.classify("┃HINDI┃ MOVIES", prefs).lang)
        assertNull(Categories.classify("FOR ADULTS", prefs).lang)
        // TV channels go by country.
        assertEquals("Jeugd", Categories.live("┃NL┃ JEUGD | BABY").label)
        assertEquals("Nederland HD", Categories.live("┃NL┃ NEDERLAND HD | TERUGKIJKEN ⏺").label)
        assertEquals(Country.NETHERLANDS, Categories.live("┃NL┃ JEUGD | BABY").country)
        assertEquals(Country.UK, Categories.live("┃UK┃ SKY CINEMA").country)
        assertTrue(Categories.live("FOR ADULTS").adult)
    }

    @Test fun readsGenreText() {
        assertEquals(Genre.COMEDY.bit or Genre.ROMANCE.bit, Genre.mask("Komedie, Romantiek"))
        assertEquals(Genre.ACTION.bit or Genre.ADVENTURE.bit or Genre.ANIMATION.bit, Genre.mask("Action & Adventure / Animation"))
        assertEquals(Genre.SCIFI.bit or Genre.FANTASY.bit, Genre.mask("Sci-Fi & Fantasy"))
        assertEquals(0L, Genre.mask("Star Wars saga"))
    }

    @Test fun tags() {
        assertEquals("NL", Tags.of("┃NL┃ NETFLIX"))
        assertEquals(Language.ENGLISH, Tags.language(Tags.of("┃USA┃ HBO")))
        assertNull(Tags.language(Tags.of("┃PPV┃ UFC PPV")))
    }

    /** Other providers write labels differently; all of these must be understood. */
    @Test fun readsOtherLabelFormats() {
        assertEquals("NL", Tags.of("NL: Movies 2024"))
        assertEquals("NL", Tags.of("(NL) Kids"))
        // In square brackets, in front or behind, alone or together with the bar.
        assertEquals("NL", Tags.of("[NL] Landman"))
        assertEquals("Landman", Titles.clean("[NL] Landman").name)
        assertEquals("Landman", Titles.clean("[NL] Landman (2024)").name)
        assertEquals("Landman", Titles.clean("Landman [NL]").name)
        assertEquals("NL", Tags.of("Landman [NL]"))
        assertEquals(Language.GERMAN, Tags.language(Tags.of("[DE] Landman")))
        assertEquals(Tags.MULTI, Tags.of("[MULTI] Landman"))
        assertNull(Tags.language(Tags.of("[MULTI] Landman")))
        assertEquals("Landman", Titles.clean("[MULTI] Landman").name)
        assertEquals("Landman", Titles.clean("NL┃ [NL] Landman").name)
        assertEquals("Landman", Titles.clean("NL┃ Landman [NL]").name)
        assertEquals("Landman", Titles.clean("[NL] ┃NL┃ Landman").name)
        assertEquals("NL", Tags.of("[NL] ┃NL┃ Landman"))
        assertEquals("Landman", Titles.clean("[NL] NL┃ Landman").name)
        assertEquals("UFC WWE", Titles.clean("NL┃ UFC ┃ WWE").name)
        assertEquals("Sirāt", Titles.clean("VO|STFR┃ Sirāt (2025)").name)
        assertEquals(0, Categories.classify("[NL] SERIES", prefs).lang)
        assertNull(Categories.classify("[DE] SERIES", prefs).lang)
        assertEquals("NL", Tags.of("|NL| Films"))
        assertEquals("NL", Tags.of("Movies | NL"))
        assertEquals("EN", Tags.of("Drama [EN]"))
        assertEquals("DE", Tags.of("DE: Kino"))
        // Not a label: an abbreviation that happens to come first.
        assertNull(Tags.of("FBI: Most Wanted"))
        assertNull(Tags.of("TV-Series"))
        assertEquals("Most Wanted", Titles.clean("NL: Most Wanted").name)
        // A code and a space, the way some providers write their titles.
        assertEquals("NL", Tags.of("NL Landman"))
        assertEquals(Language.GERMAN, Tags.language(Tags.of("DE Landman")))
        assertEquals("Landman", Titles.clean("NL Landman").name)
        assertEquals("Landman", Titles.clean("DE Landman (2024)").name)
        assertEquals("EN", Tags.of("EN The Rings of Power"))
        // "MULTI" is a label without a language, and never part of the name.
        assertEquals(Tags.MULTI, Tags.of("MULTI Landman"))
        assertNull(Tags.language(Tags.of("MULTI Landman")))
        assertNull(Tags.language(Tags.of("┃MULTI┃ Landman")))
        assertEquals("Landman", Titles.clean("MULTI Landman").name)
        assertEquals("The Lord of the Rings: The Rings of Power", Titles.clean("MULTI The Lord of the Rings: The Rings of Power").name)
        assertEquals("Landman", Titles.clean("MULTI NL Landman").name)
        // Titles that only look like a code and a space stay as they are.
        assertNull(Tags.of("IT Chapter Two"))
        assertEquals("IT Chapter Two", Titles.clean("IT Chapter Two").name)
        assertNull(Tags.of("US Marshals"))
        assertNull(Tags.of("DE KAMPIOENEN"))
        assertEquals("DE KAMPIOENEN", Titles.clean("DE KAMPIOENEN").name)
        assertEquals("De Luizenmoeder", Titles.clean("De Luizenmoeder").name)
        assertNull(Tags.of("UFO Sightings"))
        assertNull(Tags.of("NL"))
        // A code and then the heavy bar, nothing in front: how this provider writes every name.
        assertEquals("NL", Tags.of("NL┃ Landman"))
        assertEquals("Landman", Titles.clean("NL┃ Landman").name)
        assertEquals(Language.GERMAN, Tags.language(Tags.of("DE┃ Landman")))
        assertEquals(Tags.MULTI, Tags.of("MULTI┃ The Lord of the Rings: The Rings of Power (2022)"))
        assertNull(Tags.language(Tags.of("MULTI┃ NETFLIX")))
        assertEquals("The Lord of the Rings: The Rings of Power", Titles.clean("MULTI┃ The Lord of the Rings: The Rings of Power (2022)").name)
        assertEquals("Landman", Titles.clean("FR┃ Landman (2024)").name)
        assertEquals(Language.TELUGU, Tags.language(Tags.of("TELUGU┃ The Lord of the Rings: The Rings of Power (2022)")))
        assertEquals(Language.URDU, Tags.language(Tags.of("PAKISTAN┃ URDU TV SHOWS")))
        assertEquals(Language.FRENCH, Tags.language(Tags.of("CA FR┃ TVA")))
        assertEquals(Language.ENGLISH, Tags.language(Tags.of("CA EN┃ CBC")))
        assertEquals("NPO 1", Titles.channel("NL┃ NPO 1"))
        assertEquals("Cooper & Fry", Titles.clean("NL┃ ┃NL┃ Cooper & Fry (2025)").name)
        assertEquals("[REC]", Titles.clean("NL┃ [REC]").name)
        assertEquals("DE HOPI SNELLE SHOW!", Titles.clean("NL┃ DE HOPI SNELLE SHOW! (2026)").name)
        assertEquals(Language.TURKISH, Tags.language(Tags.of("TR-3D┃ Venom: Zehirli Öfke")))
        assertEquals("Venom: Zehirli Öfke", Titles.clean("TR-3D┃ Venom: Zehirli Öfke").name)
        assertEquals(0, Categories.classify("NL┃ HULU", prefs).lang)
        assertNull(Categories.classify("DE┃ HULU", prefs).lang)
        assertNull(Categories.classify("FR┃HORROR | HORREUR", prefs).lang)
        assertEquals(1, Categories.classify("EN┃ APPLE TV+", prefs).lang)
        assertTrue(ProviderProfile.of(listOf("NL┃ HULU", "DE┃ HULU", "MULTI┃ NETFLIX", "EN┃ FOX")).labelsLanguages)
        // Languages named in words.
        assertEquals(0, Categories.classify("Dutch Movies", prefs).lang)
        assertEquals(0, Categories.classify("Nederlandse films", prefs).lang)
        assertNull(Categories.classify("German Cinema", prefs).lang)
        assertNull(Categories.classify("Turkse series", prefs).lang)
        assertNull(Categories.classify("FR: Films", prefs).lang)
    }

    /** The viewer's languages, in their order, decide what stays; the rest goes. */
    @Test fun followsHomeLanguage() {
        val german = ContentPrefs(listOf(Language.GERMAN, Language.ENGLISH))
        assertEquals(0, Categories.classify("┃DE┃ KINO", german).lang)
        assertEquals(1, Categories.classify("┃EN┃ ACTION", german).lang)
        assertNull(Categories.classify("┃NL┃ FILMS", german).lang)
        assertNull(Categories.classify("┃BE┃ VLAAMS", german).lang)
        val turkish = ContentPrefs(listOf(Language.TURKISH, Language.ENGLISH))
        assertEquals(0, Categories.classify("┃TR┃ DIZI", turkish).lang)
        assertNull(Categories.classify("┃NL┃ FILMS", turkish).lang)
        // Flemish viewers get Dutch titles as their own.
        assertEquals(0, Categories.classify("┃NL┃ FILMS", ContentPrefs(listOf(Language.FLEMISH, Language.DUTCH, Language.ENGLISH))).lang)
        assertEquals(0, Categories.classify("┃BE┃ VLAAMSE FILMS", prefs).lang)
        assertNull(Categories.classify("┃BE┃ VLAAMSE FILMS", ContentPrefs(listOf(Language.DUTCH, Language.ENGLISH))).lang)
        // English not chosen: only the home language.
        assertNull(Categories.classify("┃EN┃ ACTION", ContentPrefs(listOf(Language.DUTCH))).lang)
    }

    /** A provider that hardly labels languages keeps everything instead of ending up empty. */
    @Test fun handlesProvidersWithoutLanguageLabels() {
        val names = listOf("Movies 2024", "Action", "Comedy", "Kids", "Sports", "News", "Documentaries", "Horror", "Netflix Series", "4K")
        val profile = ProviderProfile.of(names)
        assertFalse(profile.labelsLanguages)
        assertEquals(Country.NETHERLANDS, Categories.countryOf(Categories.live("News"), "CNN", prefs, profile))
        Categories.classify("Netflix Series", prefs, profile).let { assertEquals(0, it.lang); assertFalse(it.labelled); assertEquals(Service.NETFLIX.bit, it.services) }
        // The usual "┃NL┃ …" provider is recognised as labelling.
        assertTrue(ProviderProfile.of(listOf("┃NL┃ FILMS", "┃EN┃ DRAMA", "┃DE┃ KINO", "TOP 100")).labelsLanguages)
    }

    /** Genre and list words in the languages a viewer can choose. */
    @Test fun readsGenresInOtherLanguages() {
        assertEquals(Genre.COMEDY.bit, Genre.mask("KOMÖDIE"))
        assertEquals(Genre.CRIME.bit, Genre.mask("Krimi"))
        assertEquals(Genre.COMEDY.bit, Genre.mask("Comédie"))
        assertEquals(Genre.HORROR.bit, Genre.mask("Épouvante"))
        assertEquals(Genre.ANIMATION.bit, Genre.mask("Animación"))
        assertEquals(Genre.SCIFI.bit, Genre.mask("Bilim Kurgu"))
        assertTrue(Genre.mask("Enfants") and Genre.KIDS.bit != 0L)
        assertEquals(0L, Genre.mask("Warner Bros"))   // "war" only as a whole word
        assertTrue(Categories.flagsOf("┃DE┃ WEIHNACHTSFILME") and Flags.CHRISTMAS != 0)
        assertTrue(Categories.flagsOf("┃FR┃ NOËL") and Flags.CHRISTMAS != 0)
        assertTrue(Categories.flagsOf("EN: Trending Now") and Flags.TOP != 0)
        assertTrue(Categories.flagsOf("┃NL┃ TOP 100") and Flags.TOP != 0)
    }

    @Test fun parsesPastedLinks() {
        val s = CredentialParser.parse("hier: http://example.com:8080/get.php?username=abc&password=d%40f&type=m3u_plus")!!
        assertEquals("http://example.com:8080", s.host); assertEquals("abc", s.username); assertEquals("d@f", s.password)
        assertEquals("u1", CredentialParser.parse("Server: example.com\nGebruikersnaam: u1\nWachtwoord: p1")!!.username)
        assertNull(CredentialParser.parse("geen gegevens"))
    }
}
