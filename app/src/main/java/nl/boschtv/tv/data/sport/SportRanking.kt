package nl.boschtv.tv.data.sport

/** Order of the "Live sport" row, for a Dutch viewer. */
object SportRanking {
    private const val HOUR = 3600_000L

    private val dutchClubs = setOf(
        "ajax", "ajax amsterdam", "psv", "psv eindhoven", "feyenoord", "az", "az alkmaar", "fc twente", "twente", "fc utrecht",
        "utrecht", "heerenveen", "sc heerenveen", "nec", "nec nijmegen", "go ahead eagles", "sparta rotterdam", "fortuna sittard",
        "pec zwolle", "heracles almelo", "nac breda", "fc groningen", "groningen", "willem ii", "excelsior", "telstar",
        "fc volendam", "rkc waalwijk", "vitesse", "almere city", "netherlands",
    )

    /**
     * What is on now first, then what starts soon, then the rest of the day, then results of the last few
     * hours. Within each: Dutch clubs and the Eredivisie, the Champions League, the other European cups,
     * the big five leagues, the rest. An F1 race sits with the Dutch matches, qualifying and sprint with
     * the Champions League, practice below the big five. The World Darts Championship comes with the Champions League, its last days on top;
     * a fight night with the European cups, tennis below the big five. Finished events older than three hours and
     * events more than a day away are left out.
     */
    fun rank(events: List<SportEvent>, now: Long = System.currentTimeMillis()): List<SportEvent> {
        fun group(e: SportEvent) = when (e.state) {
            EventState.LIVE -> 0
            EventState.PRE -> if (e.start - now < 3 * HOUR) 1 else 2
            EventState.DONE -> 3
        }
        return events
            .filter { e ->
                when (e.state) {
                    EventState.LIVE -> true
                    EventState.PRE -> e.start - now < 24 * HOUR
                    EventState.DONE -> now - e.end < 3 * HOUR
                }
            }
            .distinctBy { it.id }
            .sortedWith(compareBy<SportEvent>({ group(it) }, { weight(it) }, { if (it.state == EventState.DONE) -it.start else it.start }))
    }

    /** Lower comes first. */
    fun weight(e: SportEvent): Int {
        e.f1?.let { s ->
            return when (s.kind) {
                SessionKind.RACE -> 0
                SessionKind.QUALIFYING, SessionKind.SPRINT -> 1
                SessionKind.SPRINT_QUALIFYING -> 2
                SessionKind.PRACTICE -> 4
            }
        }
        e.tournament?.let { t ->
            val bouts = t.sessions.firstOrNull { it.start == e.start }?.bouts.orEmpty()
            val late = bouts.any { it.stage == Stage.QUARTER_FINAL || it.stage == Stage.SEMI_FINAL || it.stage == Stage.FINAL }
            return when (t.kind) {
                SportKind.DARTS -> if (late) 0 else 1
                SportKind.FIGHTING -> 2
                else -> if (late) 3 else 4
            }
        }
        return when {
            // The second division has clubs of the first one's past (Vitesse, NAC): it stays below the European cups.
            e.league == "ned.2" -> 2
            e.league == "ned.1" || e.league == "ned.cup" || isDutch(e.home) || isDutch(e.away) -> 0
            e.league == "uefa.champions" || e.league in Leagues.tournaments -> 1
            e.league == "uefa.europa" || e.league == "uefa.europa.conf" -> 2
            e.league in Leagues.topFive -> 3
            else -> 5
        }
    }

    private fun isDutch(t: Team?) = t != null && (Names.fold(t.name) in dutchClubs || Names.fold(t.shortName) in dutchClubs)
}
