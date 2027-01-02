/**
 * How a row of tiles moves under a finger. It always comes to rest on a whole tile: dragged slowly at the nearest
 * one, swiped one set of new tiles further (as many as fit on the screen) and never more, however hard. The
 * browser's own scrolling can't do that: it goes as far as the swipe was hard.
 */

import { startTransition, useEffect, useRef, type RefObject } from 'react'
import { useLatest } from '../kit/hooks'
import { goesBack } from './gestures'

/** Before this many pixels the finger may still be tapping. */
const SLOP = 6
/** Let go faster than this (pixels per second) is a swipe; slower, the row stops where it is. */
const SWIPE = 380
/** Dragged this much of a tile further, it goes on to the next one. */
const NEXT = 0.35
/** How firmly a row is drawn to its tile: higher is quicker. */
const PULL = 11
/** Past its ends a row gives way this much. */
const STRETCH = 0.35

/** A row as it lies there: where every tile starts (the first at 0) and ends, how much is seen, how far it goes. */
export interface RowSize {
  readonly starts: readonly number[]
  readonly ends: readonly number[]
  readonly seen: number
  readonly max: number
}

/** The first tile that brings the row to its end. */
const lastOf = (r: RowSize) => {
  const i = r.starts.findIndex((x) => x >= r.max - 1)
  return i < 0 ? Math.max(0, r.starts.length - 1) : i
}

const within = (r: RowSize, i: number) => Math.max(0, Math.min(lastOf(r), i))

/** Where the row lies with tile [i] in front. */
export const placeOf = (r: RowSize, i: number): number => Math.min(r.max, r.starts[within(r, i)] ?? 0)

/** The tile the row at [x] is nearest to. */
export function nearest(r: RowSize, x: number): number {
  let best = 0
  for (let i = 1; i <= lastOf(r); i++) if (Math.abs(placeOf(r, i) - x) < Math.abs(placeOf(r, best) - x)) best = i
  return best
}

/** One set from tile [from]: the first tile that was not whole on the screen, or going back the set before it. */
export function nextSet(r: RowSize, from: number, on: boolean): number {
  let i = from
  if (on) while (i < r.starts.length && r.ends[i]! - r.starts[from]! <= r.seen) i++
  else while (i > 0 && r.ends[from - 1]! - r.starts[i - 1]! <= r.seen) i--
  // A tile wider than the screen is a set by itself.
  return within(r, i === from ? from + (on ? 1 : -1) : i)
}

/** The tile a finger that began at tile [from] and let the row go at [x], [speed] pixels per second, ends at. */
export function landing(r: RowSize, from: number, x: number, speed: number): number {
  if (Math.abs(speed) >= SWIPE) return nextSet(r, from, speed > 0)
  const on = x > placeOf(r, from)
  let i = from
  for (;;) {
    const next = within(r, i + (on ? 1 : -1))
    const step = placeOf(r, next) - placeOf(r, i)
    if (step === 0 || (x - placeOf(r, i)) / step <= NEXT) return i
    i = next
  }
}

/**
 * The way to a tile [off] pixels away, a place for every 60th of a second: it starts at the [speed] of the finger
 * and never goes past the tile.
 */
export function glideOf(off: number, speed: number): number[] {
  const far = Math.abs(off)
  // Only towards the tile: a finger that went the other way starts from rest.
  const v = Math.max(0, -Math.sign(off) * speed)
  const pull = Math.max(PULL, Math.min(PULL * 2, v / far))
  const b = pull * far - Math.min(v, pull * far)
  const way = [off]
  for (let t = 1 / 60; t < 2; t += 1 / 60) {
    const left = (far + b * t) * Math.exp(-pull * t)
    if (left <= 0.5) break
    way.push(Math.sign(off) * left)
  }
  way.push(0)
  return way
}

const shift = (x: number) => `translate3d(${-x}px, 0, 0)`

/**
 * The finger on the row [view], whose first child holds the tiles and is what moves. [onTouched]: a finger came
 * on it (more than once): time to make the tiles that are not there yet.
 */
