/** player/LiveBar.kt: the time bar of live TV, as parts of its width. */
const HALF_HOUR = 30 * 60_000

export interface LiveBar {
  /** The picture on screen, 0 to 1. */
  at: number
  /** The live moment; null when what plays is over on TV. */
  live: number | null
  /** Where the programme on screen stops, when live is past it: the bar then runs on to the live moment. */
  end: number | null
  /** How far behind live; of a programme that is over, how much of it is left (ms). */
  left: number
}

/** [start] and [stop] of the programme on screen, null when the guide has none. [replay]: it was opened as a programme. */
export function liveBar(start: number | null, stop: number | null, at: number, now: number, replay: boolean): LiveBar {
  const from = start ?? at - (at % HALF_HOUR)
  const to = stop ?? from + HALF_HOUR
  const over = replay && to <= now
  const last = over ? to : Math.max(to, now)
  const span = Math.max(last - from, 1)
  const part = (t: number) => Math.min(Math.max((t - from) / span, 0), 1)
  return { at: part(at), live: over ? null : part(now), end: last > to && stop !== null ? part(to) : null, left: Math.max((over ? to : now) - at, 0) }
}

/** The time of the picture on screen, with seconds: behind live they show that it runs. */
export function hms(ms: number): string {
  const d = new Date(ms)
  const two = (n: number) => (n < 10 ? '0' : '') + n
  return two(d.getHours()) + ':' + two(d.getMinutes()) + ':' + two(d.getSeconds())
}
