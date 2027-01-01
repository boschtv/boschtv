package nl.boschtv.tv.sport

import nl.boschtv.tv.data.sport.EspnParser
import nl.boschtv.tv.data.sport.EventState
import nl.boschtv.tv.data.sport.GuideItem
import nl.boschtv.tv.data.sport.MatchFinder
import nl.boschtv.tv.data.sport.SessionKind
import nl.boschtv.tv.data.sport.Sport
import nl.boschtv.tv.data.sport.SportEvent
import nl.boschtv.tv.data.sport.Team
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Guide titles as providers wrote them on 2026-12-09, against that evening's ESPN scoreboard. */
class MatchFinderTest {
    private val cl = EspnParser.soccer(fixture("champions-league.json"))
    private val arsenal = cl.first { it.id == "401915367" }
    private val dortmund = cl.first { it.id == "401915368" }
    private val psv = cl.first { it.id == "401915366" }
    private val lask = cl.first { it.id == "401915281" }
    private val lens = cl.first { it.id == "401915370" }

    private fun item(
        title: String, subtitle: String? = null, from: String = "19:55", to: String = "22:05",
        country: String? = "NL", channel: String = "Ziggo Sport", key: String = channel, category: String? = "Sport",
        day: String = "2026-12-09", description: String? = null,
    ): GuideItem {
        val start = at("${day}T$from:00Z")
        var stop = at("${day}T$to:00Z")
        if (stop <= start) stop += 24 * 3600_000L
        return GuideItem(key, channel, country, start, stop, title, subtitle, description, category)
    }

    private fun yes(e: SportEvent, i: GuideItem) = assertTrue("${i.title} | ${i.subtitle}", MatchFinder.matches(e, i))
    private fun no(e: SportEvent, i: GuideItem) = assertFalse("${i.title} | ${i.subtitle}", MatchFinder.matches(e, i))

    @Test fun aRoundTheGuideNamesOnlyByItsLeagueGoesOnItsChannelsAsAGuess() {
        // A Friday in the Keuken Kampioen Divisie: one match named, the rest only "the league" on ESPN 2 and 3.
        val league = arsenal.leagueName
        val guide = listOf(
            item("$league: Arsenal - Real Madrid", channel = "Ziggo Sport"),
            item(league, channel = "ESPN 2"),
            item(league, channel = "ESPN 3"),
            item("$league samenvatting", channel = "ESPN 4", from = "22:05", to = "22:30"),
            item("ESPN Schakelen", channel = "ESPN 1"),
        )
        val named = MatchFinder.find(listOf(arsenal, dortmund), guide)
        assertEquals(listOf("Ziggo Sport"), named[arsenal.id]?.map { it.channelName })
        assertNull(named[dortmund.id])
        val round = MatchFinder.round(listOf(arsenal, dortmund), guide, named)
        assertNull(round[arsenal.id])
        // The channels it may be on, then the show that switches between all of them.
        assertEquals(listOf("ESPN 2", "ESPN 3"), round[dortmund.id]?.filter { !it.switching }?.map { it.channelName }?.sorted())
        assertEquals("ESPN 1", round[dortmund.id]?.last()?.channelName)
        assertTrue(round[dortmund.id]!!.all { it.guess })
    }

    // The Friday evening of 2027-01-01 as Sky Sports and Play Sports had it in the guide (times in UTC).
    private val leeds = SportEvent(
        "leeds", Sport.SOCCER, "eng.1", "Premier League", at("2027-01-01T20:00:00Z"), at("2027-01-01T22:00:00Z"), EventState.LIVE, "20'",
        Team("357", "Leeds United", "Leeds", "LEE", emptyList(), null, null), Team("368", "Everton", "Everton", "EVE", emptyList(), null, null),
    )
    private val host = "Leeds United play host to Everton at Elland Road in the Premier League."

    private fun friday(
        title: String, description: String? = null, from: String = "19:30", to: String = "22:30", channel: String = "Sky", country: String = "UK",
    ) = item(title, null, from, to, country, channel, category = null, day = "2027-01-01", description = description)

    @Test fun aMatchOnlyTheDescriptionNames() {
        yes(leeds, friday("Friday Night Football", host))
        yes(leeds, friday("Live FNF", "Leeds United v Everton (Kick-off 8.00pm). Coverage from Elland Road."))
        // Not a word of who plays.
        no(leeds, friday("Premier League", "Vanuit Elland Road in Leeds."))
        no(leeds, friday("Friday Night Football", "Everton travel to Elland Road."))
    }

