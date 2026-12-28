import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Ahead, hurryPicture, queuePicture } from './pictureQueue'

let started: string[] = []
let end: Record<string, () => void> = {}
const ask = (url: string, ahead: Ahead) => queuePicture(url, ahead, (ended) => {
  started.push(url)
  end[url] = ended
})
const tick = () => Promise.resolve()

beforeEach(() => {
  started = []
  end = {}
})
afterEach(async () => {
  await tick()
  for (let open = Object.keys(end); open.length > 0; open = Object.keys(end)) {
    open.forEach((u) => {
      const f = end[u]
      delete end[u]
      f()
    })
  }
  vi.useRealTimers()
})

describe('pictureQueue', () => {
  it('six at a time, the next when one is in; one that ends twice frees one place', async () => {
    for (let i = 0; i < 9; i++) ask('a' + i, Ahead.Near)
    await tick()
    expect(started).toEqual(['a0', 'a1', 'a2', 'a3', 'a4', 'a5'])
    end.a2()
    end.a2()
    expect(started.slice(6)).toEqual(['a6'])
  })

  it('what is needed soonest first, whatever the order it was asked in', async () => {
    ask('far', Ahead.Far)
    ask('wide', Ahead.Wide)
    ask('near', Ahead.Near)
    ask('now', Ahead.Now)
    await tick()
    expect(started).toEqual(['now', 'near', 'wide', 'far'])
  })

  it('the last step of the remote goes before the ones that still wait, in its own order', async () => {
    for (let i = 0; i < 8; i++) ask('old' + i, Ahead.Near)
    await tick()
    ask('new0', Ahead.Near)
    ask('new1', Ahead.Near)
    await tick()
    end.old0()
    end.old1()
    end.old2()
    expect(started.slice(6)).toEqual(['new0', 'new1', 'old6'])
  })

  it('one asked for again moves up; one on its way or unknown is left alone', async () => {
    for (let i = 0; i < 9; i++) ask('p' + i, Ahead.Far)
    await tick()
    hurryPicture('p8', Ahead.Now)
    hurryPicture('p0', Ahead.Now)
    hurryPicture('other', Ahead.Now)
    await tick()
    end.p0()
    expect(started.slice(6)).toEqual(['p8'])
  })

  it('a picture that never answers gives its place up', async () => {
    vi.useFakeTimers()
    for (let i = 0; i < 7; i++) ask('s' + i, Ahead.Near)
    await tick()
    expect(started.length).toBe(6)
    vi.advanceTimersByTime(15_000)
    expect(started[6]).toBe('s6')
  })
})
