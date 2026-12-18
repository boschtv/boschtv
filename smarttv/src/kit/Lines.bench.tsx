/**
 * #bench/lines?login=no : texts cut after a number of lines, for the browser tests of kit/Lines.
 *
 * When the fonts are in, the bench writes what it measured to `window.__probe`, where the old-TV browser lab
 * (tools/engines) and the browser test read it: per text its height, the line height in use and how it was cut.
 */
import { useEffect } from 'react'
import type { Benches } from '../workbench'
import { Lines } from './Lines'

const PLOT = 'A lonely young woman, Sintel, helps and befriends a dragon, whom she calls Scales. But when he is kidnapped by an adult dragon, ' +
  'Sintel decides to embark on a dangerous quest to find her lost friend Scales.'

interface Measured { height: number; lineHeight: string; head: string | null; last: string | null; cut: boolean }

function measure(): Record<string, Measured> {
  const found: Record<string, Measured> = {}
  const all = document.querySelectorAll('[data-lines]')
  for (let i = 0; i < all.length; i++) {
    const el = all[i] as HTMLElement
    const last = el.querySelector('span')
    found[el.getAttribute('data-lines') as string] = {
      height: el.getBoundingClientRect().height / (document.getElementById('stage') as HTMLElement).getBoundingClientRect().width * 1920,
      lineHeight: getComputedStyle(el).lineHeight,
      head: last !== null && el.firstChild !== null ? (el.firstChild.textContent ?? '').slice(-16) : null,
      last: last !== null ? (last.textContent ?? '').slice(0, 16) : null,
      cut: last !== null && last.scrollWidth > last.clientWidth,
    }
  }
  return found
}

function Report(): null {
  useEffect(() => {
    const w = window as unknown as { __probe?: unknown; __probeDone?: boolean }
    const write = (): void => {
      w.__probe = measure()
      w.__probeDone = true
    }
    const fonts = document.fonts
    const timer = setTimeout(write, 4000)
    if (fonts && fonts.ready) fonts.ready.then(() => setTimeout(() => { clearTimeout(timer); write() }, 500))
    return () => clearTimeout(timer)
  }, [])
  return null
}

export const benches: Benches = {
  lines: async (params) => {
    const text = params.get('text') ?? PLOT
    const width = Number(params.get('width') ?? 912)
    const box = { position: 'absolute' as const, left: 96, width }
    return (
      <div style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, background: '#101014' }}>
        <div style={{ ...box, top: 60 }}><Lines max={3} className="text-bodyLarge" data-lines="three">{text}</Lines></div>
        <div style={{ ...box, top: 260 }}><Lines max={2} className="text-displayMedium" data-lines="title">{text}</Lines></div>
        <div style={{ ...box, top: 500 }}><Lines max={2} className="text-titleMedium" data-lines="short">Sintel</Lines></div>
        <div style={{ ...box, top: 600 }}><Lines max={1} className="text-bodyLarge" data-lines="one">{text}</Lines></div>
        <div style={{ ...box, top: 700 }} className="text-bodyLarge lines" data-lines="all">{text}</div>
        <div style={{ ...box, top: 900 }} className="text-titleSmall" data-lines="roboto">{text.slice(0, 40)}</div>
        <div style={{ ...box, top: 960 }} className="text-titleMedium" data-lines="star">{'\u2605 7.3'}</div>
        <Report />
      </div>
    )
  },
}
