package nl.boschtv.tv

import nl.boschtv.tv.core.Categories
import nl.boschtv.tv.core.ChannelLabel
import nl.boschtv.tv.core.ContentPrefs
import nl.boschtv.tv.core.Country
import nl.boschtv.tv.core.Language
import nl.boschtv.tv.core.Mark
import nl.boschtv.tv.core.ProviderProfile
import nl.boschtv.tv.core.Titles
import nl.boschtv.tv.core.TvCountry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Which country a channel is from, which languages a film can be watched in, and the viewer's two lists. */
class CountryTest {
    private fun group(name: String) = Country.ofCategory(name)

    @Test fun readsTheCountryOfAGroup() {
        assertEquals(Country.IRAN, group("Iran | GEM"))
        assertEquals(Country.AFGHANISTAN, group("Afghanstan"))
        assertEquals(Country.EMIRATES, group("United Arab Emirates"))
        assertEquals(Country.INDIA, group("UK India"))
        assertEquals(Country.CANADA, group("Canada | French"))
        assertEquals(Country.AFRICA, group("Africa DSTV"))
        assertEquals(Country.KURDISTAN, group("Kurdish HD"))
        assertEquals(Country.NETHERLANDS, group("┃NL┃ SPORT"))
        assertEquals(Country.BELGIUM, group("┃BE┃ VLAAMS"))
        assertEquals(Country.NETHERLANDS, group("┃NL┃ ENGLISH PREMIER LEAGUE"))
        // A competition says where the matches are, not who shows them; without a label in front it is all there is.
        assertEquals(Country.NETHERLANDS, group("NL┃ KIJK SAUDI PRO LEAGUE"))
        assertEquals(Country.NETHERLANDS, group("┃NL┃ SPANISH LA LIGA"))
        assertEquals(group("SAUDI ARABIA"), group("SAUDI PRO LEAGUE"))
        assertEquals(Country.TURKEY, group("┃NL┃ TURKS NU TE ZIEN"))
        assertNull(group("4K Channels"))
    }

    /** Radio stations without a country are no TV channels; a country's own radio group stays. */
    @Test fun radioWithoutACountryIsLeftOut() =
        assertEquals(listOf(true, true, false, false), listOf("RADIO", "Radio Stations", "IR | Radio", "Radiology Channel").map { Categories.live(it).radio })

    @Test fun readsTheLabelInFrontOfAChannel() {
        assertEquals(ChannelLabel(Country.IRAN, "GEM TV"), ChannelLabel.of("IR: GEM TV"))
        assertEquals(ChannelLabel(Country.ALGERIA, "Canal Algérie"), ChannelLabel.of("Dz| Canal Algérie"))
        assertEquals(ChannelLabel(Country.AFRICA, "Novela"), ChannelLabel.of("Af | DSTV: Novela"))
        assertEquals(ChannelLabel(Country.ARAB_WORLD, "beIN 1"), ChannelLabel.of("Sport | Ar: beIN 1"))
        assertEquals(ChannelLabel(Country.CROATIA, "HRT 1"), ChannelLabel.of("Ex-Yu | Hr: HRT 1"))
        assertEquals(ChannelLabel(null, "Cops: Reloaded"), ChannelLabel.of("Cops: Reloaded"))
        assertEquals("GEM TV HD", Titles.channel("IR: GEM TV HD")); assertEquals("NPO 1", Titles.channel("Nl: NPO 1"))
        assertEquals("CSI: Miami", Titles.channel("CSI: Miami")); assertTrue(Titles.isDivider("✦●✦ Nl: Sport ✦●✦"))
    }

    @Test fun aChannelGoesByItsGroupThenItsLabelThenItsBrand() {
        val sorted = ProviderProfile(labelsLanguages = false, labelsCountries = true)
        fun of(group: String, name: String, p: ProviderProfile = sorted) = Categories.countryOf(Categories.live(group), name, ContentPrefs(), p)
        assertEquals(Country.IRAN, of("Iran", "Manoto"))
        assertEquals(Country.UK, of("VIP Sports", "Spt-VIP | UK: Sky"))
        assertEquals(Country.ARAB_WORLD, of("4K Channels", "beIN Sports 1"))
        assertEquals(Country.INTERNATIONAL, of("4K Channels", "HBO Live"))
        // A provider that sorts by topic only: everything is simply the viewer's.
        assertEquals(Country.NETHERLANDS, of("Sports", "ESPN 1", ProviderProfile(labelsLanguages = false)))
    }

    private val persian = ContentPrefs(listOf(Language.PERSIAN, Language.ENGLISH), listOf(TvCountry(Country.IRAN)))
    private val persianVod = listOf("Irani New Movies", "Irani Classic Movies", "2026 Movies (Sub)", "2026 Movies (Dub)", "Animation (Dub)", "Popular Movies", "Turkish Movies", "Must Watch", "TV Show", "Theatre", "Mostanad")

