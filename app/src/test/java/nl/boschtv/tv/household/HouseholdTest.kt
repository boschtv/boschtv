package nl.boschtv.tv.household

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import nl.boschtv.tv.data.Clock
import nl.boschtv.tv.data.Profiles
import nl.boschtv.tv.data.db.ContentIds
import nl.boschtv.tv.data.db.FavoriteEntity
import nl.boschtv.tv.data.db.MyListEntity
import nl.boschtv.tv.data.db.ProfileEntity
import nl.boschtv.tv.data.db.ProgressEntity
import nl.boschtv.tv.data.db.RatingEntity
import nl.boschtv.tv.data.db.RemovedEntity
import nl.boschtv.tv.data.db.WatchedEntity
import nl.boschtv.tv.data.household.Created
import nl.boschtv.tv.data.household.Did
import nl.boschtv.tv.data.household.Given
import nl.boschtv.tv.data.household.Household
import nl.boschtv.tv.data.household.HouseholdApi
import nl.boschtv.tv.data.household.HouseholdOptions
import nl.boschtv.tv.data.household.HouseholdRoom
import nl.boschtv.tv.data.household.HouseholdSetup
import nl.boschtv.tv.data.household.HouseholdState
import nl.boschtv.tv.data.household.HouseholdStore
import nl.boschtv.tv.data.household.Joined
import nl.boschtv.tv.data.household.KnownTitle
import nl.boschtv.tv.data.household.Line
import nl.boschtv.tv.data.household.LoginKeys
import nl.boschtv.tv.data.household.Me
import nl.boschtv.tv.data.household.NotedAt
import nl.boschtv.tv.data.household.Other
import nl.boschtv.tv.data.household.Problem
import nl.boschtv.tv.data.household.Reconciler
import nl.boschtv.tv.data.household.Recovering
import nl.boschtv.tv.data.household.Refused
import nl.boschtv.tv.data.household.RoomOptions
import nl.boschtv.tv.data.household.Seat
import nl.boschtv.tv.data.household.SetupView
import nl.boschtv.tv.data.household.Tables
import nl.boschtv.tv.data.household.TablesStore
import nl.boschtv.tv.data.household.TitleAt
import nl.boschtv.tv.data.household.TitleLook
import nl.boschtv.tv.data.household.Using
import nl.boschtv.tv.data.household.Watcher
import nl.boschtv.tv.data.household.lineOver
import nl.boschtv.tv.data.household.random
import nl.boschtv.tv.data.household.socketsOver
import nl.boschtv.tv.data.household.toBase64
import nl.boschtv.tv.data.xtream.Source
import okhttp3.OkHttpClient
import okhttp3.WebSocket
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.io.IOException
import java.util.Collections

/**
 * Several made-up TVs and a server, as in the smart TV app's Household.test.ts. The server is an imitation; with
 * SYNC_TEST_URL set (sync/test/serve.test.ts) the same tests use the real one.
 */
class HouseholdTest {
    private val real = System.getenv("SYNC_TEST_URL")?.takeIf { it.isNotEmpty() }?.let { it to lineOver(OkHttpClient()) }
    private val server = FakeServer(APP)
    private val calls: MutableList<String> = Collections.synchronizedList(ArrayList())
    @Volatile private var down = false
    private val scopes = ArrayList<CoroutineScope>()
    private val reported: MutableList<Throwable> = Collections.synchronizedList(ArrayList())

    private val line = Line { url, body ->
        val name = url.substringAfterLast('/')
        calls += name
        if (down) throw IOException("no connection")
        real?.second?.post(url, body) ?: server.answer(name, body)
    }

    @After fun clean() {
        scopes.forEach { it.cancel() }
        Clock.reset()
        assertEquals(emptyList<Throwable>(), reported)
    }

    /** What stays when the TV is turned off. */
    private class Disk : TablesStore, HouseholdStore {
        private val mutex = Mutex()
        var rows = Tables(listOf(ProfileEntity(id = 1, name = "Me", avatar = "x", color = 0)), emptyList(), emptyList(), emptyList(), emptyList(), emptyList(), emptyList(), emptyList(), 1)
        private var me: Me? = null
        private val items = LinkedHashMap<String, Reconciler.Known>()
        private val logins = HashMap<String, LoginKeys>()

        override suspend fun <T> alone(block: (Tables) -> T): T = mutex.withLock {
            val t = with(rows) { Tables(profiles.all, progress.all, list.all, ratings.all, favorites.all, hidden.all, removed.all, watched.all, 50) }
            block(t).also { rows = t }
        }

        override suspend fun me() = me
        override suspend fun items() = items.values.toList()
        override suspend fun logins() = logins.toMap()
        override suspend fun saveLogin(name: String, keys: LoginKeys) { logins[name] = keys }

        /** As an app of before 2.44 kept it: nothing about the key others come in with. */
        fun older() { me = me?.let { m -> m.copy(linked = m.linked.map { it.copy(open = false) }) } }
        override suspend fun begin(me: Me) { items.clear(); this.me = me }
        override suspend fun end() { items.clear(); me = null }
        override suspend fun save(me: Me?, items: List<Reconciler.Known>, gone: List<String>) {
            items.forEach { this.items[it.id] = it }
            gone.forEach(this.items::remove)
            me?.let { this.me = it }
        }
    }

