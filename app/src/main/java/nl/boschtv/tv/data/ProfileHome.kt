package nl.boschtv.tv.data

import nl.boschtv.tv.data.db.ProfileEntity

/** A landing page belongs to the viewer, independently of the selected subscription. */
enum class HomeDestination(val key: String) {
    VOD("vod"), LIVE("live");

    companion object {
        fun from(key: String?): HomeDestination = entries.firstOrNull { it.key == key } ?: VOD
    }
}

/** Only optional catalog tabs can be hidden; both homes and the app controls stay reachable. */
object ProfileHome {
    val optionalTabs = listOf("movies", "series", "genres", "kids", "mylist")
    val menuTabs = listOf("vod", "live") + optionalTabs

    fun hiddenTabs(stored: String): Set<String> = stored.split(',').map(String::trim)
        .filterTo(linkedSetOf()) { it in optionalTabs }

    fun storeHiddenTabs(tabs: Set<String>): String = optionalTabs.filter { it in tabs }.joinToString(",")

    fun withTabVisibility(stored: String, key: String, visible: Boolean): String {
        val hidden = hiddenTabs(stored)
        return storeHiddenTabs(if (visible) hidden - key else hidden + key)
    }

    /** The chosen Home is pinned; the other Home is an ordinary movable menu destination. */
    fun menuOrder(stored: String, home: HomeDestination): List<String> {
        val saved = stored.split(',').map(String::trim).filter { it in menuTabs }
        val other = if (home == HomeDestination.VOD) "live" else "vod"
        return (listOf(home.key) + saved + other + optionalTabs).distinct()
    }

    fun moveTab(stored: String, home: HomeDestination, key: String, direction: Int): String {
        val order = menuOrder(stored, home).toMutableList()
        val from = order.indexOf(key)
        val to = from + direction
        if (direction in listOf(-1, 1) && from > 0 && to in 1..order.lastIndex) {
            order.removeAt(from)
            order.add(to, key)
        }
        return order.joinToString(",")
    }
}

val ProfileEntity.homeDestination: HomeDestination get() = HomeDestination.from(homeMode)
fun profileHome(profile: ProfileEntity?): HomeDestination = HomeDestination.from(profile?.homeMode)
val ProfileEntity.hiddenHomeTabs: Set<String> get() = ProfileHome.hiddenTabs(hiddenTabs)
fun ProfileEntity.isHomeTabVisible(key: String): Boolean = key !in hiddenHomeTabs
val ProfileEntity.allHomeTabs: List<String> get() = ProfileHome.menuOrder(menuOrder, homeDestination)
val ProfileEntity.orderedHomeTabs: List<String> get() = allHomeTabs.filter { isHomeTabVisible(it) }
