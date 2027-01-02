// Ported from ContinueHideTest.kt and the parts of UserDataTest.kt that test Library.kt
// (matchFavorites, resumeEpisode). The tests after those are new: Kotlin has none for the history, My List,
// favourites, taste, and the HashMap order that [javaHashOrder] copies (the answers come from a real JVM).
import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { EpisodeEntity, type ChannelEntity } from './db/Entities'
import type { FavoriteEntity, ProgressEntity } from './db/UserDatabase'
import {
  CONTINUE_MAX_AGE_MS, freshInContinue, javaHashOrder, matchFavorites, resumeEpisode, shownInContinue, wideOf,
} from './Library'

const row = (key: string, at: number): ProgressEntity => ({
  profileId: 1, contentId: `e:${key}:1:4`, titleKey: key, season: 1, number: 4, label: null, image: null, streamId: null, container: null,
  positionMs: 600_000, durationMs: 2_100_000, finished: false, updatedAt: at, changedAt: at, markedAt: 0,
})

describe('ContinueHideTest', () => {
  it('hiddenTitleIsLeftOut', () => {
    expect(shownInContinue([row('a', 100), row('b', 100)], new Map([['a', 200]])).map((p) => p.titleKey)).toEqual(['b'])
  })

  it('watchingAgainBringsItBack', () => {
    expect(shownInContinue([row('a', 300)], new Map([['a', 200]])).map((p) => p.titleKey)).toEqual(['a'])
  })

  it('nothingHiddenKeepsAll', () => {
    expect(shownInContinue([row('a', 1), row('b', 2)], new Map()).length).toBe(2)
  })

  it('aFilmShowsItsPictureOfNowAnEpisodeItsOwn', () => {
    const film = { ...row('f', 1), season: null, number: null, image: 'endgame' }
    expect(wideOf(film, { backdrop: 'doomsday' }, null)).toBe('doomsday')
    expect(wideOf(film, { backdrop: null }, null)).toBe('endgame')
    const episode = { ...row('s', 1), image: 'kept' }
    expect(wideOf(episode, { backdrop: 'series' }, 'still')).toBe('still')
    expect(wideOf(episode, { backdrop: 'series' }, null)).toBe('kept')
  })

  it('untouchedForThreeMonthsIsLeftOut', () => {
    const now = 10 * CONTINUE_MAX_AGE_MS
    const rows = [row('old', now - CONTINUE_MAX_AGE_MS - 1), row('recent', now - 3600_000)]
    expect(freshInContinue(rows, now).map((p) => p.titleKey)).toEqual(['recent'])
  })
})

const episode = (id: string, season: number, number: number) =>
  EpisodeEntity({ id, titleKey: 's:t1399', season, number, name: 'x', container: 'mkv', durationSecs: 0, image: null, plot: null })

const channel = (id: number, name: string, epg: string | null, sort: number): ChannelEntity =>
  ({ id, name, search: name.toLowerCase(), logo: null, groupId: 'g', epgId: epg, num: sort, sort, archive: false, gen: 0 }) as ChannelEntity

describe('UserDataTest (library parts)', () => {
  it('favouritesFollowTheChannelName', () => {
    const fav = (channel: string, epgId: string | null, addedAt: number): FavoriteEntity => ({ profileId: 1, channel, epgId, addedAt })
    const npo = fav('npo 1 hd', 'NPO1.nl', 10)
    const rtl = fav('rtl 4', 'RTL4.nl', 20)
    const gone = fav('eurosport 9', null, 30)
    // Same provider: the name is there, twice (it sits in two groups). The 4K variant shares the guide id and is not a favourite.
    const list = [channel(11, 'NPO 1 HD', 'NPO1.nl', 0), channel(12, 'NPO 1 4K', 'NPO1.nl', 1), channel(13, 'NPO 1 HD', 'NPO1.nl', 7), channel(14, 'RTL 4', 'RTL4.nl', 3)]
    const same = matchFavorites([npo, rtl, gone], list.filter((c) => ['npo 1 hd', 'rtl 4'].indexOf(c.search) >= 0), list)
    expect(same.get(npo)!.map((c) => c.id)).toEqual([11, 13])
    expect(same.get(rtl)!.map((c) => c.id)).toEqual([14])
    expect(same.has(gone)).toBe(false)

    // Another provider writes the names differently: the guide id finds one channel each.
    const other = [channel(501, 'NL: NPO 1 FHD', 'NPO1.nl', 0), channel(502, 'NL: NPO 1 UHD', 'NPO1.nl', 1), channel(503, 'NL: RTL 4 FHD', 'RTL4.nl', 2)]
    const moved = matchFavorites([npo, rtl, gone], [], other)
    expect(moved.get(npo)!.map((c) => c.id)).toEqual([501])
    expect(moved.get(rtl)!.map((c) => c.id)).toEqual([503])
    expect(Array.from(moved.keys())).toEqual([npo, rtl])
  })

  it('resumesTheEpisodeInProgressAndNeverFallsBackToTheStart', () => {
    const eps = [episode('a', 1, 1), episode('b', 1, 2), episode('c', 1, 10), episode('d', 2, 1)]
    const at = (...a: [number | null, number | null, number | null, number | null]) => {
      const [e, current] = resumeEpisode(eps, ...a)
      return [e.id, current]
    }
    expect(at(1, 10, null, null)).toEqual(['c', true])
    // This provider has no episode 9: the first one after it, from its beginning.
    expect(at(1, 9, null, null)).toEqual(['c', false])
    // Nothing in progress: the one after the last finished, also when that one is not listed.
    expect(at(null, null, 1, 10)).toEqual(['d', false])
    expect(at(null, null, 1, 5)).toEqual(['c', false])
    expect(at(null, null, null, null)).toEqual(['a', false])
  })
})

