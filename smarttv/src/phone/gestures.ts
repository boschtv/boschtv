/**
 * The gestures every phone app has, on the whole app: a swipe in from the left edge goes back (the page moves
 * with the finger), a sheet is pulled down to close it, and the player is pulled down (full screen to small,
 * small to closed) or up (small to full screen). They end in the same Back and the same buttons as a tap.
 */

import { FILM_DRAGS, followFilm } from './underFilm'

/** A swipe that starts this close to the left edge goes back. */
const EDGE = 28
/** Before this the finger may still be tapping. */
const SLOP = 8
/** Let go faster than this (pixels per ms), a short swipe counts too. */
const FLICK = 0.45
const SETTLE_MS = 200

interface Drag {
  /** What moves with the finger, if anything. */
  readonly el: HTMLElement | null
  /** How far along the gesture the finger is, from how far it moved right and down. */
  readonly along: (dx: number, dy: number) => number
  /** Where [el] is when the finger is [d] along. */
  readonly place: (d: number) => string
  /** From here on, letting go does it. */
  readonly enough: number
  /** How far [el] goes when it is done. */
  readonly out: number
  readonly done: () => void
}

/** A second tap at the left or right side of the player: back (false) or on (true). */
export const SKIPPED = 'phone-skipped'

/** Two fingers moved apart (true) or together (false) on the player that fills the screen. */
export const PINCHED = 'phone-pinched'

/** What the areas that can be dragged tell ([dragArea]), while the gestures are on. */
let dragging: { move: (e: TouchEvent) => void; end: (e: TouchEvent) => void } | null = null
/** One area may lie in another: an event counts once. */
let counted: TouchEvent | null = null
const areaMoved = (e: TouchEvent) => {
  if (e !== counted) dragging?.move((counted = e))
}
const areaLeft = (e: TouchEvent) => {
  if (e !== counted) dragging?.end((counted = e))
}

/**
 * [el] can be dragged (a sheet, the player, a page to go back from); returns what ends that. Only on these does the
 * phone ask the page before it scrolls: everywhere else a scroll starts at once, however busy the page is.
 */
export function dragArea(el: HTMLElement): () => void {
  el.addEventListener('touchmove', areaMoved, { passive: false })
  el.addEventListener('touchend', areaLeft, { passive: false })
  return () => {
    el.removeEventListener('touchmove', areaMoved)
    el.removeEventListener('touchend', areaLeft)
  }
}

/** A finger that comes down at [x] may be on its way back: nothing else there moves with it. */
export const goesBack = (x: number): boolean =>
  x <= EDGE && document.querySelector('[data-page], [data-sheet], .phone-player:not([hidden])') !== null

