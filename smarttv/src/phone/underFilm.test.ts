// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { around, FILM_DRAGS, followFilm } from './underFilm'

describe('the page behind the film', () => {
  let frames: FrameRequestCallback[] = []
  beforeEach(() => {
    frames = []
    vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frames.push(f))
    document.body.innerHTML = '<div class="phone-screens"></div><div class="phone-player phone-player-big"></div>'
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    for (const a of ['data-see-through', FILM_DRAGS]) document.body.removeAttribute(a)
  })
  const frame = () => frames.splice(0).forEach((f) => f(0))

  it('is all there but where the film is, counted from the page\u2019s own corner', () => {
    expect(around([[0, 50], [100, 50], [100, 90], [0, 90]], [0, 40])).toBe('path(evenodd, "M-9999 -9999H9999V9999H-9999ZM0.0 10.0L100.0 10.0L100.0 50.0L0.0 50.0Z")')
  })

  it('goes along with the film while it is dragged, and is whole again after', () => {
    document.body.setAttribute('data-see-through', '')
    document.body.setAttribute(FILM_DRAGS, '')
    followFilm()
    followFilm()
    expect(frames.length).toBe(1)
    frame()
    expect(frames.length).toBe(1)
    document.body.removeAttribute(FILM_DRAGS)
    frame()
    expect(frames.length).toBe(0)
    expect(document.querySelector<HTMLElement>('.phone-screens')!.style.clipPath).toBe('')
  })

  it('needs no hole in a browser, where the film lies over the page', () => {
    document.body.setAttribute(FILM_DRAGS, '')
    followFilm()
    expect(frames.length).toBe(0)
  })
})
