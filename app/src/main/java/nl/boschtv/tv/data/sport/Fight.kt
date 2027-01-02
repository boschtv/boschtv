package nl.boschtv.tv.data.sport

import nl.boschtv.tv.core.JsonObj
import nl.boschtv.tv.core.asObj
import kotlin.math.roundToInt

/** How a fight ended. [STOPPED] is what ESPN gives for both kinds of knockout. */
enum class Ending { KO, TKO, STOPPED, DOCTOR, SUBMISSION, RETIRED, DISQUALIFIED, UNANIMOUS, MAJORITY, SPLIT, DECISION, DRAW, NO_CONTEST }

enum class Stance {
    ORTHODOX, SOUTHPAW, SWITCH;

    companion object {
        fun of(words: String): Stance? = words.lowercase().let { w ->
            when { "southpaw" in w -> SOUTHPAW; "orthodox" in w -> ORTHODOX; "switch" in w -> SWITCH; else -> null }
        }
    }
}

/**
 * What the list of fights itself tells about one: [rounds] it is made for, the [judges]' totals for both, and ESPN's
 * numbers of the [fighters]. Boxing has the [ending] here too; for the UFC that is asked for per fight.
 */
data class OnCard(val rounds: Int?, val judges: List<Pair<Int, Int>> = emptyList(), val fighters: Pair<String, String>? = null, val ending: End? = null)

/** [round] and [clock] ("2:31") are when it ended, or how far it is now when [how] is null. */
data class End(val how: Ending?, val round: Int?, val clock: String?)

/** Of one of the two: [height] and [reach] in cm, [weight] in kg. [photo] is a cut-out without a background. */
data class Fighter(
    val nickname: String? = null,
    val record: String? = null,
    val age: Int? = null,
    val height: Int? = null,
    val reach: Int? = null,
    val weight: Double? = null,
    val stance: Stance? = null,
    val photo: String? = null,
)

/** What one of the two did in the fight. [control] is in seconds: how long they held the other down. */
data class FightNumbers(
    val knockdowns: Int,
    val strikes: Tries,
    val head: Int,
    val body: Int,
    val leg: Int,
    val takedowns: Tries,
    val submissions: Int,
    val control: Int,
)

/** What is known about one fight, the same for the UFC (ESPN) and boxing (Wikipedia). [titles] are the belts it is for. */
data class Fight(
    val one: Fighter? = null,
    val two: Fighter? = null,
    val end: End? = null,
    val numbers: Pair<FightNumbers, FightNumbers>? = null,
    val titles: List<String> = emptyList(),
)

internal const val INCH = 2.54
internal const val POUND = 0.45359237

/** ESPN's own pages about one fight of the UFC. */
object UfcParser {
    fun end(root: JsonObj): End? {
        val state = root.obj("type")?.str("state")
        if (state == null || state == "pre") return null
        return End(if (state == "post") ending(root.obj("result")?.str("name").orEmpty()) else null, root.int("period")?.takeIf { it > 0 }, root.str("displayClock"))
    }

    fun fighter(root: JsonObj): Fighter {
        fun cm(key: String) = root.double(key)?.takeIf { it > 0 }?.let { (it * INCH).roundToInt() }
        return Fighter(
            nickname = root.str("nickname"),
            age = root.int("age")?.takeIf { it > 0 },
            height = cm("height"),
            reach = cm("reach"),
            weight = root.double("weight")?.takeIf { it > 0 }?.let { (it * POUND * 10).roundToInt() / 10.0 },
            stance = Stance.of(root.obj("stance")?.str("text").orEmpty()),
            photo = root.obj("headshot")?.str("href"),
        )
    }

    /** Null as long as nobody counts. */
    fun numbers(root: JsonObj): FightNumbers? {
        val all = root.obj("splits")?.list("categories").orEmpty().mapNotNull { it.asObj() }.flatMap { c -> c.list("stats").mapNotNull { it.asObj() } }
            .associate { it.str("name") to it.str("displayValue").orEmpty() }
        if ("sigStrikesLanded" !in all) return null
        fun n(key: String): Int = all[key]?.toDoubleOrNull()?.roundToInt() ?: 0
        fun on(part: String): Int = n("sigDistance${part}StrikesLanded") + n("sigClinch${part}StrikesLanded") + n("sigGround${part}StrikesLanded")
        val time = Regex("""(\d+):(\d\d)""").matchEntire(all["timeInControl"].orEmpty())
        return FightNumbers(
            knockdowns = n("knockDowns"),
            strikes = Tries(n("sigStrikesLanded"), n("sigStrikesAttempted")),
            head = on("Head"),
            body = on("Body"),
            leg = on("Leg"),
            takedowns = Tries(n("takedownsLanded"), n("takedownsAttempted")),
            submissions = n("submissions"),
            control = time?.destructured?.let { (m, s) -> m.toInt() * 60 + s.toInt() } ?: 0,
        )
    }

    /** ESPN's "decision---unanimous", "kotko", "tko---doctors-stoppage". Null for one that is new to us. */
    private fun ending(name: String): Ending? = when {
        "doctor" in name -> Ending.DOCTOR
        name.startsWith("kotko") -> Ending.STOPPED
        name.startsWith("tko") -> Ending.TKO
        name.startsWith("ko") -> Ending.KO
        name.startsWith("submission") -> Ending.SUBMISSION
        "draw" in name -> Ending.DRAW
        "no-contest" in name -> Ending.NO_CONTEST
        "disqualification" in name || name == "dq" -> Ending.DISQUALIFIED
        "decision" !in name -> null
        "unanimous" in name -> Ending.UNANIMOUS
        "split" in name -> Ending.SPLIT
        "majority" in name -> Ending.MAJORITY
        else -> Ending.DECISION
    }
}