/** Starts listening; returns what stops it. */
export function phoneGestures(): () => void {
  let drags: Drag[] = []
  let on: Drag | null = null
  let x = 0
  let y = 0
  let at = 0
  let last = 0
  let lastAt = 0
  let speed = 0

  // Two fingers on the player: apart fills the screen, together shows the whole film again.
  let pinch = 0
  const apart = (e: TouchEvent) => Math.hypot(e.touches[0]!.clientX - e.touches[1]!.clientX, e.touches[0]!.clientY - e.touches[1]!.clientY)

  const start = (e: TouchEvent) => {
    if (on !== null) stop(false)
    drags = []
    on = null
    const big = e.target instanceof Element && e.target.closest('.phone-player-big') !== null && e.target.closest('[data-panel-open]') === null
    pinch = e.touches.length === 2 && big ? apart(e) : 0
    if (e.touches.length !== 1 || !(e.target instanceof Element)) return
    x = e.touches[0]!.clientX
    y = e.touches[0]!.clientY
    last = speed = 0
    lastAt = e.timeStamp
    drags = dragsFrom(e.target, x)
    if (drags.length > 0) holdOn(e.target)
  }
  // What the finger is on may go while it is there (the spinner, once the film plays). Its touches then reach only
  // that: without this the film stayed where it was halfway.
  let held: Element | null = null
  const holdOn = (el: Element | null) => {
    held?.removeEventListener('touchmove', areaMoved as EventListener)
    held?.removeEventListener('touchend', areaLeft as EventListener)
    held?.removeEventListener('touchcancel', cancel)
    held = el
    el?.addEventListener('touchmove', areaMoved as EventListener, { passive: false })
    el?.addEventListener('touchend', areaLeft as EventListener, { passive: false })
    el?.addEventListener('touchcancel', cancel)
  }
  const move = (e: TouchEvent) => {
    if (pinch > 0 && e.touches.length === 2) {
      if (e.cancelable) e.preventDefault()
      const by = apart(e) / pinch
      if (by > 1.15 || by < 0.87) {
        pinch = 0
        window.dispatchEvent(new CustomEvent<boolean>(PINCHED, { detail: by > 1 }))
      }
      return
    }
    if (drags.length === 0) return
    if (e.touches.length !== 1) return stop(false)
    const dx = e.touches[0]!.clientX - x
    const dy = e.touches[0]!.clientY - y
    if (on === null) {
      const far = Math.max(Math.abs(dx), Math.abs(dy))
      if (far < 1) return
      const mine = drags.find((it) => it.along(dx, dy) > 0.8 * far)
      // The other way: a scroll, not a gesture of ours.
      if (mine === undefined) {
        if (far >= SLOP) drags = []
        return
      }
      // At once: a browser that has begun to scroll does not stop for this any more.
      if (e.cancelable) e.preventDefault()
      if (far < SLOP) return
      on = mine
      if (on.el) on.el.style.transition = 'none'
      if (on.el?.classList.contains('phone-player')) {
        document.body.setAttribute(FILM_DRAGS, '')
        followFilm()
      }
    }
    if (e.cancelable) e.preventDefault()
    at = Math.max(0, on.along(dx, dy))
    const ms = e.timeStamp - lastAt
    if (ms > 0) speed = 0.6 * ((at - last) / ms) + 0.4 * speed
    last = at
    lastAt = e.timeStamp
    if (on.el) on.el.style.transform = on.place(at)
  }
  const stop = (may: boolean) => {
    const drag = on
    drags = []
    on = null
    if (drag === null) return
    const go = may && (at > drag.enough || (speed > FLICK && at > 24))
    const el = drag.el
    if (el === null) {
      if (go) drag.done()
      return
    }
    el.style.transition = `transform ${SETTLE_MS}ms cubic-bezier(0.2, 0.8, 0.2, 1)`
    el.style.transform = drag.place(go ? drag.out : 0)
    setTimeout(() => {
      // Slid out by the finger: the page does not slide out once more (Shell).
      if (go && el.dataset.page !== undefined) el.setAttribute('data-out', '')
      if (go) drag.done()
      // What closed is gone by now; what stays (the player, or a page that did not close) stands right again.
      setTimeout(() => {
        el.style.transition = ''
        el.style.transform = ''
        if (el.dataset.page !== undefined) el.removeAttribute('data-out')
        // Not when a finger has it again already.
        if (on === null || on.el !== el) document.body.removeAttribute(FILM_DRAGS)
      }, go ? 60 : 0)
    }, SETTLE_MS)
  }
  // Tapped twice (or more) at a side of the player: back or on, a little further with every tap.
  let tapped: { at: number; on: boolean; skips: boolean } | null = null
  const tap = (e: TouchEvent) => {
    const t = e.changedTouches[0]
    const target = e.target instanceof Element ? e.target : null
    const player = target?.closest('.phone-player')
    if (!t || !player || !target || e.touches.length > 0 || Math.hypot(t.clientX - x, t.clientY - y) > SLOP || target.closest('button, input, [data-panel-open]')) {
      tapped = null
      return
    }
    const small = player.classList.contains('phone-player-small')
    // Drawn a quarter turn, the film's left is the top of the phone.
    const place = player.classList.contains('phone-player-turned') ? t.clientY / window.innerHeight : t.clientX / window.innerWidth
    if (place > 0.38 && place < 0.62) {
      tapped = null
      return
    }
    const forward = place > 0.5
    const again = tapped !== null && tapped.on === forward && e.timeStamp - tapped.at < (tapped.skips ? 700 : 300)
    tapped = { at: e.timeStamp, on: forward, skips: again }
    if (!again) return
    // Not also a tap that shows or hides the controls.
    if (e.cancelable) e.preventDefault()
    window.dispatchEvent(new CustomEvent<{ forward: boolean; small: boolean }>(SKIPPED, { detail: { forward, small } }))
  }
  const end = (e: TouchEvent) => {
    if (on === null) tap(e)
    else tapped = null
    // Held still before letting go is no flick.
    if (e.timeStamp - lastAt > 80) speed = 0
    stop(true)
  }
  const cancel = () => stop(false)
  document.addEventListener('touchstart', start, { passive: true })
  dragging = { move, end }
  document.addEventListener('touchcancel', cancel)
  return () => {
    holdOn(null)
    document.removeEventListener('touchstart', start)
    dragging = null
    document.removeEventListener('touchcancel', cancel)
  }
}

