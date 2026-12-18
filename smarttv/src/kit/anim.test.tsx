// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AnimatedVisibility, Crossfade } from './anim'

let host: HTMLElement
let root: Root

beforeEach(() => {
  vi.useFakeTimers()
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.useRealTimers()
})

const frames = (n: number) => act(() => vi.advanceTimersByTime(n))

describe('AnimatedVisibility', () => {
  it('draws nothing while hidden, fades in, and keeps what it showed while it fades out', () => {
    const show = (visible: boolean, text: string | null) =>
      act(() => root.render(<AnimatedVisibility visible={visible} enter={260} exit={180}>{text}</AnimatedVisibility>))

    show(false, null)
    expect(host.innerHTML).toBe('')

    show(true, 'Detail')
    const el = host.firstElementChild as HTMLElement
    expect(el.style.opacity).toBe('0')
    frames(40)
    expect(el.style.opacity).toBe('1')
    expect(el.style.transition).toContain('260ms')

    // The caller has nothing to show any more: the old text stays until the fade is over.
    show(false, null)
    expect(host.textContent).toBe('Detail')
    expect((host.firstElementChild as HTMLElement).style.opacity).toBe('0')
    expect((host.firstElementChild as HTMLElement).style.transition).toContain('180ms')
    frames(179)
    expect(host.textContent).toBe('Detail')
    frames(2)
    expect(host.innerHTML).toBe('')
  })

  it('is there at once, without a fade, when it starts visible', () => {
    act(() => root.render(<AnimatedVisibility visible>Home</AnimatedVisibility>))
    expect((host.firstElementChild as HTMLElement).style.opacity).toBe('1')
  })
})

describe('Crossfade', () => {
  it('fades the old page out while the new one fades in, then drops the old one', () => {
    const show = (tab: string) => act(() => root.render(<Crossfade targetState={tab} ms={180}>{(s) => <span>{s}</span>}</Crossfade>))

    show('HOME')
    expect(host.textContent).toBe('HOME')

    show('MOVIES')
    const pages = () => Array.from(host.firstElementChild!.children) as HTMLElement[]
    expect(pages().map((p) => p.textContent)).toEqual(['HOME', 'MOVIES'])
    expect(pages().map((p) => p.style.opacity)).toEqual(['0', '0'])
    frames(40)
    expect(pages().map((p) => p.style.opacity)).toEqual(['0', '1'])
    frames(180)
    expect(pages().map((p) => p.textContent)).toEqual(['MOVIES'])
  })

  it('redraws the page that stays when only its content changes', () => {
    const show = (n: number) =>
      act(() => root.render(<Crossfade targetState={{ tab: 'HOME', n }} stateKey={(s) => s.tab}>{(s) => <span>{s.tab + s.n}</span>}</Crossfade>))
    show(1)
    show(2)
    expect(host.textContent).toBe('HOME2')
  })
})
