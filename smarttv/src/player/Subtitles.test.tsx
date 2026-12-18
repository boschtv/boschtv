// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SubCue, SubtitleCues } from '../core/SubtitleCues'
import { MutableStateFlow, SharedFlow } from '../kit/flow'
import type { Cue, Engine } from './engine/Engine'
import { EDGE, OnlineSubs, SIZE, Subtitles, annotated, nearTop } from './Subtitles'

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

describe('annotated (tagged + annotated)', () => {
  it('keeps italics, bold and underline, also nested', () => {
    expect(annotated('a <i>b <b>c</b></i> <u>d</u>')).toEqual([
      { text: 'a ', italic: false, bold: false, underline: false },
      { text: 'b ', italic: true, bold: false, underline: false },
      { text: 'c', italic: true, bold: true, underline: false },
      { text: ' ', italic: false, bold: false, underline: false },
      { text: 'd', italic: false, bold: false, underline: true },
    ])
  })

  it('a tag left open runs to the end of the line', () => {
    expect(annotated('x <i>y z')).toEqual([
      { text: 'x ', italic: false, bold: false, underline: false },
      { text: 'y z', italic: true, bold: false, underline: false },
    ])
  })

  it('an empty tag styles nothing, line breaks around the text are trimmed, colours are left out', () => {
    expect(annotated('\n<i></i>ab\n')).toEqual([{ text: 'ab', italic: false, bold: false, underline: false }])
    expect(annotated('<font color="red">red</font>')).toEqual([{ text: 'red', italic: false, bold: false, underline: false }])
  })
})

describe('nearTop', () => {
  it('a line the file does not place is at the bottom', () => {
    expect(nearTop({ line: null, lineType: 'fraction', lineAnchor: 'start' })).toBe(false)
  })
  it('a fraction in the top half is near the top, unless anchored at its end', () => {
    expect(nearTop({ line: 0.1, lineType: 'fraction', lineAnchor: 'start' })).toBe(true)
    expect(nearTop({ line: 0.1, lineType: 'fraction', lineAnchor: 'end' })).toBe(false)
    expect(nearTop({ line: 0.5, lineType: 'fraction', lineAnchor: 'start' })).toBe(false)
    expect(nearTop({ line: 0.9, lineType: 'fraction', lineAnchor: 'start' })).toBe(false)
  })
  it('a line number counts from the top, a negative one from the bottom', () => {
    expect(nearTop({ line: 0, lineType: 'number', lineAnchor: 'start' })).toBe(true)
    expect(nearTop({ line: 3, lineType: 'number', lineAnchor: 'start' })).toBe(true)
    expect(nearTop({ line: -1, lineType: 'number', lineAnchor: 'start' })).toBe(false)
  })
})

describe('Subtitles', () => {
  it('uses the sizes of Subtitles.kt', () => {
    expect(SIZE).toBe(0.046)
    expect(EDGE).toBe(0.08)
  })

  it('draws the stream cues, bottom and top', () => {
    const engine = fakeEngine({ ms: 0 })
    const host = render(<Subtitles player={engine} />)
    expect(host.textContent).toBe('')
    act(() => (engine.cues.value = [{ text: 'Hello <i>there</i>', top: false }, { text: 'Sign', top: true }]))
    expect(host.querySelectorAll('[data-testid="subtitles"] > div').length).toBe(2)
    expect(host.querySelector('i')?.textContent).toBe('there')
  })

  it('an online file replaces the stream cues, with the viewer offset and the frame-rate stretch', async () => {
    vi.useFakeTimers()
    const pos = { ms: 10_000 }
    const engine = fakeEngine(pos)
    const online = new OnlineSubs(new SubtitleCues([new SubCue(9_000, 11_000, 'Line A'), new SubCue(12_000, 14_000, '<i>Line B</i>')]), 1.0, 'nl', 'k1')
    const host = render(<Subtitles player={engine} online={online} offsetMs={-2500} />)
    act(() => (engine.cues.value = [{ text: 'From the stream', top: false }]))
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60)
    })
    // 10 s on the clock, the viewer moved the lines 2.5 s earlier: the file's 12.5 s, inside Line B.
    // (each line is drawn twice: the outline under the white letters)
    expect(Array.from(host.querySelectorAll('[style*="rgba(0, 0, 0, 0.9)"]')).map((it) => it.textContent)).toEqual(['Line B'])
    expect(host.querySelector('i')?.textContent).toBe('Line B')
    pos.ms = 20_000
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60)
    })
    expect(host.textContent).toBe('')
  })

  it('stretches the file by its scale', async () => {
    vi.useFakeTimers()
    const pos = { ms: 50_000 }
    const engine = fakeEngine(pos)
    // A 25 fps release on a 23.976 fps film: scale 1.0427; the film's 50 s is the file's 47.95 s.
    const lines = new SubtitleCues([new SubCue(47_900, 48_500, 'Late')])
    const host = render(<Subtitles player={engine} online={new OnlineSubs(lines, 25 / 23.976, 'nl', 'k2')} />)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60)
    })
    expect(host.textContent).toContain('Late')
    act(() => root!.render(<Subtitles player={engine} online={new OnlineSubs(lines, 1, 'nl', 'k2')} />))
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60)
    })
    expect(host.textContent).toBe('')
  })
})
