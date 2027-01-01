/**
 * What is kept of a household, one item per profile, per title, per profile's favourite channels and per month of what
 * a profile watched (for its stats), and how two versions of an item become one. Merging gives the same answer in any order and any number of times.
 *
 * Two times on everything: `at` is what the app shows and sorts by, `changed` is when somebody did it. They
 * differ: "mark as seen" keeps an old `at` on purpose. The newest `changed` wins. All times are the server's.
 *
 * A film or episode has two things that are each decided on their own: how far it was watched (the newest `changed`)
 * and whether it is finished (the newest `marked`). So watching a part of a finished episode on a device that did not
 * know it was finished leaves it finished, and taking the mark off counts everywhere.
 */
import { deflateSync, inflateSync } from 'fflate'
import { concat, text, utf8 } from './bytes'
import { itemId, open, seal } from './crypto'

export const FORMAT = 1
/** Of a month of watching: an app from before there were stats takes it for something newer, and leaves it alone. */
const WATCHED_FORMAT = 2
/** The newest this app can read. */
export const READS = 2
const formatOf = (i: Item) => (i.kind === 'watched' ? WATCHED_FORMAT : FORMAT)

/** A film (season and number -1) or an episode. */
export interface Seen {
  season: number
  number: number
  positionMs: number
  durationMs: number
  finished: boolean
  at: number
  changed: number
  /** When it was finished, or when that was taken off again; 0: neither. Never later than `changed`. */
  marked: number
}

/** Something that is on or off (My List: 1/0) or up, down or neither (thumbs: 1/-1/0). Off is kept, so that it wins. */
export interface Mark { value: number; changed: number }

export interface TitleItem {
  kind: 'title'
  profile: string
  /** The app's key for it: "m:t123" or "m:n:name:2025". */
  key: string
  /** To find it again at a provider whose key for it is another one. */
  name: string
  year: number | null
  tmdb: number | null
  seen: Seen[]
  list: Mark | null
  thumb: Mark | null
  /** Taken out of Continue watching at this moment. */
  hidden: number
  /** Its history was erased at this moment: whatever was seen before is gone. */
  cleared: number
}

export interface ProfileItem {
  kind: 'profile'
  /** The same on every TV. */
  profile: string
  name: string
  avatar: string
  color: number
  kids: boolean
  createdAt: number
  changed: number
  deleted: boolean
  /** "Clear watch history" at this moment, for every title. */
  cleared: number
  /** Where it stands among the others, from 1, and since when; 0: nobody ever put it anywhere. */
  place: number
  placed: number
}

export interface Channel { channel: string; epgId: string | null; on: boolean; at: number; changed: number }
export interface ChannelsItem { kind: 'channels'; profile: string; channels: Channel[] }


/**
 * One time somebody watched something on one device: of a series the whole evening, not every episode. It only ever
 * grows, so the greatest of two versions is the right one.
 */
export interface Sitting {
  /** The app's key of the title, or "l:" and the name of a live channel. */
  key: string
  /** When it began, in minutes since 1970. */
  start: number
  minutes: number
  /** How many films or episodes were seen to their end. */
  done: number
}
/** What a profile watched in one month (UTC), counted from January 1970. A month of its own, so that little is sent every time. */
export interface WatchedItem { kind: 'watched'; profile: string; month: number; sittings: Sitting[] }

export type Item = TitleItem | ProfileItem | ChannelsItem | WatchedItem

export function monthOf(start: number): number {
  const d = new Date(start * 60_000)
  return (d.getUTCFullYear() - 1970) * 12 + d.getUTCMonth()
}
const monthStart = (month: number) => Date.UTC(1970, month, 1) / 60_000

export function idOf(ids: Uint8Array, item: Item): string {
  return itemId(ids, [item.kind, item.profile, item.kind === 'title' ? item.key : item.kind === 'watched' ? item.month : ''].join('\0'))
}

// ---- As bytes: a format number, then the sealed, deflated JSON. Short arrays, because an item can hold hundreds of episodes.

type Json = unknown[]
/** What `marked` is when an item does not say: made by an app from before it, or simply this. */
export const usualMark = (s: { finished: boolean; positionMs: number; changed: number }) => (s.finished || s.positionMs === 0 ? s.changed : 0)

/** An item that this device kept itself, from before there was a `marked`. */
export const withMarks = (i: TitleItem): TitleItem =>
  i.seen.every((s) => s.marked !== undefined) ? i : { ...i, seen: i.seen.map((s) => ({ ...s, marked: s.marked ?? usualMark(s) })) }

