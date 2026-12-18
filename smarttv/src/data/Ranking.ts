import { Genre } from '../core/Taxonomy'
import { f32, maskAnd, maskHas, maskOr } from '../core/Kt'
import { coerceAtLeast, coerceIn, sortedByDescending } from '../kit/collections'
import { isEpisode, type ProgressEntity } from './db/UserDatabase'

/*
 * The arithmetic behind the personal rows, kept apart from the database and the screens so each part can
 * be checked by a test: how much someone liked a title, which genres they watch more than the catalog would
 * explain, which titles the titles they liked point to, and how a ranked list is spread out.
 *
 * Kotlin does most of this in Float: every step that is Float there goes through f32 here.
 */

const DAY_MS = 86_400_000

/** `java.lang.Long.bitCount` of a mask (never negative, below 2^53). */
function bitCount(mask: number): number {
  let n = 0
  let hi = Math.floor(mask / 4294967296)
  let lo = mask % 4294967296
  while (lo > 0) {
    n += lo % 2
    lo = Math.floor(lo / 2)
  }
  while (hi > 0) {
    n += hi % 2
    hi = Math.floor(hi / 2)
  }
  return n
}

/**
 * How much one profile liked one title, from everything it played of it ([rows]: the film, or the
 * episodes). Positive up to 1 for a film seen to the end and 1.6 for a series watched episode after
 * episode; negative for something started and left alone. Recent watching counts for more, but what was
 * liked long ago never fades out completely.
 */
export function engagement(rows: readonly ProgressEntity[], now: number): number {
  if (rows.length === 0) return 0
  let latest = rows[0] as ProgressEntity
  for (const r of rows) if (r.updatedAt > latest.updatedAt) latest = r
  const idleDays = coerceAtLeast((now - latest.updatedAt) / DAY_MS, 0)
  let seen = 0
  for (const p of rows) {
    seen += p.finished ? 1 : p.durationMs > 0 ? coerceIn(p.positionMs / p.durationMs, 0, 1) : 0
  }
  let liked: number
  if (rows.some((it) => isEpisode(it))) {
    // One episode tried and never picked up again says more than nothing: it was not for them.
    liked = seen < 0.5 && idleDays > 14 ? -0.4 : Math.min(0.3 + 0.3 * seen, 1.6)
  } else if (seen >= 0.85) liked = 1
  else if (seen < 0.5 && idleDays > 10) liked = -0.4 * (1 - seen) // stopped early and left: the earlier, the clearer
  else liked = 0.2 + 0.6 * seen
  const fade = liked > 0 ? coerceAtLeast(Math.exp(-idleDays / 150), 0.2) : Math.exp(-idleDays / 365)
  return f32(liked * fade)
}

/**
 * How much of the catalog each genre takes up, counted the way watching is counted (a title with three
 * genres gives each a share): what someone would watch of each genre by picking titles blindly.
 */
export function genreBase(masks: readonly number[]): number[] {
  const base = new Array<number>(Genre.entries.length).fill(0)
  for (const m of masks) {
    const n = bitCount(m)
    if (n === 0) continue
    const share = f32(1 / f32(Math.sqrt(n)))
    for (const g of Genre.entries) if (maskHas(m, g.bit)) base[g.ordinal] = f32((base[g.ordinal] as number) + share)
  }
  let total = 0
  for (const v of base) total = f32(total + v)
  if (total > 0) for (let i = 0; i < base.length; i++) base[i] = f32((base[i] as number) / total)
  return base
}

/**
 * Taste per genre, between -1 and 1. Two things together: how much of what was liked is this genre, and
 * whether that is more or less than the catalog explains ([base], see [genreBase]). Half a catalog of
 * drama makes everyone watch drama; watching crime three times as often as the catalog offers it says
 * something about the person. Thumbs down and titles left alone ([neg]) count against a genre. With little
 * history everything stays close to 0, so a first film does not decide the whole home screen.
 */
