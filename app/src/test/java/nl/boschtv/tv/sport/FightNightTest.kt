package nl.boschtv.tv.sport

import nl.boschtv.tv.data.sport.FightNight
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.time.Instant

/** Which official poster belongs to a fight night in the guide; the titles are TMDB's own of 2026. */
class FightNightTest {
    private val found = listOf(
        "UFC 324: Gaethje vs. Pimblett" to "2026-01-24", "UFC 325: Volkanovski vs. Lopes 2" to "2026-01-31",
        "Countdown to WWE Survivor Series: WarGames 2026" to "2026-11-28", "WWE Survivor Series: WarGames 2026" to "2026-11-28", "WWE Survivor Series 2011" to "2011-11-21",
        "Rivals: Fury v Joshua" to "2026-11-10", "Tyson Fury vs. Anthony Joshua" to "2026-12-11",
        "Tyson Fury vs. Oleksandr Usyk" to "2024-05-18", "Oleksandr Usyk vs. Tyson Fury II" to "2024-12-21", "UFC 32: Showdown" to null,
    )
    private fun at(day: String) = Instant.parse("${day}T21:00:00Z").toEpochMilli()
    private fun pick(title: String, day: String) = FightNight.pick(title, at(day), found).let { if (it < 0) null else found[it].first }

    @Test fun `a numbered night is that number and no other`() {
        assertEquals(FightNight.Ask("ufc 325", null), FightNight.ask("MMA: UFC 325 Volkanovski - Lopes", at("2026-01-31")))
        assertEquals("UFC 325: Volkanovski vs. Lopes 2", pick("UFC 325", "2026-01-31"))
        assertEquals("UFC 32: Showdown", pick("UFC 32", "2026-01-31"))
        assertNull(pick("UFC 326", "2026-01-31"))
    }

    @Test fun `a fight is found by both names`() {
        assertEquals(FightNight.Ask("fury joshua", null), FightNight.ask("Boksen: Tyson Fury - Anthony Joshua 2 (herhaling)", at("2026-12-11")))
        assertEquals("Tyson Fury vs. Anthony Joshua", pick("Boksen: Fury tegen Joshua", "2026-12-12"))
        // The rematch is another night: the nearest in time.
        assertEquals("Oleksandr Usyk vs. Tyson Fury II", pick("Fury vs. Usyk", "2024-12-22"))
        assertNull(pick("Boxing: Fury vs Wilder", "2026-12-12"))
    }

    @Test fun `a name alone needs the week too`() {
        assertEquals(FightNight.Ask("wwe survivor series", 2026), FightNight.ask("WWE Survivor Series", at("2026-11-28")))
        assertEquals("WWE Survivor Series: WarGames 2026", pick("WWE Survivor Series", "2026-11-29"))
        assertNull(pick("WWE Survivor Series", "2026-10-01"))
        assertNull(FightNight.ask("Boxing", at("2026-10-01")))
    }
}
