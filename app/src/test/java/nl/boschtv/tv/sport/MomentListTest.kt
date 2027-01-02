package nl.boschtv.tv.sport

import nl.boschtv.tv.data.LiveChannel
import nl.boschtv.tv.data.sport.EventState
import nl.boschtv.tv.data.sport.Follow
import nl.boschtv.tv.data.sport.LiveSport
import nl.boschtv.tv.data.sport.Moment
import nl.boschtv.tv.data.sport.MomentKind
import nl.boschtv.tv.data.sport.MomentList
import nl.boschtv.tv.data.sport.Sport
import nl.boschtv.tv.data.sport.SportEvent
import nl.boschtv.tv.data.sport.Team
import org.junit.Assert.assertEquals
import org.junit.Test

class MomentListTest {
    private fun channel(family: String) = LiveChannel(family, family, null, emptyList(), 1, emptyList())
    private fun team(id: String) = Team(id, "Club $id", "C$id", "C$id", emptyList(), null, null)
    private fun event(id: String, state: EventState, home: String = id + "1") = SportEvent(id, Sport.SOCCER, "ned.1", "", 0, 1, state, "", team(home), team(id + "2"))
    private fun of(e: SportEvent, family: String, vararg kinds: MomentKind): List<LiveSport.MatchMoment> {
        val m = LiveSport.Match(e, listOf(LiveSport.Version(channel(family), null, 0, 1)))
        return kinds.mapIndexed { i, k -> LiveSport.MatchMoment(m, Moment(k, "$i'", "P$i", true, i.toLong()), channel(family)) }
    }

    @Test fun yourClubsThenPlayingThenFinished() {
        val all = listOf(event("a", EventState.DONE), event("b", EventState.LIVE), event("c", EventState.DONE, "6"), event("d", EventState.LIVE))
        fun order(vararg keys: String) = MomentList.sorted(all, keys.map { Follow(1, it, it) }) { it }.map { it.id }
        assertEquals(listOf("b", "d", "a", "c"), order())
        assertEquals(listOf("c", "b", "d", "a"), order("FOOTBALL:6"))
    }

    @Test fun theMatchOnThisChannelApart() {
        val over = of(event("a", EventState.DONE), "one", MomentKind.GOAL)
        val here = of(event("b", EventState.LIVE), "one", MomentKind.GOAL, MomentKind.RED)
        val other = of(event("c", EventState.LIVE), "two", MomentKind.GOAL)
        // Two after each other on one channel: the one being played.
        assertEquals(MomentList.Laid(here, listOf(over, other)), MomentList.laid(over + here + other, "one"))
        assertEquals(MomentList.Laid(emptyList(), listOf(other)), MomentList.laid(other, "one"))
        assertEquals(MomentList.Laid(emptyList(), listOf(other)), MomentList.laid(other, null))
    }

    @Test fun whatWasMissedIsGoalsAndRedCardsInOrder() {
        val all = of(event("a", EventState.LIVE), "one", MomentKind.GOAL, MomentKind.YELLOW, MomentKind.RED, MomentKind.GOAL)
        assertEquals(listOf("0'", "2'", "3'"), MomentList.missed(all).map { it.moment.minute })
    }
}