    @Test fun aDescriptionThatIsNotOfTheMatchItself() {
        no(leeds, friday("Friday Night Football", "Highlights of Leeds United v Everton."))
        no(leeds, friday("The Football Show", host))
        no(leeds, friday("Sky Sports News", host))
        no(leeds, friday("Women’s Football", "Leeds United Women v Everton Women."))
        // Another match by its title, too short, over before it is well on its way, and a repeat at night.
        no(leeds, friday("Arsenal v Chelsea", "After Leeds United v Everton, more football."))
        no(leeds, friday("Friday Night Football", host, "19:55", "20:25"))
        no(leeds, friday("Friday Night Football", host, "18:00", "20:30"))
        no(leeds, friday("Friday Night Football", host, "23:30", "01:30"))
    }

    @Test fun aDescriptionWithTwoMatchesIsOfNeither() {
        val both = item("Football", null, "19:30", "22:30", "UK", category = null, description = "Arsenal v Real Madrid and Borussia Dortmund v Internazionale.")
        assertEquals(0, MatchFinder.find(listOf(arsenal, dortmund), listOf(both)).size)
        assertEquals(1, MatchFinder.find(listOf(arsenal), listOf(both)).size)
    }

    @Test fun theOtherChannelsOfItsLeagueComeAfterTheOnesThatShowIt() {
        val guide = listOf(
            friday("Premier League", "Vanuit Elland Road in Leeds.", channel = "Play Sports 1", country = "BE"),
            friday("Friday Night Football", host, channel = "Sky Sports Main Event"),
            friday("Premier League samenvatting", channel = "Play Sports 2", country = "BE"),
        )
        val found = MatchFinder.all(listOf(leeds), guide, "nl", emptyList())["leeds"]!!
        assertEquals(listOf("Sky Sports Main Event" to false, "Play Sports 1" to true), found.map { it.channelName to it.guess })
    }

    @Test fun dutchGuideHasTheMatchBelowTheCompetition() {
        yes(arsenal, item("UEFA Champions League", "Arsenal - Real Madrid", "20:00", "22:00"))
        yes(psv, item("UEFA Champions League", "PSV - Atlético Madrid", "19:50", "22:05"))
        yes(dortmund, item("UEFA Champions League", "Borussia Dortmund - Internazionale"))
        yes(lask, item("UEFA Champions League", "LASK Linz - Fenerbahçe", "19:55", "22:00"))
    }

    @Test fun clubsTheGuideCallsByAnotherName() {
        // Ziggo Sport's guide on 2026-12-10 (times in UTC); ESPN has Sint-Truidense and AGF.
        val conf = EspnParser.soccer(fixture("conference-league.json"))
        val ajax = conf.first { it.id == "401915630" }
        val twente = conf.first { it.id == "401915795" }
        yes(ajax, item("UEFA Conference League", "STVV - Ajax", "20:00", "22:00", day = "2026-12-10"))
        yes(twente, item("UEFA Conference League", "Aarhus GF - FC Twente", "20:20", "22:10", day = "2026-12-10"))
        no(twente, item("UEFA Conference League", "STVV - Ajax", "20:00", "22:00", day = "2026-12-10"))
    }

    @Test fun otherCountriesPutTheMatchInTheTitle() {
        yes(dortmund, item("Fudbal - Liga šampiona: Borussia Dortmund - Inter", country = "RS"))
        yes(dortmund, item("LIVE Champions League: Borussia Dortmund-Inter Etapa 6", country = "RO"))
        yes(dortmund, item("UEFA Champions League: Dortmund - Inter", country = "DE"))
        yes(arsenal, item("Arsenal / Real Madrid", from = "19:30", to = "22:15", country = "UK"))
        yes(arsenal, item("Arsenal FC - Real Madrid CF", country = "ES"))
        yes(psv, item("PSV x Atlético de Madrid - Ao Vivo", country = "BR"))
        yes(lens, item("Lens - Bodø/Glimt", country = "NO"))
        yes(lens, item("RC Lens - FK Bodo/Glimt", country = "FR"))
    }

    @Test fun anotherMatchIsNotThisOne() {
        no(arsenal, item("UEFA Champions League: Dortmund - Inter", country = "DE"))
        no(arsenal, item("UEFA Champions League", "Liverpool - FC Porto"))
        no(dortmund, item("UEFA Champions League", "Arsenal - Real Madrid"))
        // One club is not enough.
        no(arsenal, item("Arsenal TV", "Arsenal - Classic Matches"))
    }

