package nl.boschtv.tv.sport

import nl.boschtv.tv.data.sport.EspnParser
import nl.boschtv.tv.data.sport.EventState
import nl.boschtv.tv.data.sport.SessionKind
import nl.boschtv.tv.data.sport.SportRanking
import org.junit.Assert.assertEquals
import org.junit.Test

class SportRankingTest {
    private val now = at("2026-12-09T20:53:00Z")
    private val cl = EspnParser.soccer(fixture("champions-league.json"))
    private val f1 = EspnParser.f1(fixture("f1-abu-dhabi.json"))

    private fun cl(id: String) = cl.first { it.id == id }
    private fun f1(kind: SessionKind) = f1.first { it.f1!!.kind == kind }

    @Test fun liveFirstThenSoonThenLaterThenRecentResults() {
        val eredivisie = cl("401915369").copy(id = "ere", league = "ned.1", state = EventState.PRE, start = at("2026-12-10T13:30:00Z"))
        val premierLeague = cl("401915369").copy(id = "pl", league = "eng.1", state = EventState.PRE, start = at("2026-12-09T22:00:00Z"))
        val race = f1(SessionKind.RACE).copy(state = EventState.PRE, start = at("2026-12-09T22:30:00Z"))
        val practice = f1(SessionKind.PRACTICE).copy(state = EventState.LIVE, start = at("2026-12-09T20:30:00Z"))
        val nextWeek = cl("401915369").copy(id = "far", league = "ned.1", state = EventState.PRE, start = at("2026-12-12T15:30:00Z"))
        val oldResult = cl("401915283").copy(id = "old", start = at("2026-12-09T12:00:00Z"), end = at("2026-12-09T14:00:00Z"))

        val ranked = SportRanking.rank(cl + listOf(eredivisie, premierLeague, race, practice, nextWeek, oldResult), now).map { it.id }
        assertEquals(
            listOf(
                // Live: PSV (a Dutch club) first, then the rest of the Champions League, F1 practice last.
                "401915366", "401915367", "401915368", "401915281", "401915370", "401915369", "401915365", practice.id,
                // Starting within three hours: the F1 race above the Premier League.
                race.id, "pl",
                // Later.
                "ere",
                // Finished in the last three hours: most recent first.
                "401915283", "401915282",
            ),
            ranked,
        )
    }

    @Test fun f1RaceAndQualifyingAbovePractice() {
        val live = f1.map { it.copy(state = EventState.LIVE) }
        val order = SportRanking.rank(live, now).map { it.f1!!.kind }
        assertEquals(listOf(SessionKind.RACE, SessionKind.QUALIFYING), order.take(2))
        assertEquals(SessionKind.PRACTICE, order.last())
    }

    @Test fun oldWeekendIsGone() {
        assertEquals(emptyList<Any>(), SportRanking.rank(f1, now))
    }
}
