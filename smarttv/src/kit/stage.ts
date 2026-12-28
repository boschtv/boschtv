/**
 * The screen. The Android TV app is laid out in dp, and Android TV draws a 1080p screen at 2 pixels per
 * dp (960 × 540 dp). The web app copies those numbers as they are: CSS files use the `dp` unit
 * (`width: 118dp`, turned into pixels when the app is built) and code uses [dp]. The whole app is drawn on
 * a 1920 × 1080 stage that is scaled to the TV's real size (a 720p or 4K panel), so every screen has the
 * exact proportions of the Android app.
 *
 * On a computer the window can have any shape, and bars around a 16:9 stage look broken there: the desktop
 * app has the stage fill the window instead ([fitStage] with fill). It keeps 1920 wide and grows taller in a
 * taller window (a 16:10 MacBook), or keeps 1080 high and grows wider in a wider one, so a dp stays the
 * same size and the screens only get more room. Code that needs the stage's size asks [stageWidth] and
 * [stageHeight].
 */
import type { Rect } from './focus/search'

export const STAGE_W = 1920
export const STAGE_H = 1080
/** Stage pixels per dp. */
export const DP = 2

/** dp → stage pixels: `dp(118)` is 236. */
export function dp(n: number): number {
  return n * DP
}

/** dp → a CSS length: `px(118)` is "236px". For inline styles. */
export function px(n: number): string {
  return n * DP + 'px'
}

let scale = 1
let width = STAGE_W
let height = STAGE_H

/** How much the stage is scaled to fill the TV (1 on a 1080p screen). */
export function stageScale(): number {
  return scale
}

/** The stage's width in stage pixels: 1920, or more in a desktop window wider than 16:9. */
export function stageWidth(): number {
  return width
}

/** The stage's height in stage pixels: 1080, or more in a desktop window taller than 16:9. */
export function stageHeight(): number {
  return height
}

/**
 * Sizes [stage] to 1920 × 1080 and scales it to the window, now and whenever the window changes. [fill]
 * (the desktop app): the stage takes the window's shape instead of leaving bars around it. [area]: the
 * size of the box to fit in instead of the window (the phone's small player on top of a page).
 */
export function fitStage(stage: HTMLElement, fill = false, area?: () => { w: number; h: number }): () => void {
  const fit = () => {
    const box = area?.()
    const w = box?.w || window.innerWidth || STAGE_W
    const h = box?.h || window.innerHeight || STAGE_H
    scale = Math.min(w / STAGE_W, h / STAGE_H)
    width = fill ? Math.max(STAGE_W, Math.round(w / scale)) : STAGE_W
    height = fill ? Math.max(STAGE_H, Math.round(h / scale)) : STAGE_H
    stage.style.width = width + 'px'
    stage.style.height = height + 'px'
    // No transform at all on a 1080p TV: a scaled layer costs a TV's graphics chip for nothing.
    if (Math.abs(scale - 1) < 0.001) {
      scale = 1
      stage.style.transform = ''
    } else {
      stage.style.transformOrigin = '0 0'
      stage.style.transform = 'scale(' + scale + ')'
    }
    stage.style.left = Math.round((w - width * scale) / 2) + 'px'
    stage.style.top = Math.round((h - height * scale) / 2) + 'px'
  }
  fit()
  window.addEventListener('resize', fit)
  return () => window.removeEventListener('resize', fit)
}

/** Where [el] is, in stage pixels (what layout code should calculate with, whatever the TV's size). */
export function stageRect(el: Element): Rect {
  const r = el.getBoundingClientRect()
  const origin = stageOrigin()
  return {
    left: (r.left - origin.left) / scale,
    top: (r.top - origin.top) / scale,
    right: (r.right - origin.left) / scale,
    bottom: (r.bottom - origin.top) / scale,
  }
}

function stageOrigin(): { left: number; top: number } {
  const stage = typeof document === 'undefined' ? null : document.getElementById('stage')
  if (!stage) return { left: 0, top: 0 }
  const r = stage.getBoundingClientRect()
  return { left: r.left, top: r.top }
}