    @Test fun showsAboutTheMatchAreNotTheMatch() {
        no(dortmund, item("Radiocronaca - Borussia Dortmund-Inter", country = "IT"))
        no(arsenal, item("UEFA Champions League Highlights", "Arsenal - Real Madrid", "20:00", "21:00", country = "UK"))
        no(arsenal, item("UEFA Champions League Hoogtepunten", "Arsenal - Real Madrid", "20:00", "21:00"))
        no(arsenal, item("Champions League samenvattingen", "Arsenal - Real Madrid", "20:00", "21:00"))
        no(arsenal, item("UEFA Champions League Studio", "Arsenal - Real Madrid", "19:00", "20:30"))
        no(arsenal, item("UEFA Matchday", "Arsenal - Real Madrid", "19:45", "21:00"))
        no(arsenal, item("Goals Show", "Arsenal - Real Madrid", "20:00", "22:00", country = "UK"))
        no(arsenal, item("ZDFsportstudio UEFA Champions League", "Arsenal - Real Madrid", "19:45", "22:00", country = "DE"))
        no(arsenal, item("Voetbalpraat", "Arsenal - Real Madrid", "20:00", "21:00", category = "Sport,Sporttalkshow"))
        // Not on at kick-off: the replay later that night, and a short news item.
        no(arsenal, item("UEFA Champions League", "Arsenal - Real Madrid", "23:00", "01:00"))
        no(arsenal, item("Sportnieuws", "Arsenal - Real Madrid", "20:00", "20:10"))
    }

    @Test fun versionsInTheViewersLanguageFirst() {
        val guide = listOf(
            item("Arsenal / Real Madrid", from = "19:30", to = "22:15", country = "UK", channel = "TNT Sports 1"),
            item("Arsenal - Real Madrid", from = "19:45", to = "22:00", country = "BE", channel = "Play Sports 2"),
            item("UEFA Champions League: Arsenal - Real Madrid", country = "DE", channel = "DAZN 1"),
            item("UEFA Champions League", "Arsenal - Real Madrid", "20:00", "22:00", channel = "Ziggo Sport 2"),
            item("Arsenal - Real Madrid", country = "BE", channel = "RTL Tipik (FR)"),
            item("Arsenal / Real Madrid", from = "19:30", to = "22:15", country = "UK", channel = "TNT Sports 1 HD", key = "TNT Sports 1"),
            item("UEFA Champions League: Dortmund - Inter", country = "DE", channel = "DAZN 2"),
        )
        val found = MatchFinder.find(cl, guide)
        assertEquals(listOf("Ziggo Sport 2", "Play Sports 2", "TNT Sports 1", "DAZN 1", "RTL Tipik (FR)"), found.getValue(arsenal.id).map { it.channelName })
        assertEquals(listOf("nl", "nl-BE", "en", "de", "fr"), found.getValue(arsenal.id).map { it.language })
        assertEquals(listOf("DAZN 2"), found.getValue(dortmund.id).map { it.channelName })
        assertNull(found[lens.id])
        // An English viewer gets the English channel first.
        assertEquals("TNT Sports 1", MatchFinder.find(cl, guide, "en").getValue(arsenal.id).first().channelName)
    }

    @Test fun languageFromCountry() {
        assertEquals("nl", MatchFinder.languageOf("NL"))
        assertEquals("nl-BE", MatchFinder.languageOf("BE", "Play Sports 1"))
        assertEquals("fr", MatchFinder.languageOf("BE", "Eleven Pro League 1 (FR)"))
        assertEquals("fr", MatchFinder.languageOf("be", "RTBF La Une"))
        assertEquals("en", MatchFinder.languageOf("UK"))
        assertEquals("en", MatchFinder.languageOf("US"))
        assertEquals("de", MatchFinder.languageOf("AT"))
        assertEquals("de", MatchFinder.languageOf("CH", "Blue Sport 1"))
        assertEquals("fr", MatchFinder.languageOf("CH", "RTS 2"))
        assertEquals("pt", MatchFinder.languageOf("BR"))
        assertEquals("pl", MatchFinder.languageOf("PL"))
        assertNull(MatchFinder.languageOf(null))
    }

    private val f1 = EspnParser.f1(fixture("f1-abu-dhabi.json"))
    private fun session(kind: SessionKind, n: Int = 0) = f1.first { it.f1!!.kind == kind && (n == 0 || it.f1!!.number == n) }

