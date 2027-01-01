import { describe, expect, it } from 'vitest'
import { assTop, cleanCueText, spans } from './Cues'
import { FrameRateMeter, LOAD_RETRIES, LoadRetry, can, containerOf, language, loadRetryDelayMs, pictureBox, retriedByLoader, snapRate, undecodable } from './Engine'

describe('Engine helpers', () => {
  it('retries a failed load as Playback.player\'s patient policy: 12 times, at once and then every 0.9 s', () => {
    // DefaultLoadErrorHandlingPolicy: min((errorCount - 1) * 1000, 5000), capped at 900 by `patient`.
    expect([1, 2, 3, 12].map(loadRetryDelayMs)).toEqual([0, 900, 900, 900])
    const r = new LoadRetry()
    const e404 = { kind: 'http' as const, status: 404, message: '' }
    const waits: number[] = []
    for (;;) {
      const w = r.next(e404)
      if (w === null) break
      waits.push(w)
    }
    expect(waits.length).toBe(LOAD_RETRIES)
    // 13 requests in 9.9 s before the player reports the error (one LiveSession attempt).
    expect(waits.reduce((a, b) => a + b, 0)).toBe(9_900)
    r.reset()
    expect(r.next(e404)).toBe(0)
  })

  it('retries what Media3 retries: refusals, broken connections, timeouts; not what cannot be played', () => {
    expect(retriedByLoader({ kind: 'http', status: 404, message: '' })).toBe(true)
    expect(retriedByLoader({ kind: 'http', status: 503, message: '' })).toBe(true)
    expect(retriedByLoader({ kind: 'http', status: 416, message: '' })).toBe(false)
    // A channel: a few, and none when the provider refuses it.
    const live = new LoadRetry()
    expect([1, 2, 3, 4].map(() => live.next({ kind: 'network', message: '' }, true))).toEqual([0, 900, 900, null])
    for (const status of [401, 403]) {
      expect(new LoadRetry().next({ kind: 'http', status, message: '' }, true)).toBeNull()
      expect(new LoadRetry().next({ kind: 'http', status, message: '' })).toBe(0)
    }
    expect(new LoadRetry().next({ kind: 'http', status: 458, message: '' }, true)).toBe(0)
    expect(retriedByLoader({ kind: 'network', message: '' })).toBe(true)
    expect(retriedByLoader({ kind: 'timeout', message: '' })).toBe(true)
    for (const kind of ['decoder', 'format', 'source', 'behindLiveWindow', 'unknown'] as const) expect(retriedByLoader({ kind, message: '' })).toBe(false)
  })

  it('tells the container from the address, as Playback.item does for .m3u8', () => {
    expect(containerOf({ uri: 'http://h/live/u/p/1.m3u8?token=a' })).toBe('hls')
    expect(containerOf({ uri: 'http://h/live/u/p/1.ts' })).toBe('ts')
    expect(containerOf({ uri: 'http://h/movie/u/p/1.MKV' })).toBe('mkv')
    expect(containerOf({ uri: 'http://h/movie/u/p/1.mp4' })).toBe('mp4')
    expect(containerOf({ uri: 'http://h/live/u/p/1' })).toBe('other')
    expect(containerOf({ uri: 'http://h/live/u/p/1', container: 'ts' })).toBe('ts')
    expect(can(['hls'], { uri: 'a.m3u8', live: true })).toBe(true)
    expect(can(['hls'], null)).toBe(false)
  })

  it('decoder and format errors move to another copy at once (LiveSession.undecodable)', () => {
    expect(undecodable({ kind: 'decoder', message: '' })).toBe(true)
    expect(undecodable({ kind: 'format', message: '' })).toBe(true)
    expect(undecodable({ kind: 'network', message: '' })).toBe(false)
    expect(undecodable(null)).toBe(false)
  })

  it('drops "und" as a language', () => {
    expect(language('und')).toBeNull()
    expect(language('')).toBeNull()
    expect(language('nld')).toBe('nld')
  })

  it('places the picture for the picture sizes of the live player', () => {
    expect(pictureBox(1920, 1080, 'fit')).toEqual({ left: 0, top: 0, width: 1920, height: 1080, fit: 'contain' })
    expect(pictureBox(1920, 1080, 'fill').fit).toBe('fill')
    expect(pictureBox(1920, 1080, 'zoom').fit).toBe('cover')
    expect(pictureBox(1920, 1080, 'standard')).toEqual({ left: 240, top: 0, width: 1440, height: 1080, fit: 'fill' })
    // A host wider than 16:9 gets bars at the sides, a taller one at top and bottom.
    expect(pictureBox(1000, 1000, 'wide')).toEqual({ left: 0, top: 219, width: 1000, height: 563, fit: 'fill' })
  })

  it('measures the frame rate from picture times', () => {
    const m = new FrameRateMeter()
    let fps = 0
    for (let i = 0; i < 40; i++) fps = m.add((i * 1001) / 24000) // 23.976 fps
    expect(fps).toBe(23.976)
    m.reset()
    fps = 0
    for (let i = 0; i < 40; i++) fps = m.add(i / 25 + (i === 20 ? 5 : 0) + (i > 20 ? 5 : 0)) // a seek in between
    expect(fps).toBe(25)
    expect(snapRate(59.9)).toBe(59.94)
    expect(snapRate(12.5)).toBe(12.5)
  })
})

describe('Cues', () => {
  it('keeps <i>, <b> and <u> as styles, drops other markup, and a tag left open runs to the end', () => {
    expect(spans('<i>Hello</i> <font color="red">there</font>')).toEqual([
      { text: 'Hello', italic: true, bold: false, underline: false },
      { text: ' there', italic: false, bold: false, underline: false },
    ])
    expect(spans('\nA <b>bold <u>line')).toEqual([
      { text: 'A ', italic: false, bold: false, underline: false },
      { text: 'bold ', italic: false, bold: true, underline: false },
      { text: 'line', italic: false, bold: true, underline: true },
    ])
    expect(spans('{\\an8}Sign')).toEqual([{ text: 'Sign', italic: false, bold: false, underline: false }])
    expect(spans('1 < 2')).toEqual([{ text: '1 < 2', italic: false, bold: false, underline: false }])
  })

  it('reads a top position and turns markup of a stream into lines', () => {
    expect(assTop('{\\an8}Sign')).toBe(true)
    expect(assTop('{\\an2}Line')).toBe(false)
    expect(cleanCueText('One<br>Two &amp; three')).toBe('One\nTwo & three')
  })
})
