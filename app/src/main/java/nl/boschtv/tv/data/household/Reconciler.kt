package nl.boschtv.tv.data.household

import nl.boschtv.tv.data.db.ContentIds
import nl.boschtv.tv.data.db.FavoriteEntity
import nl.boschtv.tv.data.db.HiddenEntity
import nl.boschtv.tv.data.db.MyListEntity
import nl.boschtv.tv.data.db.ProfileEntity
import nl.boschtv.tv.data.db.ProgressEntity
import nl.boschtv.tv.data.db.ProgressEntity.Companion.SUGGESTED
import nl.boschtv.tv.data.db.RatingEntity
import nl.boschtv.tv.data.db.RemovedEntity
import nl.boschtv.tv.data.db.WatchedEntity

/**
 * Makes this TV's own tables and the household's items say the same.
 *
 * Next to the tables a copy is kept of every item as the server last had it ([Known]). Both are merged: where the
 * result is not what the tables say, the tables are changed; where it is not what the server has, the item is to be
 * sent. Nothing has to be remembered about what still has to be sent, so nothing is lost when the app is closed
 * halfway, the server is away for a month, or a change is made while another one is on its way.
 *
 * The tables are changed all at once, and nobody else changes them meanwhile ([TablesStore]). The smart TV app has the
 * same thing in data/household/Reconciler.ts: what one does, the other has to do too.
 */
class Reconciler(private val tables: TablesStore, titles: TitleLook, private val ids: ByteArray) {
    /** An item as the server last had it. [item] null: it could not be read. [newer]: by a newer app, never saved over. */
    class Known(val id: String, val rev: Long, val item: Item?, val newer: Boolean)

    class ToSend(val id: String, val base: Long, val item: Item)

    class Outcome {
        val send = ArrayList<ToSend>()

        /** The tables were changed. */
        var changed = false

        /** Series something was seen of on another device, for their next episode. */
        val series = LinkedHashSet<TitleAt>()
    }

    private val known = LinkedHashMap<String, Known>()
    private val homes = Homes(titles)

    /** Profiles that were just joined with somebody of the household, by their id here: see [further]. */
    private val joined = HashSet<Long>()

    operator fun get(id: String): Known? = known[id]

    /** The catalog has other titles than before. */
    fun catalogChanged() = homes.forget()

    /** The server has this now. */
    fun learn(k: Known) {
        known[k.id] = k
    }

    /** The server does not have it (any more): it is sent again when there is something to send. */
    fun unlearn(id: String) {
        known.remove(id)
    }

    /** Not in a household any more. */
    fun forgetAll() = known.clear()

    /**
     * A TV that was only just set up has one profile that nobody made, with nothing in it. When it joins a household
     * it becomes that household's first profile, instead of a stranger next to it.
     */
    suspend fun becomeFirst(isUntouched: (ProfileEntity) -> Boolean) {
        val first = known.values.mapNotNull { it.item as? ProfileItem }.filter { !it.deleted }.minWithOrNull(inOrder) ?: return
        tables.alone { t ->
            val me = t.profiles.all.singleOrNull() ?: return@alone
            if (t.nothing && isUntouched(me)) t.profiles.put(first.asRow(me.id))
        }
    }

    private val people get() = known.values.mapNotNull { it.item as? ProfileItem }.filter { !it.deleted }.sortedWith(inOrder)

    /**
     * The next person of this TV who may be somebody the household has already; null: that is clear for everybody.
     * [answers]: what was said before, by profile id: who of the household it is, or null for somebody else.
     */
    suspend fun unsure(answers: Map<Long, String?>): Someone? {
        val people = people
        val said = answers.filterValues { who -> who == null || people.any { it.profile == who } }
        return tables.alone { t ->
            val here = t.profiles.all
            val others = people.filter { p -> here.none { it.syncId == p.profile } && p.profile !in said.values }
            here.firstOrNull { p -> p.id !in said && people.none { it.profile == p.syncId } }?.takeIf { others.isNotEmpty() }?.let { me ->
                // Most likely the one with the same name.
                Someone(me.id, me.name, others.sortedBy { !it.name.trim().equals(me.name.trim(), ignoreCase = true) }.map { Other(it.profile, it.name) })
            }
        }
    }

