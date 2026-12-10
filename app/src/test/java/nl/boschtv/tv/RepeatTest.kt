package nl.boschtv.tv

import nl.boschtv.tv.data.sport.EventState
import nl.boschtv.tv.data.sport.GuideItem
import nl.boschtv.tv.data.sport.MatchFinder
import nl.boschtv.tv.data.sport.Names
import nl.boschtv.tv.data.sport.Sport
import nl.boschtv.tv.data.sport.SportEvent
import nl.boschtv.tv.data.sport.Team
import org.junit.Assert.assertEquals
import org.junit.Test
import java.time.ZonedDateTime

/** Ziggo Sport 2 in the night of 10 to 11 December 2026: last evening's Europa League matches again. */
class RepeatTest {
    private fun at(s: String) = ZonedDateTime.parse(s).toInstant().toEpochMilli()
    private fun team(name: String, short: String = name) = Team(name, name, short, short.take(3).uppercase(), Names.aliases(name, short, null, null), null, 1)
    private fun match(id: String, home: Team, away: Team, start: String) =
        SportEvent(id, Sport.SOCCER, "uefa.europa", "Europa League", at(start), at(start) + 110 * 60_000L, EventState.DONE, "FT", home, away)

    private val nec = match("1", team("FC Ararat-Armenia", "Ararat-Armenia"), team("NEC Nijmegen", "NEC"), "2026-12-10T18:45:00+01:00")
    private val az = match("2", team("AZ Alkmaar", "AZ"), team("Sturm Graz"), "2026-12-10T21:00:00+01:00")

    private fun item(start: String, stop: String, subtitle: String?, description: String) =
        GuideItem("0/zs2", "Ziggo Sport 2", "NL", at(start), at(stop), "UEFA Europa League", subtitle, description, "Sport Voetbal")

    @Test fun `a match on again hours after it was played is a repeat`() {
        val guide = listOf(
            item("2026-12-11T00:00:00+01:00", "2026-12-11T01:45:00+01:00", "FC Ararat-Armenia - N.E.C", "Verslag van de wedstrijd FC Ararat-Armenia - N.E.C., gespeeld in de competitiefase."),
            item("2026-12-11T01:45:00+01:00", "2026-12-11T03:30:00+01:00", "AZ - SK Sturm Graz", "Verslag van de wedstrijd AZ - SK Sturm Graz, gespeeld in de competitiefase."),
        )
        assertEquals(listOf("1", "2"), MatchFinder.repeats(listOf(nec, az), guide).map { it.second.id })
    }

    @Test fun `the clubs only in the description, as the provider's guide writes them`() {
        val guide = listOf(item("2026-12-11T01:45:00+01:00", "2026-12-11T03:30:00+01:00", null, "Verslag van de wedstrijd AZ - SK Sturm Graz, gespeeld in de competitiefase."))
        assertEquals(listOf("2"), MatchFinder.repeats(listOf(nec, az), guide).map { it.second.id })
    }

    @Test fun `the live broadcast itself is not a repeat`() {
        val guide = listOf(item("2026-12-10T20:45:00+01:00", "2026-12-10T23:00:00+01:00", "AZ - SK Sturm Graz", "Verslag van de wedstrijd AZ - SK Sturm Graz."))
        assertEquals(emptyList<String>(), MatchFinder.repeats(listOf(nec, az), guide).map { it.second.id })
    }
}