    @Test fun f1Sessions() {
        val race = session(SessionKind.RACE) // 2026-12-06 13:00
        val quali = session(SessionKind.QUALIFYING) // 2026-12-05 14:00
        yes(race, item("Formule 1", "GP van Abu Dhabi: Race", "12:30", "15:30", channel = "Viaplay TV", day = "2026-12-06"))
        yes(race, item("Abu Dhabi Grand Prix", null, "12:00", "16:00", country = "UK", channel = "Sky Sports F1", day = "2026-12-06"))
        yes(race, item("F1: Gran Premio di Abu Dhabi - Gara", null, "12:45", "15:15", country = "IT", day = "2026-12-06"))
        yes(quali, item("Formule 1", "GP van Abu Dhabi: Kwalificatie", "13:30", "15:30", day = "2026-12-05"))
        yes(session(SessionKind.PRACTICE, 3), item("Formule 1", "Vrije training 3", "10:25", "11:35", day = "2026-12-05"))

        // A session word that names another session.
        no(quali, item("Formule 1", "GP van Abu Dhabi: Race", "13:30", "15:30", day = "2026-12-05"))
        no(race, item("Formula 1 Sprint", null, "12:30", "14:00", country = "UK", day = "2026-12-06"))
        no(session(SessionKind.PRACTICE, 3), item("F1 Practice 2", null, "10:25", "11:35", country = "UK", day = "2026-12-05"))
        // What the guides of other countries call it, and the races it is not: another Grand Prix again, another year.
        fun f1(title: String, subtitle: String?, category: String, to: String = "15:15") = item(title, subtitle, "12:55", to, country = null, category = category, day = "2026-12-06")
        yes(race, f1("Formel 1: Großer Preis von Abu Dhabi", "Rennen", "Formel 1"))
        yes(race, f1("GP Abu Dhabi: Gara", null, "Sport, Motori"))
        yes(race, f1("Fórmula 1 2026 - Etihad Airways Abu Dhabi GP - Corrida", "Fia F1 World Championship 2026", "Automobilismo"))
        yes(race, f1("Formule 1", "Grand Prix d’Abou Dhabi : la course", "Sport"))
        no(race, f1("GP Canada: Gara", null, "Sport, Motori"))
        no(race, f1("F1 - GP de Austria", "Carrera", "Deportes"))
        no(race, f1("Formel 1: Großer Preis von Mexiko", "Rennen", "Formel 1"))
        no(race, f1("Formel 2: Großer Preis von Abu Dhabi", "Rennen", "Motorsport"))
        no(race, f1("Formula 1 2019: Abu Dhabi GP", "Race", "Motorsport"))
        no(race, f1("F1 Front Row", "Abu Dhabi GP", "Motorsport"))
        no(race, f1("MotoGP: Race", null, "Motorsport"))
        // A race takes more than an hour, and the talk before it ends when it starts.
        no(race, f1("Formule 1", "GP van Abu Dhabi: Race", "Sport", to = "13:50"))
        no(race, item("Formule 1", "GP van Abu Dhabi: Voorbeschouwing", "12:00", "13:00", day = "2026-12-06"))
        // Shows around F1, and the replay days later.
        no(race, item("F1 Academy Highlights", "GP van Nederland", "12:30", "14:00", day = "2026-12-06"))
        no(race, item("Formule 1 - In de Slipstream", "GP van Abu Dhabi", "12:30", "14:00", category = "Sporttalkshow", day = "2026-12-06"))
        no(race, item("Formule 1", "GP van Abu Dhabi: Race", "19:30", "22:00", day = "2026-12-09"))
        no(race, item("UEFA Champions League", "Arsenal - Real Madrid", "12:30", "15:00", day = "2026-12-06"))
    }

    @Test fun alertsOnlyForWhatCanBeLive() {
        val start = at("2026-12-09T19:00:00Z")
        assertEquals("Ajax - PSV |  | 120", true, MatchFinder.mayBeLive("Ajax - PSV", null, "Sport|Voetbal", start, start + 120 * 60_000L))
        assertEquals("Ajax vs. PSV |  | 120", true, MatchFinder.mayBeLive("Ajax vs. PSV", null, "Sport|Voetbal", start, start + 120 * 60_000L))
        assertEquals("Formule 1: GP van Abu Dhabi, Race |  | 120", true, MatchFinder.mayBeLive("Formule 1: GP van Abu Dhabi, Race", null, "Sport|Voetbal", start, start + 120 * 60_000L))
        assertEquals("Ajax - PSV |  | 30", false, MatchFinder.mayBeLive("Ajax - PSV", null, "Sport|Voetbal", start, start + 30 * 60_000L))
        assertEquals("Ajax - PSV | Samenvatting | 120", false, MatchFinder.mayBeLive("Ajax - PSV", "Samenvatting", "Sport|Voetbal", start, start + 120 * 60_000L))
        assertEquals("Ajax - PSV (rerun) |  | 120", false, MatchFinder.mayBeLive("Ajax - PSV (rerun)", null, "Sport|Voetbal", start, start + 120 * 60_000L))
        assertEquals("Ajax - PSV 2019 |  | 120", false, MatchFinder.mayBeLive("Ajax - PSV 2019", null, "Sport|Voetbal", start, start + 120 * 60_000L))
        assertEquals("Ajax - PSV 2026 |  | 120", true, MatchFinder.mayBeLive("Ajax - PSV 2026", null, "Sport|Voetbal", start, start + 120 * 60_000L))
        assertEquals("Studio Sport |  | 120", false, MatchFinder.mayBeLive("Studio Sport", null, "Sport|Voetbal", start, start + 120 * 60_000L))
    }
}
