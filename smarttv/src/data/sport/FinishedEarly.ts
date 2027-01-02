/** Port of data/sport/FinishedEarly.kt. */
import { distinctBy, mapNotNull, sortedByDescending } from '../../kit/collections'
import { TimeSlicer } from '../../kit/scope'
import { MatchFinder, type EventVersion, type GuideItem } from './MatchFinder'
import { EventState, Sport, SportEvent } from './Model'
import type { Tournament } from './Tournament'

const HOUR = 3_600_000
/** A programme that begins later than this after the start shows it again. */
const LATE = 30 * 60_000

/** [event] is over, and [item] is the programme the guide has on now for it. */
export interface Over {
  event: SportEvent
  item: GuideItem
}

/** When [item] began, counting the parts before it under the same name: one evening may be cut in two. */
function begins(item: GuideItem, guide: GuideItem[]): number {
  const before = sortedByDescending(guide.filter((it) => it.channelKey === item.channelKey && it.title === item.title && it.start < item.start), (it) => it.start)
  return before.reduce((at, it) => (it.stop >= at - 60_000 ? it.start : at), item.start)
}

/** Whether more is to come in the same programme: another match on this channel, the next session, the qualifying after the practice. */
function goesOn(o: Over, open: SportEvent[], versions: Map<string, EventVersion[]>): boolean {
  const i = o.item
  return (o.event.tournament?.sessions ?? []).some((s) => s.start > o.event.start && s.start < i.stop && (s.bouts.length === 0 || s.bouts.some((it) => it.state !== EventState.DONE))) ||
    open.some((e) => e.start < i.stop && ((e.sport === Sport.F1 && o.event.sport === Sport.F1) ||
      (versions.get(e.id) ?? []).some((it) => it.channelKey === i.channelKey && it.start < i.stop && it.stop > i.start)))
}

/**
 * Programmes the guide still has on while what they show is over: an evening of darts planned until 23:00 that was
 * played by 22:15. Only what the scores say is over counts, never the clock, and only when nothing else that the
 * same programme shows still has to be played.
 */
export const FinishedEarly = {
  /** The matches and races that are over, and each session of a tournament of which every match was played. */
  events(today: SportEvent[], tournaments: Tournament[], now: number): SportEvent[] {
    const lately = (start: number): boolean => start <= now && now - start < 12 * HOUR
    const out = today.filter((it) => it.state === EventState.DONE && lately(it.start))
    tournaments.forEach((t) => t.sessions.forEach((s) => {
      if (lately(s.start) && s.bouts.length > 0 && s.bouts.every((it) => it.state === EventState.DONE)) {
        out.push(new SportEvent(t.id + '#' + s.start, Sport.TOURNAMENT, t.id, t.name, s.start, s.end, EventState.DONE, '', null, null, null, t))
      }
    }))
    return out
  },

  /** What is on now of [over], once per channel. [events] with their [versions]: what is still to be played, and where. */
  async find(over: SportEvent[], events: SportEvent[], versions: Map<string, EventVersion[]>, guide: GuideItem[], now: number, slice: TimeSlicer = new TimeSlicer()): Promise<Over[]> {
    if (over.length === 0) return []
    const on = await slice.filter(guide, (it) => !it.eventChannel && it.start <= now && it.stop > now)
    const open = events.filter((it) => it.state !== EventState.DONE)
    // Together with what is still to be played: "Tennis" on its own means nothing while two tournaments are on.
    const own = new Set(mapNotNull(over, (it) => it.tournament?.id ?? null))
    const found = await MatchFinder.inTurns(over.concat(open.filter((it) => it.tournament === null || !own.has(it.tournament.id))), on, 'nl', ['en'], slice)
    const all: Over[] = []
    over.forEach((event) => (found.get(event.id) ?? []).forEach((v) => {
      // Only the league named: which match it is, is not known.
      const item = v.guess ? undefined : on.find((it) => it.channelKey === v.channelKey && it.start === v.start)
      if (item !== undefined) all.push({ event, item })
    }))
    return distinctBy(all.filter((o) => begins(o.item, guide) <= o.event.start + LATE && !goesOn(o, open, versions)), (it) => it.item.channelKey)
  },
}
