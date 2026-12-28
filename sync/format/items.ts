/**
 * What is kept of a household, one item per profile, per title and per profile's favourite channels, and how two
 * versions of an item become one. Merging gives the same answer in any order and any number of times.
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
}

export interface Channel { channel: string; epgId: string | null; on: boolean; at: number; changed: number }
export interface ChannelsItem { kind: 'channels'; profile: string; channels: Channel[] }

export type Item = TitleItem | ProfileItem | ChannelsItem

export function idOf(ids: Uint8Array, item: Item): string {
  return itemId(ids, [item.kind, item.profile, item.kind === 'title' ? item.key : ''].join('\0'))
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
  if (i.kind === 'profile') return ['p', i.profile, i.name, i.avatar, i.color, i.kids ? 1 : 0, i.createdAt, i.changed, i.deleted ? 1 : 0, i.cleared]
  if (i.kind === 'channels') {
    return ['c', i.profile, i.channels.map((c) => [c.channel, c.epgId, c.on ? 1 : 0, c.at, c.changed - c.at])]
  }
  return ['t', i.profile, i.key, i.name, i.year, i.tmdb, mark(i.list), mark(i.thumb), i.hidden, i.cleared,
    i.seen.map(packSeen)]
}

function unpack(j: any[]): Item {
  const m = (v: any): Mark | null => (v ? { value: v[0], changed: v[1] } : null)
  switch (j[0]) {
    case 'p': return { kind: 'profile', profile: j[1], name: j[2], avatar: j[3], color: j[4], kids: j[5] === 1, createdAt: j[6], changed: j[7], deleted: j[8] === 1, cleared: j[9] }
    case 'c': return { kind: 'channels', profile: j[1], channels: j[2].map((c: any[]) => ({ channel: c[0], epgId: c[1], on: c[2] === 1, at: c[3], changed: c[3] + c[4] })) }
    case 't': return {
      kind: 'title', profile: j[1], key: j[2], name: j[3], year: j[4], tmdb: j[5], list: m(j[6]), thumb: m(j[7]), hidden: j[8], cleared: j[9],
      seen: j[10].map(unpackSeen),
    }
    default: throw new Error('unknown item')
  }
}

export function encode(lock: Uint8Array, id: string, item: Item, nonce?: Uint8Array): Uint8Array {
  return concat(new Uint8Array([FORMAT]), seal(lock, deflateSync(utf8(JSON.stringify(pack(item))), { level: 9 }), `${FORMAT}:${id}`, nonce))
}

/**
 * 'newer': made by a newer app. Leave it alone and never save over it. 'damaged': not ours, or changed on the way.
 */
export function decode(lock: Uint8Array, id: string, data: Uint8Array): Item | 'newer' | 'damaged' {
  if (data.length === 0) return 'damaged'
  if (data[0]! > FORMAT) return 'newer'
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
    return { ...base, deleted: a.deleted || b.deleted, cleared: Math.max(a.cleared, b.cleared), createdAt: Math.min(a.createdAt, b.createdAt) }
  }
  if (a.kind === 'channels' && b.kind === 'channels') {
    return {
      kind: 'channels', profile: a.profile,
      channels: eachNewest(a.channels, b.channels, (c) => c.channel, channelAs).sort((x, y) => less(x.channel, y.channel)),
    }
  }
  throw new Error('not the same item')
}