describe('javaHashOrder', () => {
  const keys = (n: number) => {
    const out: string[] = []
    for (let i = 0; i < n; i++) out.push((i % 2 === 0 ? 'm:t' : 's:t') + String((i * 7919) % 100003))
    return out
  }
  it('lists keys as a JVM HashMap does', () => {
    expect(javaHashOrder(keys(5))).toEqual([
      's:t23757', 'm:t31676', 's:t7919', 'm:t15838', 'm:t0',
    ])
    expect(javaHashOrder(keys(30))).toEqual([
      'm:t79190', 's:t71271', 'm:t21726', 'm:t58377', 'm:t74215', 's:t50458',
      's:t34620', 'm:t31676', 's:t18782', 's:t7919', 's:t97972', 's:t66296',
      'm:t0', 'm:t47514', 's:t13807', 's:t29645', 'm:t63352', 's:t55433',
      'm:t95028', 's:t82134', 'm:t90053', 's:t2944', 'm:t10863', 's:t23757',
      'm:t5888', 's:t39595', 'm:t15838', 'm:t26701', 'm:t42539', 's:t87109',
    ])
    expect(javaHashOrder(keys(200))).toEqual([
      'm:t21726', 'm:t14515', 's:t78985', 'm:t29440', 'm:t6801', 'm:t56141',
      's:t24670', 'm:t41216', 'm:t3652', 's:t78072', 's:t57259', 'm:t20403',
      'm:t90053', 's:t30558', 's:t74010', 's:t6596', 's:t44160', 's:t9745',
      'm:t35328', 's:t47309', 'm:t42539', 's:t45483', 's:t80811', 's:t72184',
      'm:t81929', 'm:t75128', 's:t33297', 'm:t69240', 's:t36446', 'm:t66091',
      's:t95736', 'm:t81016', 's:t74923', 'm:t72892', 's:t66296', 'm:t0',
      's:t51371', 'm:t12689', 'm:t96854', 's:t15633', 's:t12484', 'm:t53402',
      'm:t50253', 'm:t15838', 's:t68122', 's:t89848', 'm:t60203', 'm:t79190',
      'm:t85078', 'm:t85991', 's:t73097', 'm:t58377', 'm:t91879', 's:t96649',
      'm:t17664', 's:t19695', 's:t21521', 'm:t87817', 's:t75836', 's:t3857',
      's:t97972', 'm:t44365', 's:t69948', 'm:t47514', 's:t55433', 'm:t64265',
      's:t52284', 'm:t57054', 'm:t1826', 'm:t38477', 's:t69035', 'm:t26701',
      'm:t23552', 's:t42334', 's:t40508', 'm:t9540', 's:t10658', 'm:t13602',
      's:t31471', 's:t34620', 's:t93910', 's:t90761', 'm:t70153', 's:t27409',
      's:t48222', 's:t63147', 's:t25583', 'm:t40303', 's:t13807', 's:t5683',
      's:t99798', 'm:t93705', 's:t8832', 'm:t55228', 'm:t49340', 'm:t52079',
      'm:t46191', 'm:t34415', 's:t46396', 's:t84873', 's:t87109', 's:t71271',
      's:t50458', 's:t64060', 's:t37359', 'm:t76954', 's:t1621', 's:t94823',
      'm:t32589', 's:t88022', 'm:t19490', 's:t67209', 'm:t82842', 's:t64973',
      's:t98885', 'm:t11776', 'm:t97767', 's:t16546', 's:t92997', 's:t23757',
      'm:t28527', 'm:t76041', 's:t85786', 's:t88935', 'm:t61116', 'm:t25378',
      'm:t16751', 's:t54110', 'm:t22639', 'm:t36241', 's:t79898', 's:t22434',
      'm:t7714', 's:t61321', 'm:t43452', 'm:t4565', 'm:t59290', 'm:t65178',
      'm:t71979', 's:t82134', 's:t2944', 'm:t37564', 'm:t5888', 'm:t913',
      'm:t67917', 's:t58172', 's:t43247', 'm:t67004', 'm:t74215', 's:t32384',
      's:t35533', 'm:t80103', 'm:t71066', 's:t708', 'm:t8627', 's:t62234',
      's:t49135', 's:t26496', 's:t29645', 'm:t95028', 'm:t95941', 's:t83047',
      's:t83960', 'm:t92792', 'm:t88730', 's:t14720', 's:t4770', 's:t20608',
      'm:t30353', 's:t11571', 'm:t54315', 's:t59998', 'm:t33502', 'm:t51166',
      's:t59085', 's:t28322', 's:t77159', 'm:t90966', 'm:t77867', 'm:t18577',
      's:t38272', 'm:t31676', 'm:t98680', 's:t18782', 'm:t86904', 's:t7919',
      'm:t45278', 'm:t48427', 'm:t63352', 's:t56346', 's:t53197', 'm:t2739',
      's:t17459', 'm:t10863', 's:t39595', 'm:t39390', 'm:t62029', 'm:t27614',
      'm:t24465', 's:t41421',
    ])
  })
})
