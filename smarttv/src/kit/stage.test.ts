// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { DP, STAGE_H, STAGE_W, dp, fitStage, px, stageHeight, stageRect, stageScale, stageWidth } from './stage'

function resizeTo(w: number, h: number) {
  Object.defineProperty(window, 'innerWidth', { value: w, configurable: true })
  Object.defineProperty(window, 'innerHeight', { value: h, configurable: true })
}

describe('dp and px', () => {
  it('draws 2 stage pixels per dp', () => {
    expect(DP).toBe(2)
    expect(dp(118)).toBe(236)
    expect(px(118)).toBe('236px')
    expect(dp(0.5)).toBe(1)
    expect(dp(0)).toBe(0)
  })

  it('the stage is 960 x 540 dp', () => {
    expect(STAGE_W / DP).toBe(960)
    expect(STAGE_H / DP).toBe(540)
  })
})

describe('fitStage', () => {
  let stage: HTMLElement
  let stop: () => void
  beforeEach(() => {
    document.body.innerHTML = '<div id="stage"></div>'
    stage = document.getElementById('stage')!
  })
  afterEach(() => stop?.())

  it('on a 1080p screen: no transform, scale 1', () => {
    resizeTo(1920, 1080)
    stop = fitStage(stage)
    expect(stageScale()).toBe(1)
    expect(stage.style.transform).toBe('')
    expect(stage.style.width).toBe('1920px')
    expect(stage.style.height).toBe('1080px')
    expect(stage.style.left).toBe('0px')
    expect(stage.style.top).toBe('0px')
  })

  it('on a 4K screen: scale 2', () => {
    resizeTo(3840, 2160)
    stop = fitStage(stage)
    expect(stageScale()).toBe(2)
    expect(stage.style.transform).toBe('scale(2)')
    expect(stage.style.transformOrigin).toBe('0px 0px')
  })

  it('on a 720p screen: scale 2/3', () => {
    resizeTo(1280, 720)
    stop = fitStage(stage)
    expect(stageScale()).toBeCloseTo(2 / 3, 5)
    expect(stage.style.left).toBe('0px')
  })

  it('centres the stage on a window of another shape (letterbox)', () => {
    resizeTo(1920, 1200)
    stop = fitStage(stage)
    expect(stageScale()).toBe(1)
    expect(stage.style.top).toBe('60px')
    resizeTo(2000, 1080)
    window.dispatchEvent(new Event('resize'))
    expect(stage.style.left).toBe('40px')
  })

  it('fill (a computer): the stage takes the window\'s shape, a dp keeps its size', () => {
    // A 16:10 MacBook: as wide as ever, taller.
    resizeTo(1440, 900)
    stop = fitStage(stage, true)
    expect(stageScale()).toBe(0.75)
    expect([stageWidth(), stageHeight()]).toEqual([1920, 1200])
    expect([stage.style.width, stage.style.height, stage.style.left, stage.style.top]).toEqual(['1920px', '1200px', '0px', '0px'])
    // A wide screen: as tall as ever, wider.
    resizeTo(2560, 1080)
    window.dispatchEvent(new Event('resize'))
    expect(stageScale()).toBe(1)
    expect([stageWidth(), stageHeight()]).toEqual([2560, 1080])
    stop()
    // A TV: always 16:9.
    resizeTo(1440, 900)
    stop = fitStage(stage)
    expect([stageWidth(), stageHeight()]).toEqual([1920, 1080])
  })

  it('follows window resizes and stops after the returned function', () => {
    resizeTo(1920, 1080)
    stop = fitStage(stage)
    resizeTo(960, 540)
    window.dispatchEvent(new Event('resize'))
    expect(stageScale()).toBe(0.5)
    stop()
    resizeTo(1920, 1080)
    window.dispatchEvent(new Event('resize'))
    expect(stageScale()).toBe(0.5)
  })

  it('drops the transform again when it is back on 1080p', () => {
    resizeTo(960, 540)
    stop = fitStage(stage)
    expect(stage.style.transform).toBe('scale(0.5)')
    resizeTo(1920, 1080)
    window.dispatchEvent(new Event('resize'))
    expect(stage.style.transform).toBe('')
  })
})

describe('stageRect', () => {
  it('turns screen pixels into stage pixels', () => {
    document.body.innerHTML = '<div id="stage"></div><div id="x"></div>'
    const stage = document.getElementById('stage')!
    const el = document.getElementById('x')!
    resizeTo(960, 540)
    const stop = fitStage(stage)
    const box = (left: number, top: number, w: number, h: number) => ({ left, top, right: left + w, bottom: top + h, width: w, height: h, x: left, y: top, toJSON() {} })
    vi.spyOn(stage, 'getBoundingClientRect').mockReturnValue(box(10, 20, 960, 540) as DOMRect)
    vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(box(110, 120, 50, 25) as DOMRect)
    // scale 0.5: (110 - 10) / 0.5 = 200
    expect(stageRect(el)).toEqual({ left: 200, top: 200, right: 300, bottom: 250 })
    stop()
  })
})
