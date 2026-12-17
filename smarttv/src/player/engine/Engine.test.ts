import { describe, expect, it } from 'vitest'
import { assTop, cleanCueText, spans } from './Cues'
import { FrameRateMeter, can, containerOf, language, pictureBox, snapRate, undecodable } from './Engine'

describe('Engine helpers', () => {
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
