// Port of the core parts of PlaybackTest.kt (lighter copy, frame rate, guide file, track lists). Subscriptions and
// the sleep timer belong to data/.
import { describe, expect, it } from 'vitest'
import { Copies, EpisodeCopy } from './Copies'
import { FrameRateMeter, FrameRates } from './FrameRate'
import { f32 } from './Kt'
import { TrackInfo, TrackList } from './TrackList'
import { XmlTv, XmlTvProgramme } from './XmlTv'

const heavy = new EpisodeCopy(1, 'a', 'mkv', 18586)
const medium = new EpisodeCopy(2, 'b', 'mkv', 7984)
const light = new EpisodeCopy(3, 'c', 'mkv', 1948)

describe('PlaybackTest', () => {
  /* ---------- a lighter copy when an episode arrives too slowly ---------- */

  it('stepsDownToTheBestCopyThatIsClearlyLighter', () => {
    const all = [heavy, light, medium]
    expect(Copies.lighter(all, heavy, new Set(['a']))).toBe(medium)
    expect(Copies.lighter(all, medium, new Set(['a', 'b']))).toBe(light)
    expect(Copies.lighter(all, light, new Set(['a', 'b', 'c']))).toBeNull()
  })

  it('doesNotStepToACopyThatIsHardlyLighter', () => {
    expect(Copies.lighter([heavy, heavy.copy({ listing: 4, id: 'd', kbps: 17000 })], heavy, new Set(['a']))).toBeNull()
  })

  it('takesTheBestOfTheLighterOnes', () => {
    expect(Copies.lighter([heavy, medium, light], heavy, new Set(['a', 'b']))).toBe(light)
  })

  it('aCopyOfUnknownWeightIsALastResort', () => {
    const unknown = new EpisodeCopy(5, 'e', 'mp4', 0)
    expect(Copies.lighter([heavy, unknown, medium], heavy, new Set(['a']))).toBe(medium)
    expect(Copies.lighter([heavy, unknown], heavy, new Set(['a']))).toBe(unknown)
    expect(Copies.lighter([unknown, medium, light], unknown, new Set(['e']))).toBe(light)
  })

  /* ---------- frame rate ---------- */

  it('snapsMeasuredRatesToStandardOnes', () => {
    expect(FrameRates.snap(23.98)).toBe(f32(23.976))
    expect(FrameRates.snap(25.01)).toBe(25)
    expect(FrameRates.snap(59.95)).toBe(f32(59.94))
    expect(FrameRates.snap(27)).toBeNull()
    expect(FrameRates.snap(12.5)).toBeNull()
  })

  it('picksARefreshRateThatShowsTheFilmEvenly', () => {
    const tv = [23.976, 24, 25, 50, 59.94, 60]
    expect(FrameRates.refreshFor(25, 60, tv)).toBe(50) // a whole multiple, the higher one
    expect(FrameRates.refreshFor(24, 60, tv)).toBe(24)
    expect(FrameRates.refreshFor(23.976, 60, tv)).toBe(f32(23.976))
    expect(FrameRates.refreshFor(29.97, 50, tv)).toBe(f32(59.94))
    // Already even: nothing to change.
    expect(FrameRates.refreshFor(25, 50, tv)).toBeNull()
    expect(FrameRates.refreshFor(30, 60, tv)).toBeNull()
    expect(FrameRates.refreshFor(60, 60, tv)).toBeNull()
    // A screen that only does 60: nothing fits 25, so it is left alone.
    expect(FrameRates.refreshFor(25, 60, [60])).toBeNull()
  })

  it('measuresFrameRateFromPictureTimes', () => {
    const meter = new FrameRateMeter()
    let found: number | null = null
    let t = 0
    for (let i = 0; i < 40; i++) {
      const r = meter.add(t)
      if (r !== null) found = r
      t += 40000 // a picture every 40 ms
    }
    expect(found).toBe(25)
    // It answers once per stream, and again after a reset.
    expect(meter.add(t)).toBeNull()
    meter.reset()
    found = null
    for (let i = 0; i < 40; i++) {
      const r = meter.add(t)
      if (r !== null) found = r
      t += 41708
    }
    expect(found).toBe(f32(23.976))
  })

  it('aJumpInTheStreamDoesNotSpoilTheMeasurement', () => {
    const meter = new FrameRateMeter()
    let found: number | null = null
    let t = 0
    for (let i = 0; i < 10; i++) { meter.add(t); t += 20000 }
    t += 5000000 // a seek
    for (let i = 0; i < 30; i++) {
      const r = meter.add(t)
      if (r !== null) found = r
      t += 20000
    }
    expect(found).toBe(50)
  })

  /* ---------- programme guide file ---------- */

  it('readsGuideTimesWithTheirZone', () => {
    expect(XmlTv.time('20261123203000 +0100')).toBe(1795462200000)
    expect(XmlTv.time('20261123193000 +0000')).toBe(1795462200000)
    expect(XmlTv.time('20261123193000')).toBe(1795462200000)
    expect(XmlTv.time('20261123143000 -0500')).toBe(1795462200000)
    expect(XmlTv.time('soon')).toBeNull()
    expect(XmlTv.time(null)).toBeNull()
  })

  const guide = `<?xml version="1.0" encoding="UTF-8"?>
            <tv>
              <channel id="npo1.nl"><display-name>NPO 1</display-name></channel>
              <programme start="20261123200000 +0100" stop="20261123203000 +0100" channel="npo1.nl">
                <title lang="nl">Journaal</title><title lang="en">News</title><desc>Het nieuws van &amp; vandaag.</desc>
              </programme>
              <programme start="20261123203000 +0100" stop="20261123213000 +0100" channel="other.de"><title>Tatort</title></programme>
              <programme start="20261123213000 +0100" stop="20261123213000 +0100" channel="npo1.nl"><title>No length</title></programme>
              <programme start="20261123220000 +0100" stop="20261123230000 +0100" channel="npo1.nl"><desc>No title</desc></programme>
            </tv>`

  it('readsProgrammesFromAGuideFile', async () => {
    const all: XmlTvProgramme[] = []
    await XmlTv.read(guide, { onProgramme: (p) => all.push(p) })
    expect(all.map((it) => it.title)).toEqual(['Journaal', 'Tatort'])
    expect(all[0]?.description).toBe('Het nieuws van & vandaag.')
    expect((all[0] as XmlTvProgramme).stop - (all[0] as XmlTvProgramme).start).toBe(30 * 60000)
    // Only the channels we keep.
    const mine: XmlTvProgramme[] = []
    await XmlTv.read(guide, { wanted: (c) => c === 'npo1.nl', onProgramme: (p) => mine.push(p) })
    expect(mine.map((it) => it.title)).toEqual(['Journaal'])
  })

  it('readsTheSameWhateverTheChunks', async () => {
    const whole: XmlTvProgramme[] = []
    await XmlTv.read(guide, { onProgramme: (p) => whole.push(p) })
    // One character at a time: tags, references and text are cut everywhere.
    const pieces: XmlTvProgramme[] = []
    await XmlTv.read(guide.split(''), { onProgramme: (p) => pieces.push(p) })
    expect(pieces).toEqual(whole)
  })

  /* ---------- subtitle and audio lists ---------- */

  it('originalIsSaidOnce', () => {
    // Behind "English (original)" the file's own "Original" tells nothing more; what else it says stays.
    const extra = (name: string) => TrackList.extra(name, ['English', 'en', 'eng'].concat(TrackList.ORIGINAL))
    for (const n of ['Original', 'English (Original)', 'Original Version', 'English [Original] audio']) expect(extra(n), n).toBeNull()
    expect(extra('Original Atmos')).toBe('Atmos')
    expect(extra('Original 5.1')).toBe('5.1')
  })

  it('viewersLanguagesHeadTheTrackList', () => {
    const t = [
      new TrackInfo('ar', null), new TrackInfo('en', 'English [SDH]', false, true), new TrackInfo('en', 'English'), new TrackInfo('de', null),
      new TrackInfo('nl-NL', 'Dutch (Forced)', true), new TrackInfo('nl', 'Dutch'), new TrackInfo('fr', null), new TrackInfo(null, 'Commentary'),
    ]
    const mine = ['nl', 'en']
    // Dutch, then English; the plain track before the special ones; the rest as the file has them.
    expect(TrackList.order(t, mine)).toEqual([5, 4, 2, 1, 0, 3, 6, 7])
    expect(TrackList.folded(t, mine)).toEqual(new Set([0, 3, 6, 7]))
    // A short list is shown whole, and so is one with nothing in your languages.
    expect(TrackList.folded(t.slice(0, 6), mine).size).toBe(0)
    expect(TrackList.folded(t, ['ja']).size).toBe(0)
    expect(TrackList.hearingImpaired('English [SDH]')).toBe(true)
    expect(TrackList.forced('Dutch (Forced)')).toBe(true)
    expect(TrackList.forced('Dutch')).toBe(false)
    expect(TrackList.distinct(['English', 'English', 'Dutch', 'English'])).toEqual(['English', 'English 2', 'Dutch', 'English 3'])
  })

  it('aDubbedFileStartsInItsOwnLanguage', () => {
    const fa = ['fa', 'per', 'fas']
    const t = (...langs: (string | null)[]) => langs.map((l) => new TrackInfo(l, null))
    expect(TrackList.dub(t('eng', 'per'), fa)).toBe(1)
    // The dub is often the one without a language, next to an "English" that is marked.
    expect(TrackList.dub(t('eng', 'und'), fa)).toBe(1)
    expect(TrackList.dub(t('eng', null), fa)).toBe(1)
    // Nothing to go by: the file's own default plays.
    expect(TrackList.dub(t('eng', 'ger'), fa)).toBeNull()
    expect(TrackList.dub([], fa)).toBeNull()
  })
})
