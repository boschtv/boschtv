// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { followTextDirection, hasRightToLeft } from './textDirection'

const PERSIAN = 'سینتل و اژدها'
const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('followTextDirection', () => {
  let root: HTMLElement
  let stop: () => void

  beforeEach(() => {
    root = document.createElement('div')
    document.body.appendChild(root)
    stop = followTextDirection(root)
  })

  afterEach(() => {
    stop()
    root.remove()
  })

  it('knows right-to-left letters from the rest', () => {
    expect(hasRightToLeft(PERSIAN)).toBe(true)
    expect(hasRightToLeft('שלום')).toBe(true)
    expect(hasRightToLeft('Sintel (2010) ★ 7.3')).toBe(false)
    expect(hasRightToLeft('12:30')).toBe(false)
    expect(hasRightToLeft(null)).toBe(false)
  })

  it('gives a Persian text the direction of its letters, and leaves a Latin one alone', async () => {
    root.innerHTML = `<div id="fa">${PERSIAN}</div><div id="en">Sintel</div>`
    await tick()
    expect(root.querySelector('#fa')!.getAttribute('dir')).toBe('auto')
    expect(root.querySelector('#en')!.hasAttribute('dir')).toBe(false)
  })

  it('also when a text becomes Persian later', async () => {
    root.innerHTML = '<div id="t">Sintel</div>'
    await tick()
    expect(root.querySelector('#t')!.hasAttribute('dir')).toBe(false)
    root.querySelector('#t')!.firstChild!.nodeValue = PERSIAN
    await tick()
    expect(root.querySelector('#t')!.getAttribute('dir')).toBe('auto')
  })

  it('finds the texts deep in what is added at once', async () => {
    const tile = document.createElement('div')
    tile.innerHTML = `<div><span id="name">${PERSIAN}</span></div>`
    root.appendChild(tile)
    await tick()
    expect(tile.querySelector('#name')!.getAttribute('dir')).toBe('auto')
  })

  it('leaves a row as it is: dir would turn its items around', async () => {
    root.innerHTML = `<div id="row" style="display: flex"><i>badge</i>${PERSIAN}</div>`
    await tick()
    expect(root.querySelector('#row')!.hasAttribute('dir')).toBe(false)
  })

  it('leaves an element with a dir of its own and what is right inside it', async () => {
    root.innerHTML = `<div id="own" dir="ltr">${PERSIAN}<span id="last">${PERSIAN}</span></div>`
    await tick()
    expect(root.querySelector('#own')!.getAttribute('dir')).toBe('ltr')
    expect(root.querySelector('#last')!.hasAttribute('dir')).toBe(false)
  })

  it('marks the outer text, so a part inside it follows the whole', async () => {
    root.innerHTML = `<div id="outer">${PERSIAN} · <span id="part">${PERSIAN}</span></div>`
    await tick()
    expect(root.querySelector('#outer')!.getAttribute('dir')).toBe('auto')
    expect(root.querySelector('#part')!.hasAttribute('dir')).toBe(false)
  })

  it('marks what is already there when it starts', () => {
    const other = document.createElement('div')
    other.innerHTML = `<p>${PERSIAN}</p>`
    const end = followTextDirection(other)
    expect(other.querySelector('p')!.getAttribute('dir')).toBe('auto')
    end()
  })
})