    @Test fun aSubtitledOrDubbedGroupIsInTheProvidersOwnLanguage() {
        val profile = ProviderProfile.of(persianVod, listOf("Iran", "Netherlands", "France"))
        assertEquals(Language.PERSIAN, profile.base)
        val dub = Categories.classify("2026 Movies (Dub)", persian, profile)
        assertEquals(0, dub.lang); assertEquals(Language.PERSIAN, dub.language); assertEquals(Mark.DUB, dub.mark)
        assertEquals(Mark.SUB, Categories.classify("2026 Movies (Sub)", persian, profile).mark)
        assertNull(Categories.classify("Turkish Movies", persian, profile).lang)
        // Of no use to someone who does not understand Persian: the subtitles cannot be switched off either.
        val dutch = ContentPrefs()
        assertNull(Categories.classify("2026 Movies (Dub)", dutch, profile).lang)
        assertNull(Categories.classify("2026 Movies (Sub)", dutch, profile).lang)
        assertEquals(0, Categories.classify("Popular Movies", dutch, profile).lang)
        assertNull(Categories.classify("Irani New Movies", dutch, profile).lang)
    }

    @Test fun cleansNamesOfAPersianProvider() {
        fun clean(n: String) = Titles.clean(n).let { "${it.name}|${it.year}|${it.mark}" }
        assertEquals("Half Man|2026|DUB", clean("Half Man (2026) ᵈᵘᵇ - نیمه مرد"))
        assertEquals("Hercai|2019|SUB", clean("Hercai (2019~2021) ˢᵘᵇ - هرجایی"))
        assertEquals("Klute|1971|null", clean("Klute (1971) - کلوت"))
        assertEquals("معین|null|null", clean("معین"))
        for (n in listOf("FBI: Most Wanted", "DE KAMPIOENEN", "IT Chapter Two", "12.12: The Day", "3-Iron")) assertEquals(n, Titles.clean(n).name)
        assertEquals("The Matrix", Titles.clean("12. The Matrix (1999)", ranked = true).name)
    }

    @Test fun theOrderDecidesWhichLanguageComesFirst() {
        assertEquals(0, persian.rank(Language.PERSIAN)); assertEquals(1, persian.rank(Language.ENGLISH)); assertNull(persian.rank(Language.DUTCH))
        // Flemish belongs to Dutch, but only when it was chosen; Dutch always suits a Fleming.
        assertEquals(0, ContentPrefs().rank(Language.FLEMISH))
        assertNull(ContentPrefs(listOf(Language.DUTCH)).rank(Language.FLEMISH))
        assertEquals(1, ContentPrefs().rank(Language.ENGLISH))
    }

    @Test fun oldSettingsBecomeTheLists() {
        val p = ContentPrefs.legacy(Language.DUTCH, belgian = true, english = true, englishLive = false)
        assertEquals(listOf(Language.DUTCH, Language.FLEMISH, Language.ENGLISH), p.languages)
        assertEquals(listOf(TvCountry(Country.NETHERLANDS), TvCountry(Country.BELGIUM), TvCountry(Country.UK, sportOnly = true)), p.tv)
        assertFalse(Language.FLEMISH in ContentPrefs.legacy(Language.DUTCH, belgian = false, english = true, englishLive = false).languages)
        assertTrue(TvCountry(Country.UK) in ContentPrefs.legacy(Language.DUTCH, belgian = true, english = true, englishLive = true).tv)
    }

    @Test fun theListsAreStoredAndReadBack() {
        val p = ContentPrefs(listOf(Language.PERSIAN, Language.ENGLISH), listOf(TvCountry(Country.IRAN), TvCountry(Country.UK, true), TvCountry(Country.KURDISTAN)))
        assertEquals("PERSIAN,ENGLISH", p.storedLanguages); assertEquals("IR,UK:sport,KURDISTAN", p.storedTv)
        val back = ContentPrefs().with(p.storedLanguages, p.storedTv)
        assertEquals(p.languages, back.languages); assertEquals(p.tv, back.tv)
        // Nothing stored, or nothing that is known any more: what there was.
        assertEquals(ContentPrefs(), ContentPrefs().with(null, null)); assertEquals(ContentPrefs(), ContentPrefs().with("NOPE", "XX"))
    }

    /** A favourite keeps pointing at its channel, whatever the lists say now. */
    @Test fun channelsKeepTheirNumbers() {
        val p = ContentPrefs()
        assertEquals("0", p.prefix(Country.NETHERLANDS)); assertEquals("1", p.prefix(Country.BELGIUM)); assertEquals("2", p.prefix(Country.UK)); assertEquals("IR", p.prefix(Country.IRAN))
        for (c in Country.entries) assertEquals(c, p.countryOf(p.prefix(c) + "/x"))
        for (c in Country.entries) assertEquals(c, Country.stored(c.code))
        assertTrue(p.moved("2", Country.USA)); assertFalse(p.moved("2", Country.IRAN))
    }

    @Test fun noTwoCountriesShareALabel() {
        val all = Country.entries.flatMap { it.codes }
        assertEquals(all.size, all.toSet().size)
    }
}
