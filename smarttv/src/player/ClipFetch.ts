/**
 * player/ClipFetch.kt: a goal or a card from the provider's catch-up, so it can play next to the show
 * being watched without holding a stream of its own. Catch-up comes as an HLS list of pieces (a minute
 * each at some providers); only the pieces around the moment are needed.
 *
 * WHAT IS DIFFERENT HERE: Android downloads those pieces into a file. A web app cannot save a file, and a
 * TV's own player opens a catch-up address by itself. So [ClipFetch.resolve] does what `fetch` decided
 * first (reads the list, finds the pieces around the moment, checks the provider has them) and then, instead
 * of copying bytes, answers with the address and the window ([ClipPlay]) that [ClipActivity] plays.
 * Every rule that decides WHAT to fetch is the Kotlin one: the margins, whole short pieces, qualities
 * list first, give up when nothing usable.
 */
import type { Http } from '../kit/http'
import type { Scope } from '../kit/scope'
import { doubleToLong, toDoubleOrNull } from '../core/Kt'
import { CLIP_MISSES, type ClipSource } from './LiveSession'

/** One piece of an HLS list: its address, where it starts (ms from the start of the list) and how long it is. */
export interface Piece {
  url: string
  start: number
  length: number
}

/** What the clip plays: the list at [url], from [from] to [to] (ms into the list, margins included). */
export interface ClipPlay {
  url: string
  from: number
  to: number
}

/** Extra on either side of the clip: a piece cut in the middle starts on the next whole picture. */
const MARGIN_BEFORE = 3_000
const MARGIN_AFTER = 2_000
/** A piece shorter than this is fetched whole: cutting it saves little. */
const CUT_FROM = 10_000
const TS_PACKET = 188

/** HttpUrl.resolve: null for what is not an http(s) address. */
function resolve(base: string, ref: string): string | null {
  try {
    const u = new URL(ref, base)
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : null
  } catch (e) {
    return null
  }
}

export const ClipFetch = {
  MARGIN_BEFORE,
  MARGIN_AFTER,
  CUT_FROM,

  /** The pieces of an HLS list, with where each starts (ms from the start of the list). */
  pieces(base: string, playlist: string): Piece[] {
    const out: Piece[] = []
    let t = 0
    let dur = 0
    for (const raw of playlist.split(/\r\n|\r|\n/)) {
      const l = raw.trim()
      if (l.indexOf('#EXTINF:') === 0) {
        const head = l.slice('#EXTINF:'.length)
        const comma = head.indexOf(',')
        dur = doubleToLong((toDoubleOrNull((comma < 0 ? head : head.slice(0, comma)).trim()) ?? 0) * 1000)
      } else if (l === '' || l.charAt(0) === '#') {
        // a tag we do not need
      } else {
        const url = resolve(base, l)
        if (url !== null) out.push({ url, start: t, length: dur })
        t += dur
      }
    }
    return out
  },

  /** A list of qualities instead of pieces: the sharpest one (by the bandwidth it says; the first when it says none). */
  variant(base: string, playlist: string): string | null {
    if (playlist.indexOf('#EXT-X-STREAM-INF') < 0) return null
    let rate: number | null = null
    let best: [number, string] | null = null
    for (const l of playlist.split(/\r\n|\r|\n/).map((it) => it.trim())) {
      if (l.indexOf('#EXT-X-STREAM-INF') === 0) rate = Number(/[:,]BANDWIDTH=(\d+)/.exec(l)?.[1] ?? 0)
      else if (rate !== null && l !== '' && l.charAt(0) !== '#') {
        if (best === null || rate > best[0]) best = [rate, l]
        rate = null
      }
    }
    return best === null ? null : resolve(base, best[1])
  },

  /** The pieces [from]..[to] (ms into the list) touch. */
  needed(pieces: readonly Piece[], from: number, to: number): Piece[] {
    return pieces.filter((it) => it.start < to && it.start + it.length > from)
  },

  /**
   * Where to cut a piece of [size] bytes to keep [from]..[to] of it (ms into the piece), on whole TS packets:
   * the first and last byte. Not used to copy bytes here (the TV's player seeks), kept as the Kotlin rule.
   */
  cut(size: number, length: number, from: number, to: number): { first: number; last: number } {
    if (length <= 0 || size <= 0) return { first: 0, last: size - 1 }
    const clamp = (v: number): number => Math.max(0, Math.min(length, v))
    const a0 = Math.floor((size * clamp(from)) / length)
    const a = a0 - (a0 % TS_PACKET)
    const b0 = Math.floor((size * clamp(to)) / length)
    const b = Math.min(size, b0 + TS_PACKET - (b0 % TS_PACKET))
    return { first: a, last: Math.max(a, b) - 1 }
  },

  /**
   * Finds [from]..[to] (ms into the catch-up at [url]) and checks the provider answers for it. Null when
   * the provider gave nothing usable (what `fetch` answered false to): the list did not come, it has no
   * piece around the moment, or the first of them is not there. The check reads the start of one piece
   * and drops it: one small request, as the line allows one connection.
   */
  async resolve(http: Http, url: string, from: number, to: number, scope?: Scope): Promise<ClipPlay | null> {
    let list = resolve(url, url)
    if (list === null) return null
    let text: string
    // Where the list came from after redirects: its pieces are named against that address, as OkHttp's
    // request.url does (a provider may send catch-up to another server).
    let base = list
    let hops = 0
    for (;;) {
      try {
        const r = await http.get(list, { scope })
        base = r.address
        text = await r.text()
      } catch (e) {
        if (scope && !scope.active) throw e
        return null
      }
      const next = ClipFetch.variant(base, text)
      if (next === null || hops++ >= 2) break
      list = next
    }
    const pieces = ClipFetch.pieces(base, text)
    const wanted = ClipFetch.needed(pieces, from - MARGIN_BEFORE, to + MARGIN_AFTER)
    if (wanted.length === 0) return null
    try {
      const r = await http.get(wanted[0]!.url, { scope })
      r.close()
    } catch (e) {
      if (scope && !scope.active) throw e
      return null
    }
    const last = wanted[wanted.length - 1]!
    return { url: list, from: Math.max(0, from - MARGIN_BEFORE), to: Math.min(to + MARGIN_AFTER, last.start + last.length) }
  },
}

/**
 * The clips of one run, each from the first of its sources that has it. A copy whose catch-up turned out
 * missing is not asked again, and after [limit] misses no source is: a run of failed requests can get the
 * account refused by the provider for a while.
 */
export class ClipTries {
  private readonly dead = new Set<number>()
  private missed = 0

  constructor(private readonly limit: number = CLIP_MISSES) {}

  get misses(): number {
    return this.missed
  }

  async first(sources: readonly ClipSource[], fetch: (src: ClipSource) => Promise<boolean>): Promise<boolean> {
    for (const src of sources) {
      if (this.missed >= this.limit) return false
      if (this.dead.has(src.copy)) continue
      if (await fetch(src)) return true
      this.dead.add(src.copy)
      this.missed++
    }
    return false
  }
}