    /**
     * Does what was answered to [unsure]. Somebody of the household gets its name and settings here as well; the rows
     * of both come together in [run].
     */
    suspend fun unite(answers: Map<Long, String?>) = tables.alone { t ->
        // Deleted here while it was not in the household: no reason to delete it there.
        t.removed.removeIf { it.kind == RemovedEntity.PROFILE }
        for ((id, who) in answers) {
            val me = t.profiles[id] ?: continue
            if (who == null) {
                // Deleted on the other devices, but wanted here.
                if (known.values.any { (it.item as? ProfileItem)?.profile == me.syncId }) t.profiles.put(me.copy(syncId = ProfileEntity.newSyncId()))
                continue
            }
            val same = people.firstOrNull { it.profile == who } ?: continue
            // What was taken away or erased here was about this TV's own copy, not about what the others have.
            t.removed.removeIf { it.profileId == id }
            joined += id
            t.profiles.put(same.asRow(id))
        }
    }

    /**
     * Times from before this TV knew what time it is. Everything moves along when its clock turns out wrong
     * ([offset]), unless that would put something in the future: then the clock was right when it was made.
     */
    suspend fun correctTimes(offset: Long, now: Long) = tables.alone { t ->
        val latest = maxOf(
            maxOf(t.progress.all.maxOfOrNull { it.updatedAt } ?: 0, t.list.all.maxOfOrNull { it.addedAt } ?: 0, t.ratings.all.maxOfOrNull { it.at } ?: 0),
            maxOf(t.favorites.all.maxOfOrNull { it.addedAt } ?: 0, t.hidden.all.maxOfOrNull { it.at } ?: 0),
            maxOf(t.removed.all.maxOfOrNull { it.at } ?: 0, t.profiles.all.maxOfOrNull { maxOf(it.changedAt, it.placedAt) } ?: 0),
        ).coerceAtLeast((t.watched.all.maxOfOrNull { it.start } ?: 0) * MINUTE)
        val by = if (latest + offset <= now) offset else 0
        if (by == 0L && latest <= now) return@alone
        fun fix(n: Long) = minOf(n + by, now)
        for (p in t.progress.all) t.progress.put(
            p.copy(
                updatedAt = fix(p.updatedAt), changedAt = if (p.changedAt == SUGGESTED) SUGGESTED else fix(p.changedAt),
                markedAt = if (p.markedAt == 0L) 0 else fix(p.markedAt),
            ),
        )
        for (p in t.list.all) t.list.put(p.copy(addedAt = fix(p.addedAt)))
        for (p in t.ratings.all) t.ratings.put(p.copy(at = fix(p.at)))
        for (p in t.favorites.all) t.favorites.put(p.copy(addedAt = fix(p.addedAt)))
        for (p in t.hidden.all) t.hidden.put(p.copy(at = fix(p.at)))
        for (p in t.removed.all) t.removed.put(p.copy(at = fix(p.at)))
        for (p in t.watched.all) {
            t.watched.remove(t.watched.keyOf(p))
            t.watched.put(p.copy(start = fix(p.start * MINUTE) / MINUTE))
        }
        for (p in t.profiles.all) t.profiles.put(p.copy(createdAt = fix(p.createdAt), changedAt = fix(p.changedAt), placedAt = if (p.placedAt == 0L) 0 else fix(p.placedAt)))
    }

    suspend fun run(): Outcome {
        while (true) {
            // Titles are looked up in another database, so not while everybody waits for the tables.
            val unknown = ArrayList<Named>()
            val out = tables.alone { t ->
                named(t).filterTo(unknown) { !homes.knows(it) }
                if (unknown.isEmpty()) Pass(t).run() else null
            }
            if (out != null) {
                joined.clear()
                return out
            }
            homes.look(unknown)
        }
    }

