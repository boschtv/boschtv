package nl.boschtv.tv.ui

import androidx.compose.animation.core.*
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import coil.compose.AsyncImage
import kotlinx.coroutines.delay
import nl.boschtv.tv.R
import nl.boschtv.tv.data.LiveChannels
import nl.boschtv.tv.data.SportScore
import nl.boschtv.tv.data.confirmedLiveSport
import nl.boschtv.tv.data.db.ChannelEntity
import nl.boschtv.tv.data.db.ProgrammeEntity
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/** The same wide tile/ring geometry as movie rails; all programme information lives on the image. */
@Composable
fun LiveProgrammeCard(channel: ChannelEntity, programme: ProgrammeEntity?, title: String, score: SportScore?,
    favorite: Boolean = false, reminder: Boolean = false, modifier: Modifier = Modifier,
    onFocus: () -> Unit, onClick: () -> Unit, onLongClick: (() -> Unit)? = null) {
    val artwork = rememberProgrammeImage(channel.id, programme)
    val now by produceState(System.currentTimeMillis()) { while (true) { delay(15_000); value = System.currentTimeMillis() } }
    val onAir = programme != null && programme.start <= now && programme.stop > now
    val liveEvent = programme?.let { confirmedLiveSport(it, score, now) } == true
    val fresh = score?.takeIf { liveEvent && it.state == "in" && now - it.fetchedAt in 0L..89_999L }
    Tile(onClick, modifier.size(WIDE_W, WIDE_H), onFocus = onFocus, onLongClick = onLongClick, scale = 1f, ring = false) {
        Box(Modifier.fillMaxSize().background(Ink.Bg)) {
            if (artwork != null) AsyncImage(artwork, null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
            else Row(Modifier.fillMaxSize().background(Brush.linearGradient(listOf(Ink.Accent.copy(alpha=.4f), Ink.Surface))), horizontalArrangement = Arrangement.spacedBy(18.dp, Alignment.CenterHorizontally), verticalAlignment = Alignment.CenterVertically) {
                score?.logos.orEmpty().ifEmpty { listOfNotNull(channel.logo) }.take(2).forEach { AsyncImage(it, null, Modifier.size(58.dp), contentScale = ContentScale.Fit) }
            }
            Box(Modifier.fillMaxSize().background(Brush.verticalGradient(0f to Color.Black.copy(alpha=.65f), .3f to Color.Transparent, .55f to Color.Black.copy(alpha=.25f), 1f to Color.Black.copy(alpha=.94f))))
            Row(Modifier.align(Alignment.TopStart).padding(9.dp).fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                Text((if (favorite) "★ " else "") + LiveChannels.name(channel.name), color = Color.White, style = MaterialTheme.typography.labelSmall, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f).padding(end=8.dp))
                if (liveEvent) LiveBadge()
                else if (onAir || programme == null) Text(stringResource(if (onAir) R.string.live_on_now else R.string.live_channel_badge),
                    color = Color.White, style = MaterialTheme.typography.labelSmall,
                    modifier = Modifier.background(Color.Black.copy(alpha = .55f), CircleShape).padding(horizontal = 6.dp, vertical = 3.dp))
                else Text(if (reminder) stringResource(R.string.live_reminded) else programme?.let { DateTimeFormatter.ofPattern("EEE HH:mm").withZone(ZoneId.systemDefault()).format(Instant.ofEpochMilli(it.start)) }.orEmpty(), color = Color.White, style = MaterialTheme.typography.labelSmall)
            }
            Column(Modifier.align(Alignment.BottomStart).fillMaxWidth().padding(start=10.dp, end=10.dp, bottom=10.dp), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text(title, color = Color.White, style = MaterialTheme.typography.titleSmall, maxLines = 2, overflow = TextOverflow.Ellipsis)
                val status = when {
                    fresh != null -> fresh.detail
                    onAir && score?.state == "in" -> stringResource(R.string.live_score_delayed)
                    onAir -> {
                        val f = DateTimeFormatter.ofPattern("HH:mm").withZone(ZoneId.systemDefault())
                        f.format(Instant.ofEpochMilli(programme!!.start)) + " – " + f.format(Instant.ofEpochMilli(programme.stop))
                    }
                    programme == null -> stringResource(R.string.live_watch_now)
                    programme.stop <= now -> stringResource(R.string.already_aired)
                    reminder -> stringResource(R.string.live_reminded)
                    else -> stringResource(R.string.live_remind)
                }
                Text(status, color=Color.White.copy(alpha=.85f), style=MaterialTheme.typography.labelSmall, maxLines=1, overflow=TextOverflow.Ellipsis)
            }
            if (onAir && programme != null) {
                val progress = ((now-programme.start).toFloat()/(programme.stop-programme.start).coerceAtLeast(1)).coerceIn(0f,1f)
                Box(Modifier.align(Alignment.BottomStart).fillMaxWidth().height(3.dp).background(Color.White.copy(alpha=.25f))) {
                    Box(Modifier.fillMaxWidth(progress).height(3.dp).background(Ink.Accent))
                }
            }
        }
    }
}

@Composable
private fun LiveBadge() {
    val transition = rememberInfiniteTransition(label="liveBadge")
    val alpha by transition.animateFloat(.45f,1f,infiniteRepeatable(tween(1000),RepeatMode.Reverse),label="livePulse")
    Row(Modifier.background(Color.Black.copy(alpha=.55f), CircleShape).padding(horizontal=6.dp,vertical=3.dp), verticalAlignment=Alignment.CenterVertically, horizontalArrangement=Arrangement.spacedBy(4.dp)) {
        Box(Modifier.size(5.dp).graphicsLayer { this.alpha = alpha }.clip(CircleShape).background(Color(0xFFFF4D5E)))
        Text(stringResource(R.string.live_badge),color=Color.White,style=MaterialTheme.typography.labelSmall)
    }
}
