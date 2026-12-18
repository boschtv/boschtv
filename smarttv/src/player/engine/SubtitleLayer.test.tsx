// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MutableStateFlow, SharedFlow } from '../../kit/flow'
import type { Cue, Engine } from './Engine'
import { SubtitleLayer } from './SubtitleLayer'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function fakeEngine(position: { ms: number }) {
  const cues = new MutableStateFlow<Cue[]>([])
  return { cues, renderedFirstFrame: new SharedFlow<void>(), get currentPosition() { return position.ms } } as unknown as Engine & { cues: MutableStateFlow<Cue[]> }
}

let root: ReturnType<typeof createRoot> | null = null
afterEach(() => {
  act(() => root?.unmount())
  root = null
  vi.useRealTimers()
})

function render(el: JSX.Element): HTMLElement {
  const host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  act(() => root!.render(el))
  return host
}

describe('SubtitleLayer', () => {
  it('draws the stream cues at the bottom and the top, with outline, shadow and styles', () => {
    const engine = fakeEngine({ ms: 0 })
    const host = render(<SubtitleLayer engine={engine} />)
    expect(host.textContent).toBe('')
    act(() => (engine.cues.value = [{ text: 'Hello <i>there</i>', top: false }, { text: 'Sign', top: true }]))
    const fills = host.querySelectorAll('[style*="rgba(0, 0, 0, 0.9)"]')
    expect(Array.from(fills).map((f) => f.textContent)).toEqual(['Sign', 'Hello there'])
    expect(host.querySelector('i')?.textContent).toBe('there')
    // 4.6% of 1080: letters of about 50 pixels, lines 1.2 of that.
    const line = fills[1]!.parentElement as HTMLElement
    expect(line.style.fontSize).toBe('49.7px')
    expect(line.style.lineHeight).toBe('59.6px')
    // Room around the letters: a quarter letter, plus the half of the font's height (1.3) that the
    // lineHeight (1.2) cuts off, which Compose keeps; 0.4 letter at the sides.
    expect(line.style.padding).toBe('14.9px 19.9px')
    // The outline is 5.5% of the letter (2.7 px): a round ring of black copies around the letters.
    const outline = host.querySelector('[aria-hidden]') as HTMLElement
    // 16 copies on a circle of 0.8 x 1.37 px (see ring()).
    expect(outline.style.textShadow.split('rgb(0, 0, 0)').length - 1).toBe(16)
    expect(outline.style.textShadow).toContain('1.09px 0px')
  })

  it('shows downloaded lines for the position, with the viewer offset and the frame-rate stretch', async () => {
    vi.useFakeTimers()
    const pos = { ms: 10_000 }
    const engine = fakeEngine(pos)
    const lines = [{ startMs: 9000, endMs: 11000, text: 'Line A' }, { startMs: 12000, endMs: 14000, text: 'Line B' }]
    const at = vi.fn((p: number, offset = 0, scale = 1) => {
      const t = (p - offset) / scale
      return lines.filter((c) => c.startMs <= t && t < c.endMs)
    })
    const host = render(<SubtitleLayer engine={engine} online={{ cues: { at }, scale: 1, language: 'nl' }} offsetMs={-2500} />)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60)
    })
    expect(at).toHaveBeenCalledWith(10_000, -2500, 1)
    expect(host.textContent).toContain('Line B')
    pos.ms = 20_000
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60)
    })
    expect(host.textContent).toBe('')
  })
})