    private fun titleItems() = known.values.mapNotNull { k -> (k.item as? TitleItem)?.let { k.id to it } }

    /** Every title there is something about, here or in the household. */
    private fun named(t: Tables): Set<Named> {
        val all = LinkedHashSet<Named>()
        for ((_, i) in titleItems()) all += i.named()
        for (key in keysOf(t).mapTo(LinkedHashSet()) { it.key }) all += namedByKey(key)
        return all
    }

    private fun keysOf(t: Tables): Set<TitleAt> {
        val all = LinkedHashSet<TitleAt>()
        t.progress.all.mapTo(all) { TitleAt(it.profileId, it.titleKey) }
        t.list.all.mapTo(all, t.list::keyOf)
        t.ratings.all.mapTo(all, t.ratings::keyOf)
        t.hidden.all.mapTo(all, t.hidden::keyOf)
        for (r in t.removed.all) if (r.kind == RemovedEntity.LIST || r.kind == RemovedEntity.RATING) all += TitleAt(r.profileId, r.what)
        return all
    }

    /** One title of one profile: [home] is its key here, [keys] are all it is known by, [ids] its items. */
    private class Group(val profile: String, val pid: Long, val home: String) {
        val keys = linkedSetOf(home)
        val ids = ArrayList<String>()
    }

    /** The rows of one title of one profile under one key. */
    private class Rows(val key: String, t: Tables, pid: Long) {
        private val at = TitleAt(pid, key)
        val progress = t.progress.of(at)
        val list = t.list[at]
        val rating = t.ratings[at]
        val hidden = t.hidden[at]
        val noList = t.removed[NotedAt(pid, RemovedEntity.LIST, key)]
        val noRating = t.removed[NotedAt(pid, RemovedEntity.RATING, key)]
        val nothing get() = progress.isEmpty() && list == null && rating == null && hidden == null && noList == null && noRating == null
    }

