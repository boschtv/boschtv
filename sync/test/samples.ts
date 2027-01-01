/** Made-up households, the same ones every time for the same seed. */
import type { ChannelsItem, Item, Mark, ProfileItem, Seen, Sitting, TitleItem, WatchedItem } from '../format/items'

export type Dice = (n: number) => number
export function dice(seed: number): Dice {
  let a = seed >>> 0
  return (n) => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) % n
  }
}

/** Few moments and few values, so that versions often clash, also at the very same moment. */
export function clash(d: Dice, kind: Item['kind']): Item {
  const mark = (): Mark | null => (d(3) ? { value: d(3) - 1, changed: d(5) } : null)
  if (kind === 'profile') {
    const placed = d(4)
    return { kind, profile: 'p', name: 'AB'[d(2)]!, avatar: 'x', color: d(2), kids: d(2) === 1, createdAt: d(3), changed: d(4), deleted: d(5) === 0, cleared: d(4), place: placed ? 1 + d(3) : 0, placed }
  }
  if (kind === 'channels') {
    const channels = ['een', 'twee', 'drie'].filter(() => d(2)).map((channel) => ({ channel, epgId: d(2) ? 'e' : null, on: d(2) === 1, at: d(3), changed: d(4) }))
    return { kind, profile: 'p', channels: channels.sort((a, b) => (a.channel < b.channel ? -1 : 1)) }
  }
  if (kind === 'watched') {
    const sittings: Sitting[] = []
    for (let start = 0; start < 3; start++) for (const key of ['een', 'twee']) if (d(2)) sittings.push({ key, start: MONTH_START + start, minutes: d(4), done: d(3) })
    return { kind, profile: 'p', month: MONTH, sittings }
  }
  const cleared = d(3)
  const seen: Seen[] = []
  for (let n = 1; n <= 4; n++) if (d(2)) {
    const changed = cleared + 1 + d(3)
    const marked = d(3) ? cleared + 1 + d(changed - cleared) : 0
    seen.push({ season: 1, number: n, positionMs: d(3), durationMs: 9, finished: marked > 0 && d(2) === 1, at: d(4), changed, marked })
  }
  return { kind, profile: 'p', key: 'k', name: 'AB'[d(2)]!, year: d(2) ? 2020 + d(2) : null, tmdb: d(2) ? d(2) : null, seen, list: mark(), thumb: mark(), hidden: d(4), cleared }
}

/** January 2027. */
export const MONTH = 684
const MONTH_START = Date.UTC(2027, 0, 1) / 60_000

export const ME = '3f2b8c1e-7d44-4a59-9c0f-1b6a2e8d7f10'
const T = 1_790_000_000_000

export const profile: ProfileItem = { kind: 'profile', profile: ME, name: 'Zoë', avatar: '🦊', color: 3, kids: false, createdAt: T, changed: T + 5, deleted: false, cleared: 0, place: 0, placed: 0 }
/** One that was put in another place. */
export const second: ProfileItem = { ...profile, profile: ME.replace('3f', '4f'), name: 'Kid', kids: true, place: 2, placed: T + 9 }
export const channels: ChannelsItem = { kind: 'channels', profile: ME, channels: [
  { channel: 'example one', epgId: 'one.example', on: true, at: T, changed: T }, { channel: 'voorbeeld twee', epgId: null, on: false, at: T, changed: T + 90 },
] }
export const film: TitleItem = { kind: 'title', profile: ME, key: 'm:n:big buck bunny:2008', name: 'Big Buck Bunny', year: 2008, tmdb: null,
  seen: [{ season: -1, number: -1, positionMs: 123_456, durationMs: 596_000, finished: false, at: T, changed: T, marked: 0 }],
  list: { value: 1, changed: T }, thumb: null, hidden: 0, cleared: 0 }

/** A series with [n] episodes seen, ten a season. */
export function series(d: Dice, n: number, name: string, tmdb: number, from = T): TitleItem {
  const seen: Seen[] = []
  let at = from
  for (let i = 0; i < n; i++) {
    const durationMs = 2_400_000 + d(1_200_000)
    at += durationMs + d(80_000_000)
    seen.push({ season: 1 + Math.floor(i / 10), number: 1 + (i % 10), positionMs: durationMs - d(90_000), durationMs, finished: true, at, changed: at, marked: at })
  }
  return { kind: 'title', profile: ME, key: `s:t${tmdb}`, name, year: 1990 + d(36), tmdb, seen, list: null, thumb: null, hidden: 0, cleared: 0 }
}

/** A month with [n] sittings of [titles] titles, a few of them on live TV. */
export function watched(d: Dice, n: number, titles: number, month = MONTH): WatchedItem {
  const keys = Array.from({ length: titles }, (_, i) => (i % 6 === 5 ? `l:Example Channel ${i}` : `${d(2) ? 's' : 'm'}:t${1000 + d(900_000)}`))
  const step = Math.floor((28 * 24 * 60) / n)
  const sittings = Array.from({ length: n }, (_, i) => ({ key: keys[d(titles)]!, start: Date.UTC(1970, month, 1) / 60_000 + i * step + d(step), minutes: 1 + d(180), done: d(4) }))
  return { kind: 'watched', profile: ME, month, sittings }
}