export function genreAffinity(pos: readonly number[], neg: readonly number[], base: readonly number[] | null): number[] {
  let total = 0
  let max = -Infinity
  for (const v of pos) {
    total = f32(total + v)
    if (v > max) max = v
  }
  const top = pos.length > 0 && max > 0 ? max : 1
  const uniform = f32(1 / pos.length)
  return pos.map((p, i) => {
    const share0 = base !== null && total > 0 ? (base[i] as number) : uniform
    const expected = f32(total * share0)
    const diff = f32(p - (neg[i] as number))
    const lift = f32(Math.tanh(f32(f32(f32(diff - expected) / f32(expected + 1)) / 1.5)))
    const share = f32(diff / top)
    // Confidence grows with history: three liked titles count for half, a dozen for nearly everything.
    const sure = f32(total / f32(total + 3))
    return coerceIn(f32(f32(f32(f32(0.6) * lift) + f32(f32(0.4) * share)) * sure), -1, 1)
  })
}

/**
 * Titles that the titles someone liked point to. [lists]: per liked (or disliked: negative weight) title,
 * how much it was liked and TMDB's "people who liked this also liked" list, best match first. A title
 * named by several favourites, near the top of their lists, scores highest; the result is between -1 and 1.
 */
export function neighbours(lists: ReadonlyArray<readonly [number, readonly string[]]>): Map<string, number> {
  const score = new Map<string, number>()
  for (const [weight, keys] of lists) {
    if (keys.length === 0) continue
    keys.forEach((k, i) => {
      const step = f32(1 - f32(f32(f32(0.6) * i) / keys.length))
      score.set(k, f32((score.get(k) ?? 0) + f32(weight * step)))
    })
  }
  let max = 0
  score.forEach((v) => {
    if (Math.abs(v) > max) max = Math.abs(v)
  })
  if (!(max > 0)) return new Map()
  // A soft ceiling instead of dividing by the best: one title named by five favourites should not push
  // every title named by two down to nothing.
  const scale = Math.min(max, 2.5)
  const out = new Map<string, number>()
  score.forEach((v, k) => out.set(k, coerceIn(f32(v / scale), -1, 1)))
  return out
}

/** How alike two titles are for the purpose of not showing them side by side: shared genres, same kind. */
export function alike(genresA: number, kindA: number, genresB: number, kindB: number): number {
  const union = bitCount(maskOr(genresA, genresB))
  const jaccard = union === 0 ? 0 : f32(bitCount(maskAnd(genresA, genresB)) / union)
  return f32(f32(f32(0.8) * jaccard) + (kindA === kindB ? f32(0.2) : 0))
}

/**
 * Spreads a ranked list out: the best title first, then each time the title that scores high and differs
 * from the few just placed. Without it the top of a personal row is eight crime series in a row. [strength]
 * is how many points of score a full look-alike costs; only the best [window] candidates compete for a
 * place, so nothing weak is pulled forward just for being different.
 */
export function spread<T>(
  ranked: ReadonlyArray<readonly [T, number]>, take: number, genres: (t: T) => number, kind: (t: T) => number,
  strength: number = f32(0.7), window: number = 24, memory: number = 4,
): T[] {
  const pool = sortedByDescending(ranked, (it) => it[1])
  const out: T[] = []
  while (out.length < take && pool.length > 0) {
    const recent = out.slice(Math.max(0, out.length - memory))
    let best = 0
    let bestScore = -Infinity
    const n = Math.min(window, pool.length)
    for (let i = 0; i < n; i++) {
      const [item, score] = pool[i] as readonly [T, number]
      let penalty = -Infinity
      for (const r of recent) penalty = Math.max(penalty, alike(genres(item), kind(item), genres(r), kind(r)))
      if (recent.length === 0) penalty = 0
      const s = f32(score - f32(strength * penalty))
      if (s > bestScore) {
        bestScore = s
        best = i
      }
    }
    out.push((pool.splice(best, 1)[0] as readonly [T, number])[0])
  }
  return out
}

/**
 * The part of the week a moment falls in: weekday daytime, evening, late night, weekend daytime. [t] is
 * read on its own clock (`getHours`, `getDay`), like a `LocalDateTime`: build it with `new Date(2026, 10, 30, 10, 0)`.
 */
export function daypart(t: Date): number {
  const hour = t.getHours()
  const day = t.getDay()
  if (hour >= 22 || hour < 5) return 2
  if (hour >= 17) return 1
  if (day === 6 || day === 0) return 3
  return 0
}
export const DAYPARTS = 4

/** A rating out of ten as a score around 0: 7.5 and up clearly good, under 6 a reason to pass; unknown slightly below neutral. */
export function quality(rating: number): number {
  return rating <= 0 ? f32(-0.15) : coerceIn(f32((rating - 6.3) / 2.2), -1, 1)
}
