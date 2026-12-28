import { describe, expect, it } from 'vitest'
import { mkvTracks } from './MkvTracks'

const id = (n: number): number[] => (n > 0xffffff ? [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255] : n > 0xffff ? [n >> 16, (n >> 8) & 255, n & 255] : n > 255 ? [n >> 8, n & 255] : [n])
const el = (n: number, ...body: number[][]): number[] => {
  const b = ([] as number[]).concat(...body)
  return [...id(n), 0x40 | (b.length >> 8), b.length & 255, ...b]
}
const s = (x: string): number[] => Array.from(new TextEncoder().encode(x))
const track = (type: number, language: string | null, name = '', forced = 0) =>
  el(0xae, el(0x83, [type]), ...(language === null ? [] : [el(0x22b59c, s(language))]), ...(name ? [el(0x536e, s(name))] : []), el(0x55aa, [forced]))
const file = (...tracks: number[][]) => {
  const inside = [...el(0x114d9b74, [1, 2, 3]), ...el(0x1654ae6b, ...tracks), ...el(0x1f43b675, [0])]
  // The film's own size is often left open.
  return new Uint8Array([...el(0x1a45dfa3, [0]), ...id(0x18538067), 0x01, 255, 255, 255, 255, 255, 255, 255, ...inside])
}

describe('mkvTracks', () => {
  it('names the sounds and subtitles of a file', () => {
    expect(mkvTracks(file(track(1, null), track(2, 'eng'), track(17, 'dut', 'Nederlands é'), track(17, 'nl', '', 1)))).toEqual([
      { type: 'video', language: null, name: null, forced: false },
      { type: 'audio', language: 'eng', name: null, forced: false },
      { type: 'text', language: 'dut', name: 'Nederlands é', forced: false },
      { type: 'text', language: 'nl', name: null, forced: true },
    ])
  })
  it('takes the newer way to write a language first', () => {
    expect(mkvTracks(file(el(0xae, el(0x83, [17]), el(0x22b59c, s('por')), el(0x22b59d, s('pt-BR')))))![0]!.language).toBe('pt-BR')
  })
  it('reads how many frames a second the picture has', () => {
    // 41 708 333 billionths of a second each: 23.976. A sound's frames are not the picture's.
    const frame = el(0x23e383, [0x02, 0x7c, 0x6a, 0x6d])
    const all = mkvTracks(file(el(0xae, el(0x83, [1]), frame), el(0xae, el(0x83, [2]), frame)))!
    expect(all[0]!.fps).toBeCloseTo(23.976, 2)
    expect(all[1]!.fps).toBeUndefined()
  })
  it('does not guess from half a list, or from another kind of file', () => {
    const whole = file(track(1, null), track(2, 'eng'), track(17, 'dut'))
    expect(mkvTracks(whole.slice(0, whole.length - 20))).toBeNull()
    expect(mkvTracks(new Uint8Array(s('....ftypisom')))).toBeNull()
    expect(mkvTracks(new Uint8Array(0))).toBeNull()
  })
})