    private inner class Tv(val name: String, val catalog: MutableMap<String, KnownTitle>, var logins: List<Source>, val disk: Disk = Disk()) {
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default).also { scopes += it }
        val series: MutableList<TitleAt> = Collections.synchronizedList(ArrayList())
        val h = Household(
            HouseholdApi(line, real?.first ?: "https://sync.test/", APP), disk, scope,
            HouseholdOptions(
                tables = disk,
                titles = object : TitleLook {
                    override suspend fun byKeys(keys: Collection<String>) = keys.mapNotNull(catalog::get)
                    override suspend fun byNames(names: Collection<String>) = catalog.values.filter { it.search in names }
                },
                deviceName = { name }, logins = { logins }, isUntouched = { it.name == "Me" }, onChanged = {}, onSeries = { series += it }, report = { reported += it },
            ),
        )

        val names get() = disk.rows.profiles.all.map { it.name }.sorted()
        fun first() = disk.rows.profiles.all.minOf { it.id }

        /** A new one is made after the others, as people do: which one is the first must not be a toss-up. */
        suspend fun profile(p: ProfileEntity) = disk.alone { t ->
            t.profiles.put(if (p.id == 0L) p.copy(id = t.nextProfileId(), createdAt = maxOf(p.createdAt, t.profiles.all.maxOf { it.createdAt } + 1)) else p)
        }
        suspend fun rename(to: String) = profile(disk.rows.profiles.all.first().let { it.copy(name = to, changedAt = Clock.after(it.changedAt)) })

        suspend fun watch(key: String, minutes: Int) = disk.alone { t ->
            val at = Clock.after(t.progress[TitleAt(first(), ContentIds.movie(key))]?.changedAt)
            t.progress.put(ProgressEntity(first(), ContentIds.movie(key), key, null, null, null, null, 1, "mkv", minutes * 60_000L, 6_000_000, false, at))
        }

        fun minutes(key: String) = (disk.rows.progress[TitleAt(first(), ContentIds.movie(key))]?.positionMs ?: 0) / 60_000

        suspend fun list(key: String, on: Boolean) = disk.alone { t ->
            val at = TitleAt(first(), key)
            val note = NotedAt(first(), RemovedEntity.LIST, key)
            if (on) t.list.put(MyListEntity(first(), key, Clock.after(t.removed[note]?.at)))
            else { t.removed.put(RemovedEntity(first(), RemovedEntity.LIST, key, Clock.after(t.list[at]?.addedAt))); t.list.remove(at) }
        }

        suspend fun rate(key: String, liked: Boolean?) = disk.alone { t ->
            val at = TitleAt(first(), key)
            if (liked != null) t.ratings.put(RatingEntity(first(), key, liked, Clock.after(t.ratings[at]?.at)))
            else { t.removed.put(RemovedEntity(first(), RemovedEntity.RATING, key, Clock.after(t.ratings[at]?.at))); t.ratings.remove(at) }
        }

        fun listed(key: String) = disk.rows.list[TitleAt(first(), key)] != null
        fun liked(key: String) = disk.rows.ratings[TitleAt(first(), key)]?.liked

