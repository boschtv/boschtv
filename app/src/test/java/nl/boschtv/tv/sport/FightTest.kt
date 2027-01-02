package nl.boschtv.tv.sport

import com.squareup.moshi.JsonReader
import kotlinx.coroutines.runBlocking
import nl.boschtv.tv.core.JsonObj
import nl.boschtv.tv.core.asObj
import nl.boschtv.tv.data.sport.Boxing
import nl.boschtv.tv.data.sport.BoxingParser
import nl.boschtv.tv.data.sport.End
import nl.boschtv.tv.data.sport.Ending
import nl.boschtv.tv.data.sport.EspnParser
import nl.boschtv.tv.data.sport.EventState
import nl.boschtv.tv.data.sport.Fighter
import nl.boschtv.tv.data.sport.FightNumbers
import nl.boschtv.tv.data.sport.OnCard
import nl.boschtv.tv.data.sport.Session
import nl.boschtv.tv.data.sport.Side
import nl.boschtv.tv.data.sport.SportKind
import nl.boschtv.tv.data.sport.Stance
import nl.boschtv.tv.data.sport.Tournament
import nl.boschtv.tv.data.sport.Tries
import nl.boschtv.tv.data.sport.UfcParser
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant

class FightTest {
    private fun file(name: String) = FightTest::class.java.getResourceAsStream("/fights/$name.json")!!.reader().readText()
    private fun json(text: String): JsonObj = JsonReader.of(Buffer().writeUtf8(text)).readJsonValue().asObj()!!
    private fun night(key: String, start: String): Tournament {
        val at = Instant.parse(start).toEpochMilli()
        return Tournament("fight.$key", "Boxing: $key", SportKind.FIGHTING, null, listOf(key), listOf(Session(at, at + 4 * 3_600_000L, emptyList())))
    }

    private val paulJoshua = file("boxing_paul_joshua")
    private val furyUsyk = json(file("boxing_fury_usyk"))

    @Test fun aBoxingNight() {
        val (tour, main) = BoxingParser.night(json(paulJoshua), night("joshua paul", "2025-12-20T01:00:00Z"))!!
        assertEquals("Kaseya Center, Miami, Florida", tour.place)
        assertEquals("Wikipedia, CC BY-SA 4.0", tour.credit)
        val bouts = tour.sessions[0].bouts
        assertEquals(9, bouts.size)
        val last = bouts[8]
        assertEquals(listOf("Heavyweight", "Jake Paul", "12-1", "Anthony Joshua", "28-4"), listOf(last.group, last.one!!.name, last.one!!.record, last.two!!.name, last.two!!.record))
        assertEquals(listOf(EventState.DONE, false, true, 8), listOf(last.state, last.one!!.winner, last.two!!.winner, last.card!!.rounds))
        assertEquals(End(Ending.KO, 6, "1:31"), main.end)
        assertEquals(Fighter("El Gallo", "12-1", 28, 185, null, 98.2, Stance.ORTHODOX), main.one)
    }

    @Test fun whoWonIsNotGivenAwayByTheOrder() {
        val bouts = BoxingParser.night(json(paulJoshua), night("joshua paul", "2025-12-20T01:00:00Z"))!!.tour.sessions[0].bouts.dropLast(1)
        assertTrue(bouts.all { it.one!!.last.lowercase() <= it.two!!.last.lowercase() })
        assertTrue(bouts.any { it.one!!.winner } && bouts.any { it.two!!.winner })
    }

    @Test fun theJudges() {
        val (tour, main) = BoxingParser.night(furyUsyk, night("fury usyk", "2024-05-18T18:00:00Z"))!!
        assertEquals(listOf(112 to 115, 113 to 114, 114 to 113), tour.sessions[0].bouts.last().card!!.judges)
        assertEquals(Ending.SPLIT, main.end!!.how)
        assertEquals(listOf("WBA", "WBC", "IBF", "WBO", "IBO", "The Ring"), main.titles)
        assertEquals(Stance.SOUTHPAW, main.two!!.stance)
    }

    @Test fun aRematchIsAnotherNight() {
        val again = BoxingParser.night(furyUsyk, night("fury usyk", "2024-12-21T20:00:00Z"))!!
        assertTrue("Kingdom Arena" in again.tour.place!!)
        assertEquals(Ending.UNANIMOUS, again.main.end!!.how)
        assertNull(BoxingParser.night(furyUsyk, night("fury usyk", "2026-12-21T20:00:00Z")))
        assertNull(BoxingParser.night(furyUsyk, night("dubois usyk", "2024-05-18T18:00:00Z")))
    }

