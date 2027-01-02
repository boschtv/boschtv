package nl.boschtv.tv.ui

import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import nl.boschtv.tv.R
import nl.boschtv.tv.data.sport.LiveSport
import nl.boschtv.tv.player.hm

/** The programme on [family] from [start] to [stop], when the match or session it shows is over before the guide says so. */
@Composable
fun finishedOn(family: String?, start: Long?, stop: Long?): LiveSport.Finished? {
    val over by rememberContainer().sport.over.collectAsState()
    return if (start == null || stop == null) null else LiveSport.finishedOn(over, family, start, stop)
}

/** "Next 23:00 Strongest Man": what the guide has after it. */
fun LiveSport.Finished.nextLine(): String? = next?.let { Texts.get(R.string.up_next, hm(it.start), it.title) }
