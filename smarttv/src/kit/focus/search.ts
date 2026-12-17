/**
 * Which tile the remote lands on when an arrow is pressed. This is the same rule Android and Jetpack
 * Compose use (FocusFinder / TwoDimensionalFocusSearch), copied so the web app moves exactly like the
 * Android TV app: candidates must lie in the pressed direction, a candidate in the "beam" of the current
 * tile beats one outside it, and otherwise the nearest wins with distance along the pressed axis
 * weighing 13 times heavier than distance across it.
 */

export interface Rect {
  left: number
  top: number
  right: number
  bottom: number
}

export type Direction = 'left' | 'right' | 'up' | 'down'

const width = (r: Rect) => r.right - r.left
const height = (r: Rect) => r.bottom - r.top

function translate(r: Rect, dx: number, dy: number): Rect {
  return { left: r.left + dx, top: r.top + dy, right: r.right + dx, bottom: r.bottom + dy }
}

/** Is [c] at least partly in direction [d] from [f]? */
function isCandidate(c: Rect, f: Rect, d: Direction): boolean {
  switch (d) {
    case 'left':
      return (f.right > c.right || f.left >= c.right) && f.left > c.left
    case 'right':
      return (f.left < c.left || f.right <= c.left) && f.right < c.right
    case 'up':
      return (f.bottom > c.bottom || f.top >= c.bottom) && f.top > c.top
    case 'down':
      return (f.top < c.top || f.bottom <= c.top) && f.bottom < c.bottom
  }
}

/** From the edge of the source to the near edge of the candidate, along the pressed axis. */
function majorAxisDistance(c: Rect, f: Rect, d: Direction): number {
  let v: number
  switch (d) {
    case 'left':
      v = f.left - c.right
      break
    case 'right':
      v = c.left - f.right
      break
    case 'up':
      v = f.top - c.bottom
      break
    case 'down':
      v = c.top - f.bottom
      break
  }
  return Math.max(0, v)
}

/** From the edge of the source to the far edge of the candidate, along the pressed axis. */
function majorAxisDistanceToFarEdge(c: Rect, f: Rect, d: Direction): number {
  let v: number
  switch (d) {
    case 'left':
      v = f.left - c.left
      break
    case 'right':
      v = c.right - f.right
      break
    case 'up':
      v = f.top - c.top
      break
    case 'down':
      v = c.bottom - f.bottom
      break
  }
  return Math.max(1, v)
}

/** Between the centres, across the pressed axis. */
function minorAxisDistance(c: Rect, f: Rect, d: Direction): number {
  if (d === 'left' || d === 'right') return f.top + height(f) / 2 - (c.top + height(c) / 2)
  return f.left + width(f) / 2 - (c.left + width(c) / 2)
}

function inSourceBeam(r: Rect, source: Rect, d: Direction): boolean {
  if (d === 'left' || d === 'right') return r.bottom > source.top && r.top < source.bottom
  return r.right > source.left && r.left < source.right
}

function isInDirectionOfSearch(r: Rect, source: Rect, d: Direction): boolean {
  switch (d) {
    case 'left':
      return source.left >= r.right
    case 'right':
      return source.right <= r.left
    case 'up':
      return source.top >= r.bottom
    case 'down':
      return source.bottom <= r.top
  }
}

/** [r1] beats [r2] by being the only one of the two in the beam of [source]. */
function beamBeats(source: Rect, r1: Rect, r2: Rect, d: Direction): boolean {
  if (inSourceBeam(r2, source, d) || !inSourceBeam(r1, source, d)) return false
  // r1 is in the beam and r2 is not. If r2 is not strictly in the direction either, r1 wins.
  if (!isInDirectionOfSearch(r2, source, d)) return true
  // Sideways, being in the beam always wins.
  if (d === 'left' || d === 'right') return true
  // Up and down, the beam wins only while r2 is not completely closer.
  return majorAxisDistance(r1, source, d) < majorAxisDistanceToFarEdge(r2, source, d)
}

function weightedDistance(c: Rect, f: Rect, d: Direction): number {
  const major = Math.trunc(Math.abs(majorAxisDistance(c, f, d)))
  const minor = Math.trunc(Math.abs(minorAxisDistance(c, f, d)))
  return 13 * major * major + minor * minor
}

export function isBetterCandidate(proposed: Rect, current: Rect, focused: Rect, d: Direction): boolean {
  if (!isCandidate(proposed, focused, d)) return false
  if (!isCandidate(current, focused, d)) return true
  if (beamBeats(focused, proposed, current, d)) return true
  if (beamBeats(focused, current, proposed, d)) return false
  return weightedDistance(proposed, focused, d) < weightedDistance(current, focused, d)
}

/** The best of [items] to move to from [focused] in direction [d], or null when none lies that way. */
export function findBestCandidate<T>(items: readonly T[], rectOf: (item: T) => Rect | null, focused: Rect, d: Direction): T | null {
  // An impossible rectangle to start from: anything real is better.
  let best: Rect
  switch (d) {
    case 'left':
      best = translate(focused, width(focused) + 1, 0)
      break
    case 'right':
      best = translate(focused, -(width(focused) + 1), 0)
      break
    case 'up':
      best = translate(focused, 0, height(focused) + 1)
      break
    case 'down':
      best = translate(focused, 0, -(height(focused) + 1))
      break
  }
  let result: T | null = null
  for (const item of items) {
    const r = rectOf(item)
    if (!r) continue
    if (isBetterCandidate(r, best, focused, d)) {
      best = r
      result = item
    }
  }
  return result
}