function packSeen(s: Seen): Json {
  const j: Json = [s.season, s.number, s.positionMs, s.durationMs, s.finished ? 1 : 0, s.at, s.changed - s.at]
  if (s.marked !== usualMark(s)) j.push(s.changed - s.marked)
  return j
}

function unpackSeen(j: any[]): Seen {
  const s = { season: j[0], number: j[1], positionMs: j[2], durationMs: j[3], finished: j[4] === 1, at: j[5], changed: j[5] + j[6] }
  return { ...s, marked: j.length > 7 ? s.changed - j[7] : usualMark(s) }
}

const mark = (m: Mark | null) => (m ? [m.value, m.changed] : 0)

function pack(i: Item): Json {
  if (i.kind === 'profile') return ['p', i.profile, i.name, i.avatar, i.color, i.kids ? 1 : 0, i.createdAt, i.changed, i.deleted ? 1 : 0, i.cleared,
    // Only where there is one: an item from before it stays what it was.
    ...(i.placed === 0 ? [] : [i.place, i.placed])]
  if (i.kind === 'channels') {
    return ['c', i.profile, i.channels.map((c) => [c.channel, c.epgId, c.on ? 1 : 0, c.at, c.changed - c.at])]
  }
  if (i.kind === 'watched') {
    // Every title once, and every time as the minutes since the one before: a month stays small.
    const keys: string[] = []
    let last = monthStart(i.month)
    const rows = i.sittings.map((s) => {
      let k = keys.indexOf(s.key)
      if (k < 0) k = keys.push(s.key) - 1
      const row = [s.start - last, k, s.minutes]
      if (s.done > 0) row.push(s.done)
      last = s.start
      return row
    })
    return ['w', i.profile, i.month, keys, rows]
  }
  return ['t', i.profile, i.key, i.name, i.year, i.tmdb, mark(i.list), mark(i.thumb), i.hidden, i.cleared,
    i.seen.map(packSeen)]
}

function unpack(j: any[]): Item {
  const m = (v: any): Mark | null => (v ? { value: v[0], changed: v[1] } : null)
  switch (j[0]) {
    case 'p': return { kind: 'profile', profile: j[1], name: j[2], avatar: j[3], color: j[4], kids: j[5] === 1, createdAt: j[6], changed: j[7], deleted: j[8] === 1, cleared: j[9], place: j[10] ?? 0, placed: j[11] ?? 0 }
    case 'c': return { kind: 'channels', profile: j[1], channels: j[2].map((c: any[]) => ({ channel: c[0], epgId: c[1], on: c[2] === 1, at: c[3], changed: c[3] + c[4] })) }
    case 'w': {
      let last = monthStart(j[2])
      const sittings = j[4].map((r: any[]): Sitting => ({ key: j[3][r[1]], start: (last += r[0]), minutes: r[2], done: r[3] ?? 0 }))
      if (sittings.some((s: Sitting) => typeof s.key !== 'string')) throw new Error('no such title')
      return { kind: 'watched', profile: j[1], month: j[2], sittings }
    }
    case 't': return {
      kind: 'title', profile: j[1], key: j[2], name: j[3], year: j[4], tmdb: j[5], list: m(j[6]), thumb: m(j[7]), hidden: j[8], cleared: j[9],
      seen: j[10].map(unpackSeen),
    }
    default: throw new Error('unknown item')
  }
}

export function encode(lock: Uint8Array, id: string, item: Item, nonce?: Uint8Array): Uint8Array {
  const format = formatOf(item)
  return concat(new Uint8Array([format]), seal(lock, deflateSync(utf8(JSON.stringify(pack(item))), { level: 9 }), `${format}:${id}`, nonce))
}

/**
 * 'newer': made by a newer app. Leave it alone and never save over it. 'damaged': not ours, or changed on the way.
 */
export function decode(lock: Uint8Array, id: string, data: Uint8Array): Item | 'newer' | 'damaged' {
  if (data.length === 0) return 'damaged'
  if (data[0]! > READS) return 'newer'
  const plain = open(lock, data.subarray(1), `${data[0]}:${id}`)
  if (!plain) return 'damaged'
  try { return unpack(JSON.parse(text(inflateSync(plain)))) } catch { return 'damaged' }
}

// ---- Merging

