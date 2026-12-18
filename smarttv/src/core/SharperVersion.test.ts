// Port of the SubtitleCheck tests of SharperVersionTest.kt (filmAlts belongs to data/).
import { describe, expect, it } from 'vitest'
import { SubtitleCheck } from './SubtitleCheck'
import { TrackInfo } from './TrackList'

const t = (lang: string | null, name: string | null = null, forced = false): TrackInfo => new TrackInfo(lang, name, forced)

describe('SharperVersionTest', () => {
  it('subtitlesInTheViewersLanguageFit', () => {
    expect(SubtitleCheck.fits([t('eng'), t('dut')], 'nl')).toBe(true)
    expect(SubtitleCheck.fits([t('nld')], 'nl')).toBe(true)
    expect(SubtitleCheck.fits([t('nl-NL')], 'nl')).toBe(true)
  })

  it('aFileWithoutSubtitleTracksFits', () => {
    // Subtitles burned into the picture, as most single-language listings have them.
    expect(SubtitleCheck.fits([], 'nl')).toBe(true)
  })

  it('onlyOtherLanguagesDoNotFit', () => {
    expect(SubtitleCheck.fits([t('eng'), t('ger'), t('fre')], 'nl')).toBe(false)
  })

  it('onlyForcedDutchDoesNotFit', () => {
    expect(SubtitleCheck.fits([t('eng'), t('dut', null, true)], 'nl')).toBe(false)
  })

  it('aTrackOfUnknownLanguageGetsTheBenefitOfTheDoubt', () => {
    expect(SubtitleCheck.fits([t('eng'), t(null)], 'nl')).toBe(true)
    expect(SubtitleCheck.fits([t('und', 'Nederlands')], 'nl')).toBe(true)
    expect(SubtitleCheck.fits([t('eng'), t(null, 'English')], 'nl')).toBe(false)
  })
})
