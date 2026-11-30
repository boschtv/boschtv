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

    fun hiddenTabs(stored: String): Set<String> = stored.split(',').map(String::trim)
        .filterTo(linkedSetOf()) { it in optionalTabs }

    fun storeHiddenTabs(tabs: Set<String>): String = optionalTabs.filter { it in tabs }.joinToString(",")

    fun withTabVisibility(stored: String, key: String, visible: Boolean): String {
        val hidden = hiddenTabs(stored)
        return storeHiddenTabs(if (visible) hidden - key else hidden + key)
    }
}

val ProfileEntity.homeDestination: HomeDestination get() = HomeDestination.from(homeMode)
fun profileHome(profile: ProfileEntity?): HomeDestination = HomeDestination.from(profile?.homeMode)
val ProfileEntity.hiddenHomeTabs: Set<String> get() = ProfileHome.hiddenTabs(hiddenTabs)
fun ProfileEntity.isHomeTabVisible(key: String): Boolean = key !in hiddenHomeTabs
