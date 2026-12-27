package nl.boschtv.tv.data.sport

/** Where the eleven stand: ESPN gives a formation ("4-2-3-1") and a position each ("CD-L"), not a place on the pitch. */
internal object Formation {
    /** The eleven in rows from the goalkeeper forward, from left to right; [players] with their position. */
    fun <T> rows(formation: String?, players: List<Pair<String, T>>): List<List<T>> {
        val ordered = players.sortedBy { depth(it.first) }
        val counts = formation?.split('-')?.mapNotNull { it.trim().toIntOrNull() }?.takeIf { it.sum() == players.size - 1 }
        val rows = if (counts == null) ordered.groupBy { depth(it.first).coerceAtMost(FORWARD) }.values.toList()
        else {
            var from = 0
            (listOf(1) + counts).map { n -> ordered.subList(from, from + n).also { from += n } }
        }
        return rows.map { row -> row.sortedBy { side(it.first) }.map { it.second } }
    }

    private const val FORWARD = 5

    private fun depth(position: String): Int = when (position.substringBefore('-')) {
        "G", "GK" -> 0
        "CD", "CB", "LB", "RB", "LCB", "RCB", "D" -> 1
        // ESPN calls the one man between defence and midfield in 3-1-4-2 a sweeper.
        "DM", "SW", "LWB", "RWB" -> 2
        "CM", "LM", "RM", "M", "LCM", "RCM" -> 3
        "AM", "LAM", "RAM" -> 4
        // The one in the middle is the furthest forward: in 3-4-2-1 the other two play behind him.
        "F", "ST" -> FORWARD + 1
        else -> FORWARD
    }

    private fun side(position: String): Int = when {
        position.endsWith("-L") || position.length == 3 && position[0] == 'L' -> -1
        position.endsWith("-R") || position.length == 3 && position[0] == 'R' -> 1
        position.startsWith("L") -> -2
        position.startsWith("R") -> 2
        else -> 0
    }
}
