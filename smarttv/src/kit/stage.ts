/**
 * The screen. The Android TV app is laid out in dp, and Android TV draws a 1080p screen at 2 pixels per
 * dp (960 × 540 dp). The web app copies those numbers as they are: CSS files use the `dp` unit
 * (`width: 118dp`, turned into pixels when the app is built) and code uses [dp]. The whole app is drawn on
 * a 1920 × 1080 stage that is scaled to the TV's real size (a 720p or 4K panel), so every screen has the
 * exact proportions of the Android app.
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

/** How much the stage is scaled to fill the TV (1 on a 1080p screen). */
export function stageScale(): number {
  return scale
}

/** Sizes [stage] to 1920 × 1080 and scales it to the window, now and whenever the window changes. */
export function fitStage(stage: HTMLElement): () => void {
  const fit = () => {
    const w = window.innerWidth || STAGE_W
    const h = window.innerHeight || STAGE_H
    scale = Math.min(w / STAGE_W, h / STAGE_H)
    stage.style.width = STAGE_W + 'px'
    stage.style.height = STAGE_H + 'px'
    // No transform at all on a 1080p TV: a scaled layer costs a TV's graphics chip for nothing.
    if (Math.abs(scale - 1) < 0.001) {
      scale = 1
      stage.style.transform = ''
    } else {
      stage.style.transformOrigin = '0 0'
      stage.style.transform = 'scale(' + scale + ')'
    }
    stage.style.left = Math.round((w - STAGE_W * scale) / 2) + 'px'
    stage.style.top = Math.round((h - STAGE_H * scale) / 2) + 'px'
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