/** The newest; at the very same moment, the greater one as text, so that every TV picks the same. */
function newest<T extends { changed: number }>(a: T, b: T, as: (v: T) => Json): T {
  if (a.changed !== b.changed) return a.changed > b.changed ? a : b
  return JSON.stringify(as(a)) >= JSON.stringify(as(b)) ? a : b
}

function eachNewest<T extends { changed: number }>(a: T[], b: T[], key: (v: T) => string, as: (v: T) => Json): T[] {
  const all: Record<string, T> = Object.create(null)
  for (const v of a.concat(b)) {
    const had = all[key(v)]
    all[key(v)] = had ? newest(had, v, as) : v
  }
  return Object.keys(all).map((k) => all[k]!)
}

const placeAs = (s: Seen): Json => [s.positionMs, s.durationMs, s.at]

function bothSeen(a: Seen, b: Seen): Seen {
  const place = newest(a, b, placeAs)
  const sign = a.marked !== b.marked ? (a.marked > b.marked ? a : b) : a.finished ? a : b
  return { ...place, finished: sign.finished, marked: sign.marked }
}

function allSeen(a: Seen[], b: Seen[], cleared: number): Seen[] {
  const all: Record<string, Seen> = Object.create(null)
  for (const s of a.concat(b)) {
    const k = `${s.season}:${s.number}`
    all[k] = all[k] ? bothSeen(all[k]!, s) : s
  }
  return Object.keys(all).map((k) => all[k]!)
    .filter((s) => s.changed > cleared)
    // A mark from before the history was erased is gone with it.
    .map((s) => (s.marked > cleared || (!s.finished && s.marked === 0) ? s : { ...s, finished: false, marked: 0 }))
    .sort((x, y) => x.season - y.season || x.number - y.number)
}
const channelAs = (c: Channel): Json => [c.on ? 1 : 0, c.epgId, c.at]
const markAs = (m: Mark): Json => [m.value]
const marks = (a: Mark | null, b: Mark | null) => (a && b ? newest(a, b, markAs) : a ?? b)
const less = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
const greater = <T extends string | number>(a: T | null, b: T | null): T | null => (a === null ? b : b === null ? a : a >= b ? a : b)

/** Two versions of the same item (the same id) as one. */
export function merge(a: Item, b: Item): Item {
  if (a.kind === 'title' && b.kind === 'title') {
    const cleared = Math.max(a.cleared, b.cleared)
    return {
      kind: 'title', profile: a.profile, key: a.key,
      name: greater(a.name, b.name)!, year: greater(a.year, b.year), tmdb: greater(a.tmdb, b.tmdb),
      seen: allSeen(a.seen, b.seen, cleared),
      list: marks(a.list, b.list), thumb: marks(a.thumb, b.thumb),
      hidden: Math.max(a.hidden, b.hidden), cleared,
    }
  }
  if (a.kind === 'profile' && b.kind === 'profile') {
    // Deleting a profile is final: a change made elsewhere before that TV heard of it does not bring it back.
    const base = newest(a, b, (p) => [p.name, p.avatar, p.color, p.kids ? 1 : 0])
    // An older app sends a profile back without its place: that never wins.
    const put = a.placed !== b.placed ? (a.placed > b.placed ? a : b) : a.place >= b.place ? a : b
    return {
      ...base, deleted: a.deleted || b.deleted, cleared: Math.max(a.cleared, b.cleared), createdAt: Math.min(a.createdAt, b.createdAt),
      place: put.place, placed: put.placed,
    }
  }
  if (a.kind === 'channels' && b.kind === 'channels') {
    return {
      kind: 'channels', profile: a.profile,
      channels: eachNewest(a.channels, b.channels, (c) => c.channel, channelAs).sort((x, y) => less(x.channel, y.channel)),
    }
  }
  if (a.kind === 'watched' && b.kind === 'watched') {
    const all: Record<string, Sitting> = Object.create(null)
    for (const s of a.sittings.concat(b.sittings)) {
      const k = `${s.start} ${s.key}`, had = all[k]
      all[k] = had ? { ...s, minutes: Math.max(had.minutes, s.minutes), done: Math.max(had.done, s.done) } : s
    }
    return { kind: 'watched', profile: a.profile, month: a.month, sittings: Object.keys(all).map((k) => all[k]!).sort((x, y) => x.start - y.start || less(x.key, y.key)) }
  }
  throw new Error('not the same item')
}