export function useRowSwipe(view: RefObject<HTMLElement>, onTouched: () => void, /** The tile it lies at first. */ start: number = 0): void {
  const touched = useLatest(onTouched)
  const once = useRef(false)
  useEffect(() => {
    const el = view.current
    const track = el?.firstElementChild
    if (!el || !(track instanceof HTMLElement)) return
    let size: RowSize = { starts: [], ends: [], seen: 0, max: 0 }
    let x = 0
    let target = 0
    let glide: Animation | null = null
    let finger: { id: number; x0: number; y0: number; at: number; from: number; caught: boolean; drags: boolean; log: Array<[at: number, x: number]> } | null = null
    /** Until then a tap opens nothing: it was the end of a swipe. */
    let quiet = 0
    let wheel: ReturnType<typeof setTimeout> | undefined

    const measure = () => {
      const tiles = [...track.children] as HTMLElement[]
      const first = tiles[0]?.offsetLeft ?? 0
      const starts = tiles.map((it) => it.offsetLeft - first)
      size = {
        starts,
        ends: tiles.map((it, i) => starts[i]! + it.offsetWidth),
        // Between the row's edges.
        seen: el.clientWidth - first,
        max: Math.max(0, track.offsetWidth - el.clientWidth),
      }
    }
    const put = (to: number) => {
      x = to
      track.style.transform = shift(to)
    }
    /** Stops a glide where it is on the screen. */
    const stop = () => {
      if (glide === null) return
      const at = -new DOMMatrix(getComputedStyle(track).transform).m41
      glide.cancel()
      glide = null
      put(at)
    }
    /** The pictures of the next two sets, before they are on the screen. */
    const ahead = () => {
      const end = nextSet(size, nextSet(size, target, true), true) + (nextSet(size, 0, true) || 1)
      for (let i = target; i <= end; i++) for (const img of track.children[i]?.querySelectorAll('img') ?? []) img.loading = 'eager'
    }
    /** The browser plays the whole glide by itself, so however busy the app is, it goes on. */
    const go = (tile: number, speed: number) => {
      stop()
      target = within(size, tile)
      const to = placeOf(size, target)
      const off = x - to
      put(to)
      ahead()
      if (Math.abs(off) < 0.5 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
      const way = glideOf(off, speed)
      const mine = track.animate(way.map((it) => ({ transform: shift(to + it) })), { duration: ((way.length - 1) * 1000) / 60 })
      glide = mine
      mine.onfinish = () => {
        if (glide === mine) glide = null
      }
    }

    const down = (e: PointerEvent) => {
      if (finger !== null || !e.isPrimary || e.button !== 0) return
      quiet = 0
      if (goesBack(e.clientX)) return
      measure()
      startTransition(() => touched.current())
      // It goes nowhere: all its tiles are on the screen. One with more to come has a row of them already.
      if (size.max === 0) return
      track.style.willChange = 'transform'
      const caught = glide !== null
      // Caught while it glides: the next swipe goes on from where this one was going.
      const from = caught ? target : nearest(size, x)
      stop()
      // A tap then only stops it, but not when it was as good as there.
      if (caught && Math.abs(x - placeOf(size, target)) > 10) quiet = Infinity
      finger = { id: e.pointerId, x0: e.clientX, y0: e.clientY, at: x, from, caught, drags: false, log: [[e.timeStamp, e.clientX]] }
      if (!caught) target = from
      ahead()
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', lift)
      window.addEventListener('pointercancel', lift)
    }
    const move = (e: PointerEvent) => {
      if (finger === null || e.pointerId !== finger.id) return
      const dx = e.clientX - finger.x0
      if (!finger.drags) {
        if (Math.abs(dx) < SLOP || Math.abs(dx) < Math.abs(e.clientY - finger.y0)) return
        finger.drags = true
        quiet = Infinity
        // From here, so it does not jump.
        finger.x0 = e.clientX
        track.dataset.drags = ''
      }
      finger.log.push([e.timeStamp, e.clientX])
      while (finger.log.length > 2 && e.timeStamp - finger.log[0]![0] > 90) finger.log.shift()
      const to = finger.at - (e.clientX - finger.x0)
      put(to < 0 ? to * STRETCH : to > size.max ? size.max + (to - size.max) * STRETCH : to)
    }
    const lift = (e: PointerEvent) => {
      if (finger === null || e.pointerId !== finger.id) return
      const f = finger
      leave()
      if (quiet > 0) quiet = e.timeStamp + 350
      if (!f.drags) {
        if (f.caught) go(nearest(size, x), 0)
        return
      }
      const [t0, x0] = f.log[0]!
      const [t1, x1] = f.log[f.log.length - 1]!
      // A finger that rested before it let go, or that the page took over to scroll, has no speed.
      const rested = e.type === 'pointercancel' || e.timeStamp - t1 > 70 || t1 === t0
      const speed = rested ? 0 : (-(x1 - x0) / (t1 - t0)) * 1000
      go(landing(size, f.from, x, speed), speed)
    }
    const leave = () => {
      finger = null
      delete track.dataset.drags
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', lift)
      window.removeEventListener('pointercancel', lift)
    }
    const click = (e: MouseEvent) => {
      if (e.timeStamp >= quiet) return
      quiet = 0
      e.preventDefault()
      e.stopPropagation()
    }

    /** What the browser brings into view by itself (a screen reader): the row moves there, on a whole tile. */
    const scrolled = () => {
      const by = el.scrollLeft
      if (by === 0) return
      el.scrollLeft = 0
      startTransition(() => touched.current())
      measure()
      stop()
      put(Math.max(0, Math.min(size.max, x + by)))
      go(nearest(size, x), 0)
    }
    /** A tile reached with a keyboard that is not whole on the screen. */
    const focused = (e: FocusEvent) => {
      if (!(e.target instanceof HTMLElement) || !e.target.matches(':focus-visible')) return
      startTransition(() => touched.current())
      const i = [...track.children].findIndex((it) => it.contains(e.target as Node))
      measure()
      if (i < 0 || (size.starts[i]! >= x - 1 && size.ends[i]! <= x + size.seen)) return
      go(i, 0)
    }
    /** Two fingers on a tablet's trackpad. */
    const wheeled = (e: WheelEvent) => {
      if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return
      e.preventDefault()
      stop()
      measure()
      startTransition(() => touched.current())
      put(Math.max(0, Math.min(size.max, x + e.deltaX)))
      clearTimeout(wheel)
      wheel = setTimeout(() => go(nearest(size, x), 0), 120)
    }

    // A mouse would take the picture along instead.
    const picked = (e: Event) => e.preventDefault()

    let width = 0
    const resized = new ResizeObserver(() => {
      // Not on the screen now (another tab): it stays as it was.
      if (el.clientWidth === 0) return
      const turned = width !== 0 && width !== el.clientWidth
      const opens = width === 0 && start > 0
      const front = opens ? start : nearest(size, x)
      width = el.clientWidth
      measure()
      if (!opens && !turned && x <= size.max) return
      if (finger !== null && !turned) return
      stop()
      if (finger !== null) leave()
      target = within(size, front)
      put(placeOf(size, target))
    })
    resized.observe(el)
    resized.observe(track)
    // On the screen for the first time: the first swipe finds its pictures there too.
    const shown = new IntersectionObserver((entries) => {
      if (once.current || !entries.some((it) => it.isIntersecting)) return
      once.current = true
      shown.disconnect()
      measure()
      ahead()
    })
    shown.observe(el)

    el.addEventListener('pointerdown', down)
    el.addEventListener('click', click, true)
    el.addEventListener('dragstart', picked)
    el.addEventListener('scroll', scrolled)
    el.addEventListener('focusin', focused)
    el.addEventListener('wheel', wheeled, { passive: false })
    return () => {
      leave()
      glide?.cancel()
      clearTimeout(wheel)
      resized.disconnect()
      shown.disconnect()
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('click', click, true)
      el.removeEventListener('dragstart', picked)
      el.removeEventListener('scroll', scrolled)
      el.removeEventListener('focusin', focused)
      el.removeEventListener('wheel', wheeled)
    }
  }, [view, touched])
}
