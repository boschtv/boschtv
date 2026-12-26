import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TvTextTrack } from '../player/engine/Html5Engine'
import type { LunaBridge, WebosEnv } from './webos'
import { createTvText, tvTextTracks } from './webosText'

const info = (list: unknown): string => JSON.stringify({ sourceInfo: { programInfo: [{ subtitleTrackInfo: list }] } })

describe('tvTextTracks', () => {
  it('reads the languages, and which tracks are pictures', () => {
    expect(tvTextTracks(info([{ language: 'dut' }, { language: '(null)' }, null, { language: 'eng', type: 'PGS' }]))).toEqual([
      { language: 'dut', bitmap: false },
      { language: null, bitmap: false },
      { language: null, bitmap: false },
      { language: 'eng', bitmap: true },
    ])
  })

  it('an empty list is an answer; a message without a list is not', () => {
    expect(tvTextTracks(info([]))).toEqual([])
    expect(tvTextTracks(info(undefined))).toBeNull()
    expect(tvTextTracks('{"sourceInfo":{"programInfo":[]}}')).toBeNull()
    expect(tvTextTracks('{"bufferRange":{}}')).toBeNull()
    expect(tvTextTracks('{"sourceInfo":')).toBeNull()
  })
})

describe('createTvText', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  function make(answer: (method: string) => string | null = () => '{"returnValue":true}') {
    const calls: Array<[string, Record<string, unknown>]> = []
    let subscription: LunaBridge | null = null
    const cancelled = vi.fn()
    const env = {
      newBridge: () => {
        const b: LunaBridge = {
          onservicecallback: null,
          cancel: cancelled,
          call(uri: string, payload: string) {
            const method = uri.slice(uri.lastIndexOf('/') + 1)
            calls.push([method, JSON.parse(payload) as Record<string, unknown>])
            if (method === 'subscribe') return void (subscription = b)
            const a = answer(method)
            if (a !== null) setTimeout(() => b.onservicecallback?.(a), 0)
          },
        }
        return b
      },
    } as unknown as WebosEnv
    const video = { mediaId: '', readyState: 0 }
    const text = createTvText(env, video as unknown as HTMLVideoElement)
    const listed = async (n: number) => {
      text.open(() => undefined)
      video.mediaId = 'm1'
      await vi.advanceTimersByTimeAsync(50)
      subscription!.onservicecallback!(info(Array.from({ length: n }, () => ({ language: 'eng' }))))
      calls.length = 0
    }
    return { calls, video, text, listed, cancelled, say: (json: string) => subscription!.onservicecallback?.(json) }
  }

  it('waits for the file\'s id, then tells the tracks once', async () => {
    const m = make()
    const got: TvTextTrack[][] = []
    m.text.open((t) => got.push(t))
    await vi.advanceTimersByTimeAsync(100)
    m.video.mediaId = '<none>'
    await vi.advanceTimersByTimeAsync(100)
    expect(m.calls).toEqual([])
    m.video.mediaId = 'm1'
    await vi.advanceTimersByTimeAsync(25)
    expect(m.calls).toEqual([['subscribe', { mediaId: 'm1', subscribe: true }]])
    m.say('{"bufferRange":{}}')
    m.say(info(undefined))
    expect(got).toEqual([])
    m.say(info([{ language: 'dut' }]))
    expect(got).toEqual([[{ language: 'dut', bitmap: false }]])
    expect(m.cancelled).toHaveBeenCalled()
  })

  it('does not take the id of the file before for the new one', async () => {
    const m = make()
    await m.listed(1)
    m.text.close()
    m.text.open(() => undefined)
    await vi.advanceTimersByTimeAsync(200)
    expect(m.calls).toEqual([])
    m.video.mediaId = 'm2'
    await vi.advanceTimersByTimeAsync(25)
    expect(m.calls).toEqual([['subscribe', { mediaId: 'm2', subscribe: true }]])
  })

  it('switches subtitles on, and only then chooses the track', async () => {
    const m = make()
    await m.listed(3)
    const refused = vi.fn()
    m.text.select(2, refused)
    await vi.advanceTimersByTimeAsync(400)
    expect(m.calls).toEqual([['setSubtitleEnable', { mediaId: 'm1', enable: true }]])
    await vi.advanceTimersByTimeAsync(200)
    expect(m.calls[1]).toEqual(['selectTrack', { mediaId: 'm1', type: 'text', index: 2 }])
    expect(refused).not.toHaveBeenCalled()
  })

  it('the same track after Off goes by way of another one', async () => {
    const m = make()
    await m.listed(2)
    m.text.select(0, vi.fn())
    await vi.advanceTimersByTimeAsync(2_000)
    m.text.select(null, vi.fn())
    await vi.advanceTimersByTimeAsync(2_000)
    m.calls.length = 0
    m.text.select(0, vi.fn())
    await vi.advanceTimersByTimeAsync(2_000)
    expect(m.calls.map(([method, p]) => [method, p.index])).toEqual([['setSubtitleEnable', undefined], ['selectTrack', 1], ['selectTrack', 0]])
  })

  it('a newer choice wins from one still on its way', async () => {
    const m = make()
    await m.listed(3)
    const refused = vi.fn()
    m.text.select(1, refused)
    await vi.advanceTimersByTimeAsync(100)
    m.text.select(null, refused)
    await vi.advanceTimersByTimeAsync(5_000)
    expect(m.calls.map(([method, p]) => [method, p.enable])).toEqual([['setSubtitleEnable', true], ['setSubtitleEnable', false]])
    expect(refused).not.toHaveBeenCalled()
  })

  it('says so when the TV refuses or stays silent', async () => {
    for (const answer of ['{"returnValue":false}', null]) {
      const m = make(() => answer)
      await m.listed(1)
      const refused = vi.fn()
      m.text.select(0, refused)
      await vi.advanceTimersByTimeAsync(10_000)
      expect(refused).toHaveBeenCalledTimes(1)
    }
  })
})
