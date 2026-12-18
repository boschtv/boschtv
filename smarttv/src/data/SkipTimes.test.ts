import { describe, expect, it } from 'vitest'
import { asObj } from '../core/Json'
import { Http } from '../kit/http'
import { SkipTimes } from './SkipTimes'

/** Answers from TheIntroDB and IntroDB (taken from the real APIs) and what the player makes of them. */
describe('SkipTimes', () => {
  const skips = new SkipTimes(new Http(), '')
  const json = (s: string) => asObj(JSON.parse(s))!
  const r = (first: number, last: number) => ({ first, last })

  it('keepsAgreedIntroAndDropsImplausibleCredits', () => {
    // Stranger Things 1x2: a well-supported intro, and a credits entry in the middle of the opening.
    const o = json(`{"group_duration_ms":3384000,
            "intro":[{"start_ms":274662,"end_ms":324128,"confidence":0.85,"submission_count":12}],
            "recap":[{"start_ms":0,"end_ms":0,"confidence":0.6,"submission_count":1}],
            "credits":[{"start_ms":275985,"end_ms":324887,"confidence":0.5,"submission_count":3}]}`)
    const s = skips.segments(o, null, 3_384_000)
    expect(s.intro).toEqual(r(274662, 324128))
    expect(s.recap).toBeNull() // 0-0 means: no recap
    expect(s.creditsAt).toBeNull() // credits in the first minutes are not credits
  })

  it('countsCreditsBackFromTheEnd', () => {
    // Measured on a 50:00 release, credits 3 minutes before its end; this file runs 48:00.
    const o = json(`{"group_duration_ms":3000000,"credits":[{"start_ms":2820000,"end_ms":null,"confidence":0.9,"submission_count":5}]}`)
    expect(skips.segments(o, null, 2_880_000).creditsAt).toBe(2_880_000 - 180_000)
  })

  it('latestCreditsStartWinsAcrossSources', () => {
    // Landman 1x8: TheIntroDB says 53:17 (1:37 before the end), IntroDB says 54:08 to 54:57 (49 s).
    // The viewer saw the credits at about 54:00 of 54:53: the later one is right.
    const a = json(`{"group_duration_ms":3294000,"credits":[{"start_ms":3197194,"end_ms":null,"confidence":0.99,"submission_count":6}]}`)
    const b = json(`{"outro":{"start_ms":3248370,"end_ms":3297000,"confidence":1,"submission_count":1}}`)
    expect(skips.segments(a, b, 3_293_000).creditsAt).toBe(3_293_000 - 48_630)
  })

  it('twoAgreeingSourcesBeatTheSeriesPattern', () => {
    // Severance 1x1: both databases say 1:35 before the end, while its neighbours run about 1:10.
    const a = json(`{"group_duration_ms":3420000,"credits":[{"start_ms":3325000,"end_ms":null,"confidence":0.9,"submission_count":7}]}`)
    const b = json(`{"outro":{"start_ms":3338000,"end_ms":3434000,"confidence":1,"submission_count":1}}`)
    expect(skips.segments(a, b, 3_420_000, 68_000).creditsAt).toBe(3_420_000 - 95_000)
  })

  it('seriesPatternOverridesAStrayEpisode', () => {
    // Landman 1x8 again, TheIntroDB only: its neighbours sit at 53-54 s before the end.
    const typical = skips.typicalOf([53_000, 54_000, 62_000])
    expect(typical).toBe(54_000)
    const o = json(`{"group_duration_ms":3294000,"credits":[{"start_ms":3197194,"end_ms":null,"confidence":0.99,"submission_count":6}]}`)
    expect(skips.segments(o, null, 3_293_000, typical).creditsAt).toBe(3_293_000 - 54_000)
    // The pattern only ever moves credits later: an episode whose own credits are shorter keeps them.
    const shortOwn = json(`{"group_duration_ms":3000000,"credits":[{"start_ms":2970000,"end_ms":null,"confidence":0.9,"submission_count":5}]}`)
    expect(skips.segments(shortOwn, null, 3_000_000, 60_000).creditsAt).toBe(3_000_000 - 30_000)
    // Severance-like: credits genuinely vary per episode, so no pattern.
    expect(skips.typicalOf([68_000, 95_000, 72_000])).toBeNull()
  })

  it('acceptsALoneIntroWithTheSeriesLength', () => {
    // Landman 1x9: one submission (confidence 0.6), 5:03-6:08; the series' intro is 1:05-1:06 every episode.
    const o = json(`{"intro":[{"start_ms":303000,"end_ms":368000,"confidence":0.6,"submission_count":1}]}`)
    expect(skips.segments(o, null, 2_917_000, null, 66_000).intro).toEqual(r(303000, 368000))
    // A lone one of another length counts as well: a single submission is usually right.
    const odd = json(`{"intro":[{"start_ms":303000,"end_ms":420000,"confidence":0.6,"submission_count":1}]}`)
    expect(skips.segments(odd, null, 2_917_000, null, 66_000).intro).toEqual(r(303000, 420000))
  })

  it('sourcesThatAgreeConfirmAnIntro', () => {
    // Landman 1x9 in both databases, one submission each, two seconds apart: confirmed.
    const a = json(`{"intro":[{"start_ms":303000,"end_ms":368000,"confidence":0.6,"submission_count":1}]}`)
    const b = json(`{"intro":{"start_ms":303000,"end_ms":370000,"confidence":1,"submission_count":1}}`)
    expect(skips.segments(a, b, 2_917_000).intro).toEqual(r(303000, 368000))
    // Either of them alone is used too.
    expect(skips.segments(a, null, 2_917_000).intro).toEqual(r(303000, 368000))
    expect(skips.segments(json('{}'), b, 2_917_000).intro).toEqual(r(303000, 370000))
  })

  it('sourcesThatDisagreeGiveNoButtonUnlessOneIsClearlyBacked', () => {
    // Severance 1x8: TheIntroDB 4:30-5:49 (6 people) against IntroDB 3:19-4:39 (2 people).
    const a = json(`{"intro":[{"start_ms":270000,"end_ms":349000,"confidence":0.85,"submission_count":6}]}`)
    const b = json(`{"intro":{"start_ms":199000,"end_ms":279000,"confidence":1,"submission_count":2}}`)
    expect(skips.segments(a, b, 3_000_000).intro).toEqual(r(270000, 349000))
    // Two people against two: no button.
    const a2 = json(`{"intro":[{"start_ms":270000,"end_ms":349000,"confidence":0.85,"submission_count":2}]}`)
    expect(skips.segments(a2, b, 3_000_000).intro).toBeNull()
  })

  it('usesALoneSubmission', () => {
    const o = json(`{"intro":[{"start_ms":60000,"end_ms":120000,"confidence":0.3,"submission_count":1}]}`)
    expect(skips.segments(o, null, 2_700_000).intro).toEqual(r(60000, 120000))
    // Still not anything at all: an "intro" of ten minutes, or one that ends past 40% of the episode, is no intro.
    const long = json(`{"intro":[{"start_ms":60000,"end_ms":660000,"confidence":0.3,"submission_count":1}]}`)
    expect(skips.segments(long, null, 2_700_000).intro).toBeNull()
    const late = json(`{"intro":[{"start_ms":1500000,"end_ms":1560000,"confidence":0.3,"submission_count":1}]}`)
    expect(skips.segments(late, null, 2_700_000).intro).toBeNull()
  })

  it('aLoneRecapIsUsed', () => {
    // The Rings of Power 3x6 (the real answers): TheIntroDB has the intro (9 submissions) and no recap;
    // IntroDB has one submission with the same intro and a recap of the first 85 seconds.
    const a = json(`{"group_duration_ms":3857000,
            "intro":[{"start_ms":585000,"end_ms":674037,"confidence":0.99,"submission_count":9}],
            "credits":[{"start_ms":3557081,"end_ms":null,"confidence":0.99,"submission_count":11}]}`)
    const b = json(`{"intro":{"start_ms":585000,"end_ms":670000,"confidence":1,"submission_count":1},
            "recap":{"start_ms":0,"end_ms":85000,"confidence":1,"submission_count":1},
            "outro":{"start_ms":3557000,"end_ms":3857250,"confidence":1,"submission_count":1}}`)
    const s = skips.segments(a, b, 3_857_000)
    expect(s.recap).toEqual(r(0, 85000))
    expect(s.intro).toEqual(r(585000, 674037))
    // Also with nothing to check it against.
    expect(skips.segments(null, b, 3_857_000).recap).toEqual(r(0, 85000))
  })
})
