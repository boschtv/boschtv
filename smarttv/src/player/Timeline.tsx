/**
 * player/Timeline.kt: the TV guide of the live player, and the clock texts the whole app uses
 * ("20:30", "Tomorrow 20:30", "Friday 20:30").
 *
 * The clock texts live in TimelineClock.ts (the data layer needs them, and that never imports a screen).
 * The guide itself (TimelineUi, Timeline, DayStrip, ChannelRow) is added below when the live player is ported.
 */
export { HALF_HOUR, SPAN, floorHalfHour, hm, dayTime, dayLabel } from './TimelineClock'