        fun restart(): Tv { scope.cancel(); return Tv(name, catalog, logins, disk) }
    }

    private fun tv(name: String, vararg catalog: KnownTitle, logins: List<Source> = listOf(PROVIDER)) = Tv(name, catalog.associateByTo(HashMap()) { it.key }, logins)

    private suspend fun <T : Any> until(what: String = "it", get: suspend () -> T?): T {
        repeat(400) {
            get()?.let { return it }
            delay(25)
        }
        throw AssertionError("$what did not happen")
    }

    private suspend fun untilTrue(what: String = "it", get: suspend () -> Boolean) { until(what) { true.takeIf { get() } } }

    private suspend fun letIn(fresh: Tv, login: Source) { assertEquals(Joined.DONE, fresh.h.join(login)) }

    /** Two TVs of one household. */
    private suspend fun pair(catalogA: List<KnownTitle> = emptyList(), catalogB: List<KnownTitle> = catalogA): Triple<Tv, Tv, Source> {
        val login = provider()
        val a = tv("Living room", *catalogA.toTypedArray(), logins = listOf(login))
        a.rename("Floris")
        assertEquals(Created.DONE, a.h.create(login))
        val b = tv("Bedroom", *catalogB.toTypedArray(), logins = listOf(login))
        letIn(b, login)
        return Triple(a, b, login)
    }

    private fun test(block: suspend CoroutineScope.() -> Unit) = runBlocking { try { block() } finally { scopes.forEach { it.cancel() } } }

    @Test fun `a second TV takes over the profiles instead of adding its own empty one`() = test {
        val login = provider()
        val a = tv("Living room", logins = listOf(login))
        a.rename("Floris")
        a.profile(ProfileEntity(name = "Kid", avatar = "x", color = 2, kids = true))
        a.watch("m:t1", 20)
        assertEquals(false, a.h.isUsed(login))
        assertEquals(Created.DONE, a.h.create(login))
        assertEquals(true, a.h.isUsed(login))
        val b = tv("Bedroom", logins = listOf(login))
        assertEquals(Created.USED, b.h.create(login))
        letIn(b, login)
        assertEquals(listOf("Floris", "Kid"), b.names)
        assertTrue(b.disk.rows.profiles.all.first { it.name == "Kid" }.kids)
        assertEquals(20, b.minutes("m:t1"))
        a.h.sync()
        assertEquals(listOf("Floris", "Kid"), a.names)
        val d = a.h.details()
        assertEquals(listOf("Living room" to true, "Bedroom" to false), d.devices.map { it.name to it.me })
        assertEquals(listOf("tv.example:8080"), d.logins.map { it.label })
    }

    @Test fun `the profiles are in the same order everywhere`() = test {
        val login = provider()
        val a = tv("Living room", logins = listOf(login))
        a.rename("Floris")
        a.profile(ProfileEntity(name = "Kid", avatar = "x", color = 2))
        a.h.create(login)
        val b = tv("Bedroom", logins = listOf(login))
        letIn(b, login)
        b.disk.alone { t ->
            val list = t.profiles.all
            Profiles.moved(list, list.first { it.name == "Kid" }.id, 1).forEachIndexed { i, p -> t.profiles.put(p.copy(place = i + 1, placedAt = Clock.now())) }
        }
        // A new name there has nothing to do with the order.
        a.rename("Floor")
        for (x in listOf(b, a, b)) x.h.sync()
        for (x in listOf(a, b)) assertEquals(mapOf("Kid" to 1, "Floor" to 2), x.disk.rows.profiles.all.associate { it.name to it.place })
    }

    /** A TV somebody used already, let into the household of Floris and Kid: it has to ask who that was. */
    private suspend fun met(): Pair<Tv, Tv> {
        val login = provider()
        val a = tv("A", logins = listOf(login))
        a.rename("Floris")
        a.profile(ProfileEntity(name = "Kid", avatar = "x", color = 2, kids = true))
        a.watch("m:t1", 20); a.watch("m:t2", 50); a.list("m:t7", true)
        a.h.create(login)
        val b = tv("B", logins = listOf(login))
        b.rename("floris ")
        b.watch("m:t5", 30); b.list("m:t6", true)
        b.watch("m:t2", 5)
        // Taken away here, but not on the other TV.
        b.list("m:t7", true); b.list("m:t7", false)
        b.disk.alone { t -> t.removed.put(RemovedEntity(b.first(), RemovedEntity.HISTORY, "", 1)) }
        letIn(b, login)
        return a to b
    }

    @Test fun `the same person on both TVs becomes one, called what the household calls them`() = test {
        val (a, b) = met()
        val who = b.h.unsure.value!!
        assertEquals("floris ", who.name)
        assertEquals(listOf("Floris", "Kid"), who.others.map { it.name })
        // Nothing is shared or changed before the answer.
        b.h.sync(); a.h.sync()
        assertEquals(listOf("Floris", "Kid"), a.names)
        assertEquals(listOf("floris "), b.names)
        assertEquals(0, a.minutes("m:t5"))

        b.h.answer(who, who.others.first().profile)
        assertEquals(null, b.h.unsure.value)
        a.h.sync()
        for (tv in listOf(a, b)) {
            assertEquals(listOf("Floris", "Kid"), tv.names)
            assertEquals(listOf(20L, 50L, 30L), listOf("m:t1", "m:t2", "m:t5").map(tv::minutes))
            assertTrue(tv.listed("m:t6"))
            assertTrue(tv.listed("m:t7"))
        }
    }

    @Test fun `somebody else keeps their own profile`() = test {
        val (a, b) = met()
        b.h.answer(b.h.unsure.value!!, null)
        assertEquals(null, b.h.unsure.value)
        a.h.sync()
        assertEquals(listOf("Floris", "Kid", "floris "), a.names)
        assertEquals(a.names, b.names)
        assertEquals(0, a.minutes("m:t5"))
        assertEquals(30, b.minutes("m:t5"))
    }

    @Test fun `who is who is asked for everybody, and again after a restart`() = test {
        val login = provider()
        val a = tv("A", logins = listOf(login))
        a.rename("Floris")
        a.profile(ProfileEntity(name = "Kid", avatar = "x", color = 2))
        a.h.create(login)
        val old = tv("B", logins = listOf(login))
        old.rename("Kid")
        old.profile(ProfileEntity(name = "Guest", avatar = "x", color = 3))
        letIn(old, login)
        // The same name is the first answer.
        assertEquals(listOf("Kid", "Floris"), old.h.unsure.value!!.others.map { it.name })
        old.h.answer(old.h.unsure.value!!, old.h.unsure.value!!.others.first().profile)
        assertEquals("Guest" to listOf("Floris"), old.h.unsure.value!!.let { it.name to it.others.map(Other::name) })
        val b = old.restart()
        b.h.sync()
        val setup = HouseholdSetup(b.h, login, this, true)
        setup.begin()
        val first = until("the first question") { setup.view.value as? SetupView.Who }
        assertEquals("Kid", first.who.name)
        setup.answer(first.who.others.first().profile)
        val second = until("the second question") { (setup.view.value as? SetupView.Who)?.takeIf { it != first } }
        assertEquals("Guest", second.who.name)
        // Answered without internet: passed on later.
        down = true
        setup.answer(null)
        untilTrue("done") { setup.view.value == SetupView.Done }
        down = false
        b.h.sync(); a.h.sync()
        assertEquals(null, b.h.unsure.value)
        assertEquals(listOf("Floris", "Guest", "Kid"), a.names)
        assertEquals(a.names, b.names)
        setup.close()
    }

    @Test fun `a TV that comes back is not asked, and what it deleted meanwhile stays on the others`() = test {
        val (a, b, login) = pair()
        a.profile(ProfileEntity(name = "Kid", avatar = "x", color = 2))
        a.h.sync(); b.h.sync()
        b.h.stop()
        b.disk.alone { t ->
            val kid = t.profiles.all.first { it.name == "Kid" }
            t.profiles.remove(kid.id)
            t.removed.put(RemovedEntity(0, RemovedEntity.PROFILE, kid.syncId, Clock.now()))
        }
        letIn(b, login)
        assertEquals(null, b.h.unsure.value)
        a.h.sync()
        assertEquals(listOf("Floris", "Kid"), a.names)
        assertEquals(a.names, b.names)
    }

    @Test fun `it goes on where the other TV was, and the last one to watch wins`() = test {
        val (a, b) = pair()
        a.watch("m:t1", 10)
        a.h.sync(); b.h.sync()
        assertEquals(10, b.minutes("m:t1"))
        b.watch("m:t1", 40)
        b.h.sync(); a.h.sync()
        assertEquals(40, a.minutes("m:t1"))
        // Back to the start on purpose: that is the last thing somebody did.
        a.watch("m:t1", 2)
        a.h.sync(); b.h.sync()
        assertEquals(2, b.minutes("m:t1"))
    }

    @Test fun `an episode stays finished that was only partly watched on the other device`() = test {
        val (a, b) = pair(listOf(title("s:t9", "some series")))
        val id = ContentIds.episode("s:t9", 1, 1)
        suspend fun Tv.save(minutes: Int, finished: Boolean, at: Long, marked: Long) = disk.alone { t ->
            t.progress.put(ProgressEntity(first(), id, "s:t9", 1, 1, "S1 · E1", null, null, null, minutes * 60_000L, 2_400_000, finished, at, at, marked))
        }
        fun Tv.state() = disk.rows.progress[TitleAt(first(), id)]?.let { it.positionMs / 60_000 to it.finished }
        // The phone begins without knowing that the TV has seen it to the end.
        val now = Clock.now()
        a.save(39, true, now - 9_000, now - 9_000)
        b.save(5, false, now - 8_000, 0)
        a.h.sync(); b.h.sync(); a.h.sync()
        for (tv in listOf(a, b)) assertEquals(5L to true, tv.state())
        // Taken off on purpose: everywhere, also while the other one goes on watching.
        a.save(0, false, now - 7_000, now - 7_000)
        b.save(9, true, now - 6_000, now - 9_000)
        b.h.sync(); a.h.sync(); b.h.sync()
        for (tv in listOf(a, b)) assertEquals(9L to false, tv.state())
        calls.clear()
        a.h.sync(); b.h.sync(); a.h.sync()
        assertEquals(0, calls.count { it == "push" })
    }

    @Test fun `what both did while they could not reach each other is merged`() = test {
        val (a, b) = pair()
        down = true
        a.watch("m:t1", 10)
        a.list("m:t2", true)
        a.rate("m:t3", true)
        delay(5)
        b.watch("m:t4", 20)
        b.watch("m:t1", 30)
        a.h.sync(); b.h.sync()
        assertEquals(Problem.OFFLINE, (a.h.state.value as HouseholdState.On).problem)
        down = false
        a.h.sync(); b.h.sync(); a.h.sync()
        for (x in listOf(a, b)) {
            assertEquals(30, x.minutes("m:t1"))
            assertEquals(20, x.minutes("m:t4"))
            assertTrue(x.listed("m:t2"))
            assertEquals(true, x.liked("m:t3"))
            assertNull((x.h.state.value as HouseholdState.On).problem)
        }
    }

    @Test fun `nobody loses their place when the server is gone, also after a restart`() = test {
        val (a, b) = pair()
        a.watch("m:t1", 10)
        a.h.sync()
        down = true
        a.watch("m:t1", 50)
        a.h.sync()
        val again = a.restart()
        again.h.ready()
        assertTrue(again.h.on)
        again.h.sync()
        assertEquals(50, again.minutes("m:t1"))
        down = false
        again.h.sync(); b.h.sync()
        assertEquals(50, b.minutes("m:t1"))
    }

    @Test fun `what was taken away stays away`() = test {
        val (a, b) = pair()
        a.list("m:t1", true)
        a.rate("m:t1", false)
        a.h.sync(); b.h.sync()
        assertTrue(b.listed("m:t1"))
        b.list("m:t1", false)
        b.rate("m:t1", null)
        b.h.sync(); a.h.sync(); b.h.sync()
        for (x in listOf(a, b)) {
            assertFalse(x.listed("m:t1"))
            assertNull(x.liked("m:t1"))
        }
    }

    @Test fun `the history is cleared everywhere, but not what was watched since`() = test {
        val (a, b) = pair()
        a.watch("m:t1", 10); a.watch("m:t2", 10)
        a.h.sync(); b.h.sync()
        b.disk.alone { t ->
            t.progress.all.forEach { t.progress.remove(TitleAt(it.profileId, it.contentId)) }
            t.removed.put(RemovedEntity(b.first(), RemovedEntity.HISTORY, "", Clock.now()))
        }
        delay(5)
        a.watch("m:t2", 25)
        b.h.sync(); a.h.sync(); b.h.sync()
        for (x in listOf(a, b)) {
            assertEquals(0, x.minutes("m:t1"))
            assertEquals(25, x.minutes("m:t2"))
        }
    }

    @Test fun `what was watched on both TVs adds up for the stats, until the history is cleared`() = test {
        val (a, b) = pair()
        val start = Clock.now() / 60_000 - 90
        suspend fun Tv.played(key: String, minutes: Long) = disk.alone { t -> t.watched.put(WatchedEntity(first(), key, start, minutes * 60_000, 0, true)) }
        fun Tv.seen() = disk.rows.watched.all.map { it.titleKey to it.minutes }.sortedBy { it.first }
        a.played("m:t1", 42); a.played("l:NPO 1", 30); a.played("l:Zapped past", 0)
        b.played("s:t2", 12)
        for (x in listOf(a, b, a)) x.h.sync()
        assertEquals(listOf("l:NPO 1" to 30L, "m:t1" to 42L, "s:t2" to 12L), b.seen())
        assertEquals(b.seen(), a.seen().filter { it.second > 0 })
        a.played("m:t1", 47)
        for (x in listOf(a, b)) x.h.sync()
        assertEquals(47L, b.seen().toMap()["m:t1"])
        calls.clear()
        for (x in listOf(a, b)) x.h.sync()
        assertFalse("push" in calls)
        b.disk.alone { t -> t.removed.put(RemovedEntity(b.first(), RemovedEntity.HISTORY, "", Clock.now())) }
        for (x in listOf(b, a, b)) x.h.sync()
        for (x in listOf(a, b)) assertEquals(emptyList<Any>(), x.seen())
    }

    @Test fun `a profile is removed everywhere, and never the last one`() = test {
        val (a, b) = pair()
        a.profile(ProfileEntity(name = "Kid", avatar = "x", color = 2))
        a.h.sync(); b.h.sync()
        assertEquals(listOf("Floris", "Kid"), b.names)
        suspend fun Tv.delete(name: String) = disk.alone { t ->
            val p = t.profiles.all.first { it.name == name }
            t.profiles.remove(p.id)
            t.removed.put(RemovedEntity(0, RemovedEntity.PROFILE, p.syncId, Clock.now()))
        }
        a.delete("Kid")
        b.delete("Floris")
        a.h.sync(); b.h.sync(); a.h.sync(); b.h.sync()
        assertEquals(1, a.names.size)
        assertEquals(a.names, b.names)
    }

    @Test fun `the same film is found at a provider with other numbers`() = test {
        val (a, b) = pair(listOf(title("m:t27205", "inception")), listOf(title("m:n:inception:2010", "inception")))
        a.watch("m:t27205", 45)
        a.h.sync(); b.h.sync()
        assertEquals(45, b.minutes("m:n:inception:2010"))
        assertEquals(0, b.minutes("m:t27205"))
        b.watch("m:n:inception:2010", 60)
        b.h.sync(); a.h.sync()
        assertEquals(60, a.minutes("m:t27205"))
        // And it stays quiet after that.
        calls.clear()
        a.h.sync(); b.h.sync(); a.h.sync()
        assertEquals(0, calls.count { it == "push" })
    }

    @Test fun `an episode finished on the other TV asks for the next one`() = test {
        val (a, b) = pair(listOf(title("s:t9", "some series")))
        val row = ProgressEntity(a.first(), ContentIds.episode("s:t9", 1, 1), "s:t9", 1, 1, "S1 · E1 · Name 1", null, null, null, 2_350_000, 2_400_000, true, Clock.now())
        a.disk.alone { it.progress.put(row) }
        a.h.sync(); b.h.sync()
        untilTrue("the next episode") { TitleAt(b.first(), "s:t9") in b.series }
        assertTrue(b.disk.rows.progress.all.single().finished)
    }

    @Test fun `favourite channels are shared`() = test {
        val (a, b) = pair()
        a.disk.alone { it.favorites.put(FavoriteEntity(a.first(), "npo 1", "npo1.nl", Clock.now())) }
        a.h.sync(); b.h.sync()
        val f = b.disk.rows.favorites.all.single()
        assertEquals("npo 1" to "npo1.nl", f.channel to f.epgId)
        b.disk.alone { t ->
            t.removed.put(RemovedEntity(f.profileId, RemovedEntity.FAVORITE, "npo 1", Clock.after(f.addedAt)))
            t.favorites.remove(t.favorites.keyOf(f))
        }
        b.h.sync(); a.h.sync()
        assertEquals(0, a.disk.rows.favorites.size)
    }

    @Test fun `a history of a thousand films is sent in parts, once`() = test {
        val login = provider()
        val a = tv("A", logins = listOf(login))
        for (i in 0 until 1000) a.watch("m:t$i", 5)
        a.h.create(login)
        assertEquals(11, calls.count { it == "push" })
        val b = tv("B", logins = listOf(login))
        letIn(b, login)
        assertEquals(1000, b.disk.rows.progress.size)
        calls.clear()
        a.watch("m:t3", 9)
        a.h.sync()
        assertEquals(1, calls.count { it == "push" })
    }

    @Test fun `the newest recovery code is a way in`() = test {
        val (a) = pair()
        a.watch("m:t1", 33)
        a.h.sync()
        val old = a.h.newRecoveryCode()
        val code = a.h.newRecoveryCode()
        val c = tv("Kitchen")
        assertEquals(Recovering.UNKNOWN, c.h.recover(old))
        assertEquals(Recovering.DONE, c.h.recover(code.lowercase().replace('-', ' ')))
        assertEquals(33, c.minutes("m:t1"))
        assertTrue("Kitchen" in c.h.details().devices.map { it.name })
    }

    @Test fun `a device with another subscription comes in with the recovery code, and links that`() = test {
        val (a) = pair()
        val other = provider()
        val c = tv("Phone", logins = listOf(other))
        assertEquals(Joined.UNKNOWN, c.h.join(other))
        assertEquals(Recovering.DONE, c.h.recover(a.h.newRecoveryCode()))
        assertTrue(c.h.link(other))
        letIn(tv("Tablet", logins = listOf(other)), other)
        assertEquals(4, a.h.details().devices.size)
    }

    @Test fun `with an older app the login lets others in once that one is updated`() = test {
        // Only the imitation can be made to forget.
        if (real != null) return@test
        val login = provider()
        val old = tv("A", logins = listOf(login))
        old.h.create(login)
        server.forgetKeys()
        old.disk.older()
        val b = tv("B", logins = listOf(login))
        val setup = HouseholdSetup(b.h, login, this, false)
        setup.begin()
        untilTrue("used") { setup.view.value == SetupView.Used }
        setup.yes()
        untilTrue("too old") { setup.view.value == SetupView.Failed(Joined.OLD) }
        assertFalse(b.h.on)
        // Updated: one more call, once.
        calls.clear()
        val a = old.restart()
        a.h.sync()
        a.h.sync()
        assertEquals(1, calls.count { it == "link" })
        setup.again()
        untilTrue("used again") { setup.view.value == SetupView.Used }
        setup.yes()
        untilTrue("in") { setup.view.value == SetupView.Done }
        assertTrue(b.h.on)
        setup.close()
    }

    @Test fun `too many devices is said`() = test {
        val (a, _, login) = pair()
        val code = a.h.details().logins.single().login
        val api = HouseholdApi(line, real?.first ?: "https://sync.test/", APP)
        for (i in 2 until 20) api.enter(code, toBase64(random(32)))
        val c = tv("One too many", logins = listOf(login))
        assertEquals(Joined.MANY, c.h.join(login))
        assertEquals(Recovering.MANY, c.h.recover(a.h.newRecoveryCode()))
        assertFalse(c.h.on)
    }

    @Test fun `a device that was taken out goes on by itself and keeps everything`() = test {
        val (a, b) = pair()
        a.watch("m:t1", 12)
        a.h.sync(); b.h.sync()
        a.h.remove(a.h.details().devices.first { !it.me }.id)
        b.h.sync()
        assertEquals(HouseholdState.Off(true), b.h.state.value)
        assertEquals(12, b.minutes("m:t1"))
        val again = b.restart()
        again.h.ready()
        assertFalse(again.h.on)
    }

    @Test fun `the last one out leaves nothing behind`() = test {
        val (a, b, login) = pair()
        down = true
        try {
            b.h.stop()
            fail("the server was not told")
        } catch (_: IOException) {
        }
        assertTrue(b.h.on)
        down = false
        b.h.stop()
        assertEquals(HouseholdState.Off(false), b.h.state.value)
        assertEquals(true, a.h.isUsed(login))
        a.h.stop()
        assertEquals(false, a.h.isUsed(login))
    }

    @Test fun `the place a film was left at is passed on shortly after it was left`() = test {
        val (a, b) = pair()
        a.watch("m:t1", 10)
        a.h.changed(Did.PROGRESS)
        calls.clear()
        delay(1500)
        assertEquals(emptyList<String>(), calls.toList())
        a.h.rested()
        a.watch("m:t1", 11)
        a.h.changed(Did.PROGRESS)
        untilTrue("saving") { "push" in calls }
        a.h.sync(); b.h.sync()
        assertEquals(11, b.minutes("m:t1"))
    }

    @Test fun `a pause is passed on at once, but pausing again and again only once a minute`() = test {
        val (a, b) = pair()
        calls.clear()
        a.watch("m:t1", 10)
        a.h.changed(Did.PROGRESS)
        a.h.paused()
        untilTrue("saving") { "push" in calls }
        a.h.sync(); b.h.sync()
        assertEquals(10, b.minutes("m:t1"))
        calls.clear()
        for (minute in 11..13) {
            a.watch("m:t1", minute)
            a.h.changed(Did.PROGRESS)
            a.h.paused()
        }
        delay(1500)
        assertEquals(emptyList<String>(), calls.toList())
    }

    @Test fun `films are found when the catalog only comes after the profiles`() = test {
        val (a, _, login) = pair(listOf(title("m:t27205", "inception")))
        a.watch("m:t27205", 45)
        a.h.sync()
        val c = tv("New", logins = listOf(login))
        letIn(c, login)
        c.catalog["m:n:inception:2010"] = title("m:n:inception:2010", "inception")
        c.h.catalogChanged()
        c.h.sync()
        assertEquals(45, c.minutes("m:n:inception:2010"))
    }

    @Test fun `logging in asks the right question`() = test {
        val login = provider()
        val a = tv("A", logins = listOf(login))
        val b = tv("B", logins = listOf(login))
        val first = HouseholdSetup(a.h, login, this, false)
        first.begin()
        untilTrue("first") { first.view.value == SetupView.First }
        first.yes()
        untilTrue("done") { first.view.value == SetupView.Done }
        assertTrue(a.h.on)

        val second = HouseholdSetup(b.h, login, this, false)
        second.begin()
        untilTrue("used") { second.view.value == SetupView.Used }
        second.yes()
        untilTrue("in") { second.view.value == SetupView.Done }
        assertTrue(b.h.on)
        assertEquals(listOf("A", "B"), a.h.details().devices.map { it.name })

        // Another way in.
        val c = tv("C", logins = listOf(login))
        val other = HouseholdSetup(c.h, login, this, false)
        other.useCode()
        other.enter("WRONG")
        untilTrue("wrong") { other.view.value == SetupView.Recovery(Recovering.UNKNOWN) }
        other.enter(a.h.newRecoveryCode())
        untilTrue("in with the code") { other.view.value == SetupView.Done }
        assertTrue(c.h.on)

        // Already in: nothing to ask.
        val third = HouseholdSetup(b.h, login, this, false)
        third.begin()
        assertEquals(SetupView.Done, third.view.value)
        listOf(first, second, other, third).forEach { it.close() }
    }

    @Test fun `logging in never waits for the server`() = test {
        down = true
        val a = tv("A")
        val quiet = HouseholdSetup(a.h, PROVIDER, this, false, 500)
        quiet.begin()
        untilTrue("quiet") { quiet.view.value == SetupView.Done }
        val asked = HouseholdSetup(a.h, PROVIDER, this, true, 500)
        asked.begin()
        untilTrue("asked") { asked.view.value == SetupView.Failed(Joined.OFFLINE) }
        // A server that takes forever.
        val forever = Household(HouseholdApi({ _, _ -> awaitCancellation() }, "https://sync.test", APP), Disk(), a.scope, options(a))
        val screen = CoroutineScope(Dispatchers.Default.limitedParallelism(1)).also { scopes += it }
        val waiting = HouseholdSetup(forever, PROVIDER, screen, false, 50)
        waiting.begin()
        untilTrue("waiting") { waiting.view.value == SetupView.Done }
        assertFalse(a.h.on)
    }

    private fun options(tv: Tv) = HouseholdOptions(
        tv.disk, object : TitleLook {
            override suspend fun byKeys(keys: Collection<String>) = emptyList<KnownTitle>()
            override suspend fun byNames(names: Collection<String>) = emptyList<KnownTitle>()
        }, { tv.name }, { emptyList() }, { true }, {}, {}, { reported += it },
    )

    @Test fun `a new password is followed`() = test {
        val (a, _, login) = pair()
        val new = login.copy(password = "two")
        a.logins = listOf(new)
        a.h.sync()
        assertEquals(true, a.h.isUsed(new))
        assertEquals(false, a.h.isUsed(login))
        letIn(tv("C", logins = listOf(new)), new)
    }

    // ---- One stream (HouseholdRoom)

    /** One device in the room; everything on the thread of the test, as it is the screen's in the app. */
    private inner class Side(scope: CoroutineScope, t: Tv, login: String = "one", streams: Int = 1, pingMs: Long = 45_000) {
        val sockets = ArrayList<WebSocket>()
        private val open = real?.let { socketsOver(OkHttpClient()) } ?: { a, l -> server.connect(a, l) }
        val room = HouseholdRoom(t.h, CoroutineScope(scope.coroutineContext + SupervisorJob()).also { scopes += it }, RoomOptions(
            { login }, { streams }, { a, l -> open(a, l).also(sockets::add) }, waitMs = 3_000, giveMs = 600, againMs = listOf(100), pingMs = pingMs,
        ))

        /** Watches, and gives [place] once. */
        fun watches(place: Given?, how: Using = Using.WATCHING, by: MutableList<String> = ArrayList()) {
            lateinit var seat: Seat
            seat = room.enter { by += it; seat.uses(Using.NOTHING); place }
            seat.uses(how)
        }

        suspend fun hears(): List<Watcher> = until("hearing of the other") { room.inTheWay().takeIf { it.isNotEmpty() } }
    }

    private val place = Given("m:dune", "someone", 1_234_567)

    @Test fun `it says who watches, has it stop, and gives the exact place`() = test {
        val (a, b) = pair()
        val tv = Side(this, a)
        val phone = Side(this, b)
        val by = ArrayList<String>()
        tv.watches(place, by = by)
        val mine = phone.room.enter { null }
        untilTrue("hearing of the TV") { phone.room.others.value.size == 1 }
        val others = phone.room.inTheWay()
        assertEquals(listOf("Living room" to false), others.map { it.name to it.quiet })
        assertTrue(phone.room.taken)
        assertEquals(place, phone.room.take(others))
        assertEquals(listOf("Bedroom"), by)
        assertEquals(emptyList<Watcher>(), phone.room.inTheWay())
        // And back again.
        mine.uses(Using.WATCHING)
        untilTrue("hearing of the phone") { tv.room.others.value.size == 1 }
        assertEquals(listOf("Bedroom"), tv.room.inTheWay().map { it.name })
    }

    @Test fun `another subscription or a stream to spare is not in the way`() = test {
        val (a, b) = pair()
        Side(this, a).watches(place)
        val other = Side(this, b, login = "two")
        other.room.enter { null }
        assertEquals(emptyList<Watcher>(), other.room.inTheWay())
        val spare = Side(this, b, streams = 2)
        spare.room.enter { null }
        assertEquals(emptyList<Watcher>(), spare.room.inTheWay())
    }

    @Test fun `a silent picture is not somebody who watches`() = test {
        val (a, b) = pair()
        Side(this, a).watches(null, Using.QUIETLY)
        val phone = Side(this, b)
        phone.room.enter { null }
        val others = phone.hears()
        assertEquals(listOf(true), others.map { it.quiet })
        assertFalse(phone.room.taken)
        assertNull(phone.room.take(others))
        assertEquals(emptyList<Watcher>(), phone.room.inTheWay())
    }

    @Test fun `it goes on without a device that does not answer`() = test {
        val (a, b) = pair()
        // Never says it stopped, as a TV that was unplugged.
        val tv = Side(this, a)
        val phone = Side(this, b)
        tv.watches(place)
        phone.room.enter { null }
        val others = phone.hears()
        assertNull(phone.room.take(others.map { it.copy(id = it.id.reversed() + "x") }))
        if (real == null) {
            tv.sockets.forEach { (it as FakeServer.Socket).deaf = true }
            assertNull(phone.room.take(others))
            assertEquals(emptyList<Watcher>(), phone.room.inTheWay())
        }
    }

    @Test fun `a broken connection comes back by itself, and without the server nobody is in the way`() = test {
        val (a, b) = pair()
        val tv = Side(this, a)
        tv.watches(place)
        val phone = Side(this, b)
        phone.room.enter { null }
        phone.hears()
        tv.sockets[0].cancel()
        untilTrue("the TV back") { tv.sockets.size == 2 && phone.room.others.value.size == 1 }
        val third = Side(this, b)
        down = true
        third.room.enter { null }
        assertEquals(emptyList<Watcher>(), third.room.inTheWay())
    }

    @Test fun `a connection that went quiet is noticed`() = test {
        if (real != null) return@test
        val (a, b) = pair()
        val side = Side(this, a, pingMs = 60)
        side.room.enter { null }
        Side(this, b).watches(place)
        untilTrue("hearing of the other") { side.room.others.value.size == 1 }
        delay(300)
        assertEquals(1, side.sockets.size)
        (side.sockets[0] as FakeServer.Socket).mute = true
        untilTrue("a new connection") { side.sockets.size == 2 && side.room.others.value.size == 1 }
    }

    @Test fun `without a player there is no connection`() = test {
        val (a, _) = pair()
        val side = Side(this, a)
        side.room.enter { null }.leave()
        delay(200)
        assertEquals(0, side.sockets.size)
    }

    @Test fun `another app is not let in`() = test {
        if (real != null) return@test
        val api = HouseholdApi(line, "https://sync.test", "something else")
        try {
            api.lookup("x")
            fail("it was let in")
        } catch (e: Refused) {
            assertEquals("app_unknown" to 403, e.code to e.status)
        }
    }

    @Test fun `a clock that is far off is corrected by the server's, a little difference is not`() {
        Clock.heard(System.currentTimeMillis() + 5000)
        assertEquals(0, Clock.offset)
        Clock.heard(System.currentTimeMillis() + 86_400_000)
        assertTrue(Clock.offset > 86_300_000)
        assertTrue(Clock.after(Clock.now() + 1000) > Clock.now() + 900)
    }

    private companion object {
        const val APP = "app-key-for-tests"
        val PROVIDER = Source("http://tv.example:8080", "floris", "one")
        val run = System.nanoTime()
        var count = 0
        @Synchronized fun provider() = PROVIDER.copy(username = "u$run-${count++}")
        fun title(key: String, name: String, year: Int? = 2010) = KnownTitle(key, name, name, year)
    }
}
