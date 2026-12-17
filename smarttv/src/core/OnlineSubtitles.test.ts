// Port of the core parts of OnlineSubtitlesTest.kt (SRT, timing, picking). The search address, the login body
// and the phone page belong to data/ and setup/.
import { describe, expect, it } from 'vitest'
import { SubCandidate, SubtitlePick } from './SubtitlePick'
import { SubtitleCues } from './SubtitleCues'

const srt =
  '\uFEFF1\r\n00:00:01,000 --> 00:00:03,500\r\n<i>Hallo</i> daar\r\n{\\an8}<font color="#fff">tweede</font> regel\r\n\r\n' +
  '2\r\n00:00:05,000 --> 00:00:06,000\r\nNog een\r\n\r\nkapot blok zonder tijd\r\n\r\n' +
  '3\r\n00:00:05,500 --> 00:00:07,000\r\nOverlapt\r\n'

describe('OnlineSubtitlesTest', () => {
  it('readsSrtKeepingOnlySimpleStyles', () => {
    const c = SubtitleCues.parseSrt(srt)
    expect(c.cues.length).toBe(3)
    expect(c.cues[0]?.text).toBe('<i>Hallo</i> daar\ntweede regel')
    expect(c.cues[0]?.startMs).toBe(1000)
    expect(c.cues[0]?.endMs).toBe(3500)
  })

  it('findsTheLinesOnScreen', () => {
    const c = SubtitleCues.parseSrt(srt)
    expect(c.at(500)).toEqual([])
    expect(c.at(5200).map((x) => x.text)).toEqual(['Nog een'])
    expect(c.at(5800).map((x) => x.text)).toEqual(['Nog een', 'Overlapt'])
    expect(c.at(6500).map((x) => x.text)).toEqual(['Overlapt'])
    expect(c.at(9000)).toEqual([])
  })

  it('timingShiftsAndStretches', () => {
    const c = SubtitleCues.parseSrt(srt)
    // Two seconds later: the first line now shows from 3 s.
    expect(c.at(2500, 2000)).toEqual([])
    expect(c.at(7200, 2000).map((x) => x.text)).toEqual(['Nog een'])
    // Made for a 25 fps copy, played at film speed: everything a little later.
    const s = SubtitleCues.scale(25.0, 23.976)
    expect(s).toBeCloseTo(25.0 / 24.0, 9)
    expect(c.at(5100, 0, s)).toEqual([]) // 5100 / 1.0417 = 4896 ms: before "Nog een"
    expect(SubtitleCues.scale(23.976, 24.0)).toBe(1.0)
    expect(SubtitleCues.scale(null, 25.0)).toBe(1.0)
  })

  const cand = (id: number, fps: number | null, downloads: number, trusted = false, release = '', machine = false): SubCandidate =>
    new SubCandidate(id, 'nl', release, fps, downloads, trusted, false, machine)

  it('picksAPopularMatchAtTheRightSpeed', () => {
    const all = [
      cand(1, 25.0, 5000), // popular, but drifts on this file
      cand(2, 23.976, 900, false, 'Film.2160p.WEB-DL'),
      cand(3, 23.976, 40),
      cand(4, 23.976, 99999, false, '', true), // machine-made: never
    ]
    expect(SubtitlePick.best(all, 23.976, '4K')?.fileId).toBe(2)
    expect(SubtitlePick.good(all, 23.976, '4K')?.fileId).toBe(2)
  })

  it('aSharperFileOnlyKeepsSubtitlesItCanTrust', () => {
    // Little used and not from a trusted uploader: fine when there is nothing else, not to keep 4K.
    const few = [cand(3, 23.976, 12)]
    expect(SubtitlePick.best(few, 23.976, '4K')?.fileId).toBe(3)
    expect(SubtitlePick.good(few, 23.976, '4K')).toBeNull()
    // Trusted, but made for another speed: lines would drift.
    expect(SubtitlePick.good([cand(5, 25.0, 0, true)], 23.976, '4K')).toBeNull()
    expect(SubtitlePick.good([cand(6, 23.976, 0, true)], 23.976, '4K')?.fileId).toBe(6)
  })
})
