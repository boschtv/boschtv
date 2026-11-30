package nl.boschtv.tv.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import nl.boschtv.tv.R
import nl.boschtv.tv.data.Card
import nl.boschtv.tv.data.LiveContinuation
import nl.boschtv.tv.data.db.ChannelEntity
import nl.boschtv.tv.data.matchedScore
import nl.boschtv.tv.player.Playback

private data class ContinueTile(val key: String, val watchedAt: Long, val vod: Card? = null, val live: LiveContinuation? = null)

/** Return to a movie, episode or recently watched channel from one chronological row. */
@Composable
fun UnifiedContinueRow(
    vod: List<Card>,
    live: List<LiveContinuation>,
    state: LiveHomeState,
    vodTimes: Map<String, Long>,
    first: FocusRequester?,
    onVodFocus: (Card) -> Unit,
    onLiveFocus: (ChannelEntity) -> Unit,
    onVodClick: (Card) -> Unit,
    onRemove: (Card?, ChannelEntity?) -> Unit,
    start: FocusRequester? = null,
    restore: FocusRequester? = null,
    onFocusId: ((String) -> Unit)? = null,
) {
    val entries = remember(vod, live, vodTimes) {
        (vod.distinctBy { it.key }.take(30).map { ContinueTile("continue/${it.key}", vodTimes[it.key] ?: 0L, vod = it) } +
            live.sortedByDescending { it.watchedAt }.distinctBy { it.channel.id }.take(4)
                .map { ContinueTile("continue/live:${it.channel.id}", it.watchedAt, live = it) })
            .sortedByDescending { it.watchedAt }
    }
    if (entries.isEmpty()) return
    val ctx = LocalContext.current
    Column(Modifier.fillMaxWidth()) {
        Box(Modifier.height(ROW_TITLE_H.dp).padding(start = EDGE), contentAlignment = Alignment.CenterStart) {
            Text(stringResource(R.string.continue_watching), style = MaterialTheme.typography.titleLarge.copy(fontSize = ROW_TITLE_SP.sp), color = Ink.Text, maxLines = 1)
        }
        RingRow(entries.size, false, WIDE_W, WIDE_H, ROW_PAD_TOP.dp) { ring ->
            WithPivot(EDGE) {
                LazyRow(
                    modifier = (if (start != null) Modifier.focusRequester(start) else Modifier).focusGroup(),
                    state = rememberAheadListState(ahead = 520.dp, behind = 280.dp),
                    contentPadding = PaddingValues(start = EDGE, end = EDGE, top = ROW_PAD_TOP.dp, bottom = ROW_PAD_BOTTOM.dp),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    itemsIndexed(entries, key = { _, entry -> entry.key }) { index, entry ->
                        val modifier = (if (index == 0 && first != null) Modifier.focusRequester(first) else Modifier)
                            .ringEntry(ring, index, restore).railEdge(index, entries.size)
                        val focus = {
                            ring.pos = index
                            entry.vod?.let(onVodFocus)
                            entry.live?.channel?.let(onLiveFocus)
                            onFocusId?.invoke(entry.key)
                            Unit
                        }
                        val remove = {
                            // Home owns this work, so removing the last item cannot cancel it when
                            // this row leaves composition. Focus recovery follows the refreshed keys.
                            onRemove(entry.vod, entry.live?.channel)
                        }
                        entry.vod?.let { card ->
                            ContinueVodCard(card, modifier, focus, { onVodClick(card) }, remove)
                        }
                        entry.live?.channel?.let { channel ->
                            val programme = state.current(channel)
                            LiveProgrammeCard(channel, programme,
                                programme?.title ?: stringResource(R.string.live_no_guide),
                                programme?.let { matchedScore(state.scores, it) },
                                favorite = channel.id in state.favoriteIds, modifier = modifier,
                                onFocus = focus, onClick = { Playback.live(ctx, channel.id) }, onLongClick = remove)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ContinueVodCard(card: Card, modifier: Modifier, onFocus: () -> Unit, onClick: () -> Unit, onLongClick: () -> Unit) {
    Tile(onClick, modifier.size(WIDE_W, WIDE_H), onFocus = onFocus, onLongClick = onLongClick, scale = 1f, ring = false) {
        Box(Modifier.fillMaxSize().background(Ink.Bg)) {
            Art(card.wideImage ?: card.backdrop ?: card.poster, card.title, Modifier.fillMaxSize(), size = "w500")
            Box(Modifier.fillMaxSize().background(Brush.verticalGradient(
                0f to Color.Transparent, .4f to Color.Transparent, 1f to Color.Black.copy(alpha = .94f))))
            Column(Modifier.align(Alignment.BottomStart).fillMaxWidth().padding(start = 10.dp, end = 10.dp, bottom = 10.dp),
                verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text(card.title, color = Color.White, style = MaterialTheme.typography.titleSmall, maxLines = 2, overflow = TextOverflow.Ellipsis)
                card.label?.takeIf { it.isNotBlank() }?.let { label ->
                    Text(label, color = Color.White.copy(alpha = .85f), style = MaterialTheme.typography.labelSmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
            card.progress?.let { progress ->
                Box(Modifier.align(Alignment.BottomStart).fillMaxWidth().height(3.dp).background(Color.White.copy(alpha = .25f))) {
                    Box(Modifier.fillMaxWidth(progress.coerceIn(0f, 1f)).height(3.dp).background(Ink.Accent))
                }
            }
        }
    }
}
