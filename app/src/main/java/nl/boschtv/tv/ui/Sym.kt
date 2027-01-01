package nl.boschtv.tv.ui

import androidx.annotation.DrawableRes
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.vectorResource
import nl.boschtv.tv.R

/**
 * The app's icons: Google's Material Symbols (rounded), each in an outlined and a filled form. Outlined at
 * rest, filled where the remote is, so a focused button says so twice. Only the icons the app uses are in
 * res/drawable (sym_*.xml, from github.com/google/material-design-icons); another icon set later only
 * changes this file and those drawables. The sports have the app's own (sym_sport_*.xml), one form each.
 */
enum class Sym(@DrawableRes val outline: Int, @DrawableRes val filled: Int) {
    Add(R.drawable.sym_add, R.drawable.sym_add_fill),
    AspectRatio(R.drawable.sym_aspect_ratio, R.drawable.sym_aspect_ratio_fill),
    Audio(R.drawable.sym_music_note, R.drawable.sym_music_note_fill),
    Backspace(R.drawable.sym_backspace, R.drawable.sym_backspace_fill),
    Bedtime(R.drawable.sym_bedtime, R.drawable.sym_bedtime_fill),
    BookmarkAdd(R.drawable.sym_bookmark_add, R.drawable.sym_bookmark_add_fill),
    BookmarkAdded(R.drawable.sym_bookmark_added, R.drawable.sym_bookmark_added_fill),
    Calendar(R.drawable.sym_calendar_month, R.drawable.sym_calendar_month_fill),
    Card(R.drawable.sym_credit_card, R.drawable.sym_credit_card_fill),
    Chart(R.drawable.sym_bar_chart, R.drawable.sym_bar_chart_fill),
    Check(R.drawable.sym_check, R.drawable.sym_check_fill),
    Close(R.drawable.sym_close, R.drawable.sym_close_fill),
    Delete(R.drawable.sym_delete, R.drawable.sym_delete_fill),
    Devices(R.drawable.sym_devices, R.drawable.sym_devices_fill),
    Edit(R.drawable.sym_edit, R.drawable.sym_edit_fill),
    ExpandLess(R.drawable.sym_expand_less, R.drawable.sym_expand_less_fill),
    ExpandMore(R.drawable.sym_expand_more, R.drawable.sym_expand_more_fill),
    Eye(R.drawable.sym_visibility, R.drawable.sym_visibility_fill),
    Forward30(R.drawable.sym_forward_30, R.drawable.sym_forward_30_fill),
    Group(R.drawable.sym_group, R.drawable.sym_group_fill),
    Hd(R.drawable.sym_hd, R.drawable.sym_hd_fill),
    History(R.drawable.sym_history, R.drawable.sym_history_fill),
    Info(R.drawable.sym_info, R.drawable.sym_info_fill),
    Keyboard(R.drawable.sym_keyboard, R.drawable.sym_keyboard_fill),
    Kind(R.drawable.sym_category, R.drawable.sym_category_fill),
    Leaderboard(R.drawable.sym_leaderboard, R.drawable.sym_leaderboard_fill),
    List(R.drawable.sym_format_list_bulleted, R.drawable.sym_format_list_bulleted_fill),
    LiveTv(R.drawable.sym_live_tv, R.drawable.sym_live_tv_fill),
    Map(R.drawable.sym_map, R.drawable.sym_map_fill),
    Tag(R.drawable.sym_sell, R.drawable.sym_sell_fill),
    Timer(R.drawable.sym_timer, R.drawable.sym_timer_fill),
    Videocam(R.drawable.sym_videocam, R.drawable.sym_videocam_fill),
    Mic(R.drawable.sym_mic, R.drawable.sym_mic_fill),
    Notifications(R.drawable.sym_notifications, R.drawable.sym_notifications_fill),
    Movie(R.drawable.sym_movie, R.drawable.sym_movie_fill),
    Pause(R.drawable.sym_pause, R.drawable.sym_pause_fill),
    PlayArrow(R.drawable.sym_play_arrow, R.drawable.sym_play_arrow_fill),
    Replay(R.drawable.sym_replay, R.drawable.sym_replay_fill),
    Replay30(R.drawable.sym_replay_30, R.drawable.sym_replay_30_fill),
    Search(R.drawable.sym_search, R.drawable.sym_search_fill),
    Settings(R.drawable.sym_settings, R.drawable.sym_settings_fill),
    SkipNext(R.drawable.sym_skip_next, R.drawable.sym_skip_next_fill),
    Sort(R.drawable.sym_sort, R.drawable.sym_sort_fill),
    SpaceBar(R.drawable.sym_space_bar, R.drawable.sym_space_bar_fill),
    SportBasketball(R.drawable.sym_sport_basketball, R.drawable.sym_sport_basketball),
    SportCycling(R.drawable.sym_sport_cycling, R.drawable.sym_sport_cycling),
    SportDarts(R.drawable.sym_sport_darts, R.drawable.sym_sport_darts),
    SportFighting(R.drawable.sym_sport_fighting, R.drawable.sym_sport_fighting),
    SportFootball(R.drawable.sym_sport_football, R.drawable.sym_sport_football),
    SportGolf(R.drawable.sym_sport_golf, R.drawable.sym_sport_golf),
    SportGridiron(R.drawable.sym_sport_gridiron, R.drawable.sym_sport_gridiron),
    SportHockey(R.drawable.sym_sport_hockey, R.drawable.sym_sport_hockey),
    SportIceHockey(R.drawable.sym_sport_ice_hockey, R.drawable.sym_sport_ice_hockey),
    SportMotor(R.drawable.sym_sport_motor, R.drawable.sym_sport_motor),
    SportOther(R.drawable.sym_sport_other, R.drawable.sym_sport_other),
    SportRugby(R.drawable.sym_sport_rugby, R.drawable.sym_sport_rugby),
    SportRunning(R.drawable.sym_sport_running, R.drawable.sym_sport_running),
    SportSkiing(R.drawable.sym_sport_skiing, R.drawable.sym_sport_skiing),
    SportSnooker(R.drawable.sym_sport_snooker, R.drawable.sym_sport_snooker),
    SportTennis(R.drawable.sym_sport_tennis, R.drawable.sym_sport_tennis),
    Star(R.drawable.sym_star, R.drawable.sym_star_fill),
    /** [Star] is solid everywhere (a favourite); this one is outlined at rest. */
    StarOutline(R.drawable.sym_star, R.drawable.sym_star_fill),
    Subtitles(R.drawable.sym_subtitles, R.drawable.sym_subtitles_fill),
    SwapHoriz(R.drawable.sym_swap_horiz, R.drawable.sym_swap_horiz_fill),
    ThumbDown(R.drawable.sym_thumb_down, R.drawable.sym_thumb_down_fill),
    ThumbUp(R.drawable.sym_thumb_up, R.drawable.sym_thumb_up_fill),
    VisibilityOff(R.drawable.sym_visibility_off, R.drawable.sym_visibility_off_fill),
    Trophy(R.drawable.sym_trophy, R.drawable.sym_trophy_fill),
}

/** Playing controls read best solid at all times: an outlined play button is an empty triangle. */
private val alwaysSolid = setOf(Sym.PlayArrow, Sym.Pause, Sym.SkipNext, Sym.Star)

/** The icon as a picture to draw: outlined, or [filled] (where the remote is, or a choice that is on). */
@Composable
fun Sym.vector(filled: Boolean = false): ImageVector =
    ImageVector.vectorResource(if (filled || this in alwaysSolid) this.filled else outline)