    /** One time through everything. */
    private inner class Pass(private val t: Tables) {
        private val out = Outcome()

        fun run(): Outcome {
            profiles()
            val people = t.profiles.all.associate { it.syncId to it.id }
            groups(people).forEach(::title)
            for ((profile, pid) in people) {
                channels(profile, pid)
                watched(profile, pid)
            }
            return out
        }

        private fun clearedAt(pid: Long): Long = t.removed[NotedAt(pid, RemovedEntity.HISTORY, "")]?.at ?: 0

        // ---- Profiles

        private fun profiles() {
            val everyone = LinkedHashMap<String, ProfileItem?>()
            for (p in t.profiles.all) everyone[p.syncId] = null
            for (k in known.values) (k.item as? ProfileItem)?.let { everyone[it.profile] = it }
            val gone = ArrayList<ProfileEntity>()
            for ((profile, server) in everyone) {
                val here = t.profiles.all.firstOrNull { it.syncId == profile }
                var now = server
                if (here != null) {
                    val mine = ProfileItem(
                        profile, here.name, here.avatar, here.color, here.kids, here.createdAt, here.changedAt, deleted = false, cleared = clearedAt(here.id),
                        place = here.place, placed = here.placedAt,
                    )
                    now = merge(now ?: mine, mine)
                }
                if (server != null && t.removed[NotedAt(0, RemovedEntity.PROFILE, profile)] != null) now = merge(now ?: server, server.copy(deleted = true))
                if (now == null) continue
                if (now.deleted) {
                    if (here != null) gone += here
                } else {
                    val row = now.asRow(here?.id ?: t.nextProfileId())
                    if (row != here) {
                        t.profiles.put(row)
                        out.changed = true
                    }
                    if (now.cleared > clearedAt(row.id)) t.removed.put(RemovedEntity(row.id, RemovedEntity.HISTORY, "", now.cleared))
                }
                offer(now, server)
            }
            // After the new ones are in. The last one never goes: when all were deleted, on different devices, it goes
            // on as somebody new.
            for (p in gone) {
                out.changed = true
                if (t.profiles.size > 1) forgetPerson(p.id) else t.profiles.put(p.copy(syncId = ProfileEntity.newSyncId()))
            }
            // That somebody new is to be sent too. From the start: an item may be sent only once at a time.
            if (t.profiles.all.any { it.syncId !in everyone }) {
                out.send.clear()
                profiles()
            }
        }

        /** A profile and everything of it, without telling the household (which knows). */
        private fun forgetPerson(pid: Long) {
            t.progress.removeIf { it.profileId == pid }
            t.list.removeIf { it.profileId == pid }
            t.ratings.removeIf { it.profileId == pid }
            t.favorites.removeIf { it.profileId == pid }
            t.hidden.removeIf { it.profileId == pid }
            t.removed.removeIf { it.profileId == pid }
            t.watched.removeIf { it.profileId == pid }
            t.profiles.remove(pid)
        }

        // ---- Titles

        private fun groups(people: Map<String, Long>): Collection<Group> {
            val groups = LinkedHashMap<TitleAt, Group>()
            fun group(profile: String, pid: Long, home: String) = groups.getOrPut(TitleAt(pid, home)) { Group(profile, pid, home) }
            for ((id, item) in titleItems()) {
                val g = group(item.profile, people[item.profile] ?: continue, homes.of(item.named()))
                g.ids += id
                g.keys += item.key
            }
            val profileOf = people.entries.associate { (profile, pid) -> pid to profile }
            for ((pid, key) in keysOf(t)) group(profileOf[pid] ?: continue, pid, homes.of(namedByKey(key))).keys += key
            return groups.values
        }

        private fun title(g: Group) {
            val mine = g.keys.map { Rows(it, t, g.pid) }.filter { !it.nothing }
            var server: TitleItem? = null
            for (id in g.ids) {
                val item = (known.getValue(id).item as TitleItem).copy(key = g.home)
                server = merge(server ?: item, item)
            }
            val named = server?.named() ?: homes.title(g.home)?.let { Named(g.home, it.name, it.year, tmdbOf(g.home)) } ?: namedByKey(g.home)
            val cleared = clearedAt(g.pid)
            // Two histories of one person become one.
            val theirs = server?.takeIf { g.pid in joined }
            fun joining(s: Seen): Seen {
                val other = theirs?.seen?.firstOrNull { it.season == s.season && it.number == s.number } ?: return s
                return if (minOf(s.changed, other.changed) > maxOf(theirs.cleared, cleared)) further(s, other) else s
            }
            var merged = server
            for (r in mine) {
                val item = TitleItem(
                    g.profile, g.home, named.name, named.year, named.tmdb,
                    seen = r.progress.filter { it.changedAt != SUGGESTED }.map { joining(seenOf(it)) },
                    list = mark(r.list?.let { Mark(1, it.addedAt) }, r.noList),
                    thumb = mark(r.rating?.let { Mark(if (it.liked) 1 else -1, it.at) }, r.noRating),
                    hidden = r.hidden?.at ?: 0, cleared = 0,
                )
                merged = merge(merged ?: item, item)
            }
            if (merged == null) return
            if (merged.seen.any { it.changed <= cleared }) {
                merged = merged.copy(cleared = maxOf(merged.cleared, cleared))
                merged = merge(merged, merged)
            }
            apply(g, merged, maxOf(merged.cleared, cleared), mine)

            if (server == null && merged.seen.isEmpty() && merged.list == null && merged.thumb == null && merged.hidden == 0L) return
            if (merged == server) return
            // Into the item of this TV's own key, or the one there is.
            val items = g.ids.sorted().map { known.getValue(it).item as TitleItem }
            val own = items.firstOrNull { it.key == g.home } ?: items.firstOrNull()
            offer(merged.copy(key = own?.key ?: g.home), null)
        }

        private fun apply(g: Group, merged: TitleItem, cleared: Long, mine: List<Rows>) {
            val pid = g.pid
            val at = TitleAt(pid, g.home)
            val had = HashMap<Pair<Int, Int>, ProgressEntity>()
            for (r in mine) {
                for (p in r.progress) {
                    val place = (p.season ?: -1) to (p.number ?: -1)
                    if (r.key == g.home || place !in had) had[place] = p
                    val erased = (if (p.changedAt == SUGGESTED) p.updatedAt else p.changedAt) <= cleared
                    if (r.key != g.home || erased) {
                        t.progress.remove(TitleAt(pid, p.contentId))
                        out.changed = true
                    }
                }
                if (r.key == g.home) continue
                // The same title under another key, from before this catalog had it.
                out.changed = true
                val old = TitleAt(pid, r.key)
                t.list.remove(old)
                t.ratings.remove(old)
                t.hidden.remove(old)
                t.removed.remove(NotedAt(pid, RemovedEntity.LIST, r.key))
                t.removed.remove(NotedAt(pid, RemovedEntity.RATING, r.key))
            }
            for (s in merged.seen) {
                val film = s.season < 0
                val contentId = if (film) ContentIds.movie(g.home) else ContentIds.episode(g.home, s.season, s.number)
                val here = t.progress[TitleAt(pid, contentId)]
                if (here != null && here.changedAt != SUGGESTED && seenOf(here) == s) continue
                val old = here ?: had[s.season to s.number]
                t.progress.put(
                    ProgressEntity(
                        profileId = pid, contentId = contentId, titleKey = g.home, season = s.season.takeIf { !film }, number = s.number.takeIf { !film },
                        // "New episode" is no longer what it is; an episode without a name gets one from the library.
                        label = old?.takeIf { it.changedAt != SUGGESTED }?.label,
                        image = old?.image, streamId = old?.streamId, container = old?.container,
                        positionMs = s.positionMs, durationMs = s.durationMs, finished = s.finished, updatedAt = s.at, changedAt = s.changed, markedAt = s.marked,
                    ),
                )
                out.changed = true
                if (g.home[0] == 's') out.series += at
            }

            merged.list?.let { m ->
                if (m.value == 0) out.changed = t.list.remove(at) || out.changed
                else if (t.list[at]?.addedAt != m.changed) {
                    t.list.put(MyListEntity(pid, g.home, m.changed))
                    out.changed = true
                }
                note(pid, RemovedEntity.LIST, g.home, m)
            }
            merged.thumb?.let { m ->
                val row = RatingEntity(pid, g.home, m.value > 0, m.changed)
                if (m.value == 0) out.changed = t.ratings.remove(at) || out.changed
                else if (t.ratings[at] != row) {
                    t.ratings.put(row)
                    out.changed = true
                }
                note(pid, RemovedEntity.RATING, g.home, m)
            }
            val hidden = if (merged.hidden > cleared) merged.hidden else 0
            if ((t.hidden[at]?.at ?: 0) != hidden) {
                if (hidden == 0L) t.hidden.remove(at) else t.hidden.put(HiddenEntity(pid, g.home, hidden))
                out.changed = true
            }
        }

        private fun note(pid: Long, kind: String, what: String, m: Mark) {
            if (m.value == 0) t.removed.put(RemovedEntity(pid, kind, what, m.changed)) else t.removed.remove(NotedAt(pid, kind, what))
        }

        // ---- Favourite channels

        private fun channels(profile: String, pid: Long) {
            val had = known[idOf(ids, ChannelsItem(profile, emptyList()))]?.item as? ChannelsItem
            val on = t.favorites.of(pid).map { Channel(it.channel, it.epgId, true, it.addedAt, it.addedAt) }
            val off = t.removed.of(pid to RemovedEntity.FAVORITE).map { r ->
                Channel(r.what, had?.channels?.firstOrNull { it.channel == r.what }?.epgId, false, r.at, r.at)
            }
            val mine = ChannelsItem(profile, on + off)
            val server = had?.let { merge(it, it) }
            val merged = merge(server ?: mine, mine)
            for (c in merged.channels) {
                if (c.on) {
                    val row = FavoriteEntity(pid, c.channel, c.epgId, c.at)
                    if (t.favorites[TitleAt(pid, c.channel)] != row) {
                        t.favorites.put(row)
                        out.changed = true
                    }
                } else if (t.favorites.remove(TitleAt(pid, c.channel))) out.changed = true
                note(pid, RemovedEntity.FAVORITE, c.channel, Mark(if (c.on) 1 else 0, c.changed))
            }
            if (merged.channels.isNotEmpty()) offer(merged, server)
        }

        // ---- What was watched, a month at a time

        private fun watched(profile: String, pid: Long) {
            val cleared = clearedAt(pid)
            val had = known.values.mapNotNull { it.item as? WatchedItem }.filter { it.profile == profile }.associateBy { it.month }
            t.watched.removeIf { it.profileId == pid && it.start * MINUTE <= cleared }
            // Less than a minute is no watching; it may still grow.
            val here = t.watched.of(pid).filter { it.minutes > 0 || it.done > 0 }.groupBy { monthOf(it.start) }
            for (month in had.keys + here.keys) {
                val mine = WatchedItem(profile, month, here[month].orEmpty().map { Sitting(it.titleKey, it.start, it.minutes, it.done) })
                val server = had[month]
                val merged = merge(server ?: mine, mine).let { m -> m.copy(sittings = m.sittings.filter { it.start * MINUTE > cleared }) }
                for (s in merged.sittings) {
                    val row = t.watched[SatAt(pid, s.key, s.start)]
                    if (row != null && row.minutes >= s.minutes && row.done >= s.done) continue
                    t.watched.put(WatchedEntity(pid, s.key, s.start, maxOf(s.minutes * MINUTE, row?.ms ?: 0), s.done, row?.here == true))
                    out.changed = true
                }
                if (server != null || merged.sittings.isNotEmpty()) offer(merged, server)
            }
        }

        /** To be sent, unless it is what the server has, or something only a newer app can read. */
        private fun offer(item: Item, server: Item?) {
            if (item == server) return
            val id = idOf(ids, item)
            val had = known[id]
            if (had?.newer == true) return
            out.send += ToSend(id, had?.rev ?: 0, item)
        }
    }
}