    @Test fun beforeTheFight() {
        val text = paulJoshua.replace(Regex("""\| ?result *= [^\\]*"""), "| result = ").replace("|def.", "|vs.")
            .replace(Regex("""\| align=\\"center\\" \|(KO|TKO|\{\{abbr[^}]*\}\})"""), "|")
        val (tour, main) = BoxingParser.night(json(text), night("joshua paul", "2025-12-20T01:00:00Z"))!!
        assertNull(main.end)
        val bouts = tour.sessions[0].bouts
        assertEquals(9, bouts.size)
        assertTrue(bouts.all { it.state == EventState.PRE && !it.one!!.winner && !it.two!!.winner })
    }

    @Test fun onlyTheNightsCalledAfterTwo() = runBlocking {
        var asked = 0
        val http = OkHttpClient.Builder().addInterceptor { chain ->
            asked++
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(200).message("OK").body(paulJoshua.toResponseBody("application/json".toMediaType())).build()
        }.build()
        val boxing = Boxing(http)
        assertNull(boxing.night(night("ufc 335", "2025-12-20T01:00:00Z")))
        assertEquals(0, asked)
        val t = night("joshua paul", "2025-12-20T01:00:00Z")
        assertEquals(t.id, boxing.night(t)!!.tour.id)
        boxing.night(t)
        assertEquals(1, asked)
    }

    @Test fun aFightOfTheUfc() {
        val fight = json(file("ufc_fight"))
        assertEquals(End(Ending.UNANIMOUS, 5, "5:00"), UfcParser.end(fight.obj("status")!!))
        assertEquals(FightNumbers(0, Tries(114, 202), 40, 31, 43, Tries(0, 0), 0, 0), UfcParser.numbers(fight.obj("statistics")!!))
        assertNull(UfcParser.numbers(json("""{"splits":{"categories":[]}}""")))
        assertEquals(Fighter("Do Bronxs", null, 37, 178, 188, 70.5, Stance.ORTHODOX, "x.png"),
            UfcParser.fighter(json("""{"height":70,"weight":155.5,"reach":74,"age":37,"stance":{"text":"Orthodox"},"nickname":"Do Bronxs","headshot":{"href":"x.png"}}""")))
    }

    @Test fun howItEnded() {
        fun how(name: String) = UfcParser.end(json("""{"period":2,"displayClock":"2:31","type":{"state":"post"},"result":{"name":"$name"}}"""))!!.how
        assertEquals(listOf(Ending.STOPPED, Ending.DOCTOR, Ending.SUBMISSION, Ending.SPLIT, Ending.DRAW, null),
            listOf("kotko", "tko---doctors-stoppage", "submission", "decision---split", "draw", "something").map(::how))
        assertEquals(End(null, 2, "2:31"), UfcParser.end(json("""{"period":2,"displayClock":"2:31","type":{"state":"in"}}""")))
        assertNull(UfcParser.end(json("""{"type":{"state":"pre"}}""")))
    }

    @Test fun judgesOfTheUfc() {
        fun judges(a: Int, b: Int, c: Int) = """"linescores":[{"value":${a + b + c},"linescores":[{"value":$a},{"value":$b},{"value":$c}]}]"""
        val t = EspnParser.ufc(json("""{"events":[{"id":"1","name":"UFC 1: A vs. B","competitions":[{
            "id":"2","date":"2026-12-06T03:00Z","type":{"abbreviation":"Middleweight"},"format":{"regulation":{"periods":5}},"status":{"type":{"state":"post"}},
            "competitors":[{"id":"8","order":2,"winner":true,"athlete":{"displayName":"B"},${judges(49, 48, 47)}},{"id":"7","order":1,"winner":false,"athlete":{"displayName":"A"},${judges(46, 47, 48)}}]}]}]}"""))[0]
        val b = t.sessions[0].bouts[0]
        assertEquals(OnCard(5, listOf(46 to 49, 47 to 48, 48 to 47), "7" to "8"), b.card)
        assertNull(b.one!!.score)
        assertTrue(b.one!!.parts.isEmpty())
    }

    @Test fun juniorKeepsHisName() {
        assertEquals(listOf("Mayweather Jr.", "van Gerwen", "Lopes"), listOf("Floyd Mayweather Jr.", "Michael van Gerwen", "Diego Lopes").map { Side(it).last })
    }
}