const right = (dx: number) => dx
const down = (_dx: number, dy: number) => dy

function dragsFrom(target: Element, x: number): Drag[] {
  const w = window.innerWidth
  const h = window.innerHeight
  const list: Drag[] = []
  const sheet = target.closest<HTMLElement>('[data-sheet]')
  const player = document.querySelector<HTMLElement>('.phone-player:not([hidden])')
  if (x <= EDGE) {
    const pages = document.querySelectorAll<HTMLElement>('[data-page]')
    const top = pages[pages.length - 1] ?? null
    const button = top?.querySelector<HTMLElement>('[data-back]') ?? null
    // A sheet or a player closes first, as with the phone's Back: the page under it stays where it is. Except under a
    // small player, for a finger on the page itself: that does what the page's own back button does.
    const own = player !== null && player.classList.contains('phone-player-small') && button !== null && top!.contains(target)
    const page = document.querySelector('[data-sheet]') === null && (player === null || own) ? top : null
    if (page !== null || sheet !== null || player !== null) {
      list.push({ el: page, along: right, place: (d) => `translateX(${d}px)`, enough: page ? w * 0.35 : 60, out: w, done: () => (page !== null && own ? button!.click() : window.history.back()) })
    }
  }
  if (sheet !== null) {
    if (sheet.scrollTop <= 0) {
      list.push({
        el: sheet, along: down, place: (d) => `translateY(${d}px)`, enough: Math.min(140, sheet.offsetHeight * 0.35), out: sheet.offsetHeight,
        done: () => sheet.parentElement?.click(),
      })
    }
    return list
  }
  // A panel over the player scrolls by itself, and the bar to drag takes the finger itself.
  if (player === null || !player.contains(target) || target.closest('[data-panel-open], input') !== null) return list
  const press = (id: string) => () => player.querySelector<HTMLElement>(`[data-testid="${id}"]`)?.click()
  if (player.classList.contains('phone-player-small')) {
    list.push({ el: player, along: down, place: (d) => `translateY(${d}px)`, enough: 110, out: h, done: press('phone-close') })
    list.push({ el: null, along: (_dx, dy) => -dy, place: () => '', enough: 50, out: 0, done: press('phone-big') })
  } else if (player.classList.contains('phone-player-turned')) {
    // Drawn a quarter turn: down for who watches is left on the phone.
    list.push({ el: player, along: (dx) => -dx, place: (d) => `translateX(${-d * 0.6}px)`, enough: 90, out: 150, done: press('phone-small') })
  } else {
    list.push({ el: player, along: down, place: (d) => `translateY(${d * 0.6}px)`, enough: 90, out: 150, done: press('phone-small') })
  }
  return list
}