private const val MINUTE = 60_000L

private fun TitleItem.named() = Named(key, name, year, tmdb)

private fun ProfileItem.asRow(id: Long) = ProfileEntity(id, name, avatar, color, createdAt, kids, syncId = profile, changedAt = changed, place = place, placedAt = placed)

private fun seenOf(p: ProgressEntity) = Seen(p.season ?: -1, p.number ?: -1, p.positionMs, p.durationMs, p.finished, p.updatedAt, p.changedAt, p.markedAt)

/**
 * [mine] as it goes into the household when somebody's history here is joined with the one there: of what both have,
 * the one that is finished counts, or else the furthest place. Only then: after this the newest counts, or nobody
 * could ever go back in a film.
 */
private fun further(mine: Seen, theirs: Seen): Seen {
    if (mine.finished == theirs.finished && (mine.finished || mine.positionMs == theirs.positionMs)) return mine
    val ahead = if (mine.finished != theirs.finished) mine.finished else mine.positionMs > theirs.positionMs
    val (first, other) = if (ahead) mine to theirs else theirs to mine
    if (first.changed > other.changed && first.marked >= other.marked) return mine
    val changed = maxOf(mine.changed, theirs.changed) + 1
    return first.copy(at = maxOf(mine.at, theirs.at), changed = changed, marked = if (first.finished) changed else maxOf(mine.marked, theirs.marked))
}

/** On, or taken away: whichever was last. */
private fun mark(on: Mark?, removed: RemovedEntity?): Mark? = if (removed == null || (on != null && on.changed >= removed.at)) on else Mark(0, removed.at)
