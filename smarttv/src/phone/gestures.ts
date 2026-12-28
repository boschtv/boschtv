/**
 * The gestures every phone app has, on the whole app: a swipe in from the left edge goes back (the page moves
 * with the finger), a sheet is pulled down to close it, and the player is pulled down (full screen to small,
 * small to closed) or up (small to full screen). They end in the same Back and the same buttons as a tap.
 */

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

  const start = (e: TouchEvent) => {
    drags = []
    on = null
    if (e.touches.length !== 1 || !(e.target instanceof Element)) return
    x = e.touches[0]!.clientX
    y = e.touches[0]!.clientY
    last = speed = 0
    lastAt = e.timeStamp
    drags = dragsFrom(e.target, x)
  }
  const move = (e: TouchEvent) => {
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
      if (go) drag.done()
      // What closed is gone by now; what stays (the player, or a page that did not close) stands right again.
      setTimeout(() => {
        el.style.transition = ''
        el.style.transform = ''
      }, go ? 60 : 0)
    }, SETTLE_MS)
  }
  const end = (e: TouchEvent) => {
    // Held still before letting go is no flick.
    if (e.timeStamp - lastAt > 80) speed = 0
    stop(true)
  }
  const cancel = () => stop(false)
  document.addEventListener('touchstart', start, { passive: true })
  document.addEventListener('touchmove', move, { passive: false })
  document.addEventListener('touchend', end)
  document.addEventListener('touchcancel', cancel)
  return () => {
    document.removeEventListener('touchstart', start)
    document.removeEventListener('touchmove', move)
    document.removeEventListener('touchend', end)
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
    // A sheet or a player closes first, as with the phone's Back: the page under it stays where it is.
    const page = document.querySelector('[data-sheet]') === null && player === null ? pages[pages.length - 1] ?? null : null
    if (page !== null || sheet !== null || player !== null) {
      list.push({ el: page, along: right, place: (d) => `translateX(${d}px)`, enough: page ? w * 0.35 : 60, out: w, done: () => window.history.back() })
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
