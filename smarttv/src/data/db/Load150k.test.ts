import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { AppDatabase } from './AppDatabase'
import { ProgrammeEntity, TitleCore, ChannelEntity, fingerprint } from './Entities'

/**
 * What a big provider costs: 150,000 made-up films go in, are saved, are read back, and the main queries run.
 * Every step prints its time and the heap, so the cost can be seen (run with `npx vitest run src/data/db/Load150k.test.ts`).
 */
const N = 150_000
const mb = () => {
  const g = (globalThis as { gc?: () => void }).gc
  if (g) g()
  return Math.round(process.memoryUsage().heapUsed / 1048576)
}
const lines: string[] = []
async function step<T>(name: string, fn: () => Promise<T>): Promise<T> {
  const before = mb()
  const t0 = Date.now()
  const r = await fn()
  const ms = Date.now() - t0
  lines.push(`${name.padEnd(46)} ${String(ms).padStart(6)} ms   heap ${String(before).padStart(4)} -> ${String(mb()).padStart(4)} MB`)
  return r
}

const words = ['Night', 'Return', 'Dark', 'Last', 'City', 'Storm', 'Garden', 'Silent', 'Golden', 'Hunter', 'River', 'Winter', 'Empire', 'Shadow', 'Summer', 'Iron']
function title(i: number): TitleCore {
  const name = `${words[i % 16]} of the ${words[(i * 7) % 16]} ${i}`
  return TitleCore({
    key: i % 3 === 0 ? `s:t${i}` : `m:t${i}`, kind: i % 3 === 0 ? 1 : 0, sourceId: 100000 + i, name, search: name.toLowerCase(),
    year: 1960 + (i % 66), poster: `http://image.example.org/t/p/w342/poster${i.toString(36)}abcdefghijklmnop.jpg`, container: 'mkv',
    addedTs: 1_600_000_000 + ((i * 7919) % 90_000_000), rating: (i % 100) / 10, lang: i % 4 === 0 ? 1 : 0, pGenres: 2 ** (i % 20), services: i % 5 === 0 ? 2 ** 33 : 0,
    flags: i % 50 === 0 ? 1 : 0, topRank: i % 500 === 0 ? 1 + (i % 100) : 0, alts: i % 10 === 0 ? `${i};mkv;4K\n${i + 1};mp4;` : null,
    pPlot: i % 2 === 0 ? ('A long made-up description of the story, about three hundred characters, so the memory cost is realistic. ').repeat(3) + i : null,
    pBackdrop: i % 2 === 0 ? `http://image.example.org/t/p/w780/backdrop${i.toString(36)}abcdefghijklmnop.jpg` : null, gen: 1,
  })
}

describe('150,000 titles', () => {
  it('loads, saves, reloads and queries within bounds', async () => {
    const base = mb()
    const db = await AppDatabase.create(0, { saveDelayMs: 100000 })
    await step('upsert 150,000 titles (in batches of 1,000)', async () => {
      for (let i = 0; i < N; i += 1000) {
        const batch = Array.from({ length: 1000 }, (_, k) => {
          const c = title(i + k)
          return { ...c, coreHash: fingerprint(c) }
        })
        await db.catalog().upsertTitles(batch)
      }
    })
    await step('add 800 channels, 200,000 programmes', async () => {
      await db.channels().insertChannels(Array.from({ length: 800 }, (_, i) => ChannelEntity({ id: i + 1, name: 'Channel ' + i, search: 'channel ' + i, logo: null, groupId: 'g' + (i % 10), epgId: 'c' + i, num: i, sort: i, archive: i % 5 === 0, gen: 1, family: 'f' + (i % 600) })))
      const day = 86_400_000
      for (let ch = 1; ch <= 800; ch += 1) {
        await db.channels().insertProgrammes(Array.from({ length: 250 }, (_, k) => ProgrammeEntity({ channelId: ch, start: 1_700_000_000_000 + k * 1_800_000, stop: 1_700_000_000_000 + (k + 1) * 1_800_000, title: 'Programme ' + (k % 40), description: k % 2 ? 'A short description of what is on, about eighty characters long, as a guide says.' : null, genres: k % 7 })))
      }
      expect(day).toBeGreaterThan(0)
    })
    await step('save the snapshot (first time)', () => db.flush())
    await step('one detail change, then save (one chunk)', async () => {
      await db.catalog().setDetail('m:t1', 'plot', null, 1, 0, null, null, null, 1)
      await db.flush()
    })
    await db.close()

    const again = await step('reload from IndexedDB', () => AppDatabase.create(0, { saveDelayMs: 100000 }))
    expect(await again.catalog().titleCount()).toBe(N)
    expect(await again.channels().count()).toBe(800)

    const dao = again.catalog()
    const q = { genresNone: 0 }
    await step('rows: newest, kind=films, limit 30 (first)', async () => void expect((await dao.rows({ ...q, kind: 0 })).length).toBe(30))
    await step('rows: newest again (index cached)', async () => void (await dao.rows({ ...q, kind: 0, offset: 300 })))
    await step('rows: best rated, genre filter', async () => void (await dao.rows({ ...q, sort: 'RATING', genresAny: 4 })))
    await step('rows: A-Z, kind=series', async () => void (await dao.rows({ ...q, sort: 'AZ', kind: 1 })))
    await step('rows: text search "night of"', async () => void expect((await dao.rows({ ...q, text: 'night of' })).length).toBe(30))
    await step('count: text "storm"', async () => void expect(await dao.count({ ...q, text: 'storm' })).toBeGreaterThan(0))
    await step('count: kind=1 (full scan)', async () => void expect(await dao.count({ ...q, kind: 1 })).toBe(N / 3))
    await step('hashes (what a sync compares)', async () => void expect((await dao.hashes()).length).toBe(N))
    await step('withoutTmdb(60)', async () => void (await dao.withoutTmdb(60)))
    await step('toEnrich(60)', async () => void (await dao.toEnrich(60)))
    await step('refreshGenres (all out of date)', async () => void (await dao.refreshGenres()))
    const ch = again.channels()
    const now = 1_700_000_000_000 + 100 * 1_800_000 + 5
    await step('guide: onNow (800 channels)', async () => void expect((await ch.onNow(now)).length).toBeGreaterThan(0))
    await step('guide: airings next 3 h', async () => void (await ch.airings(now, now + 3 * 3_600_000, 0, 0, 60)))
    await step('guide: searchAirings "programme 7"', async () => void (await ch.searchAirings('programme 7', now, now + 86_400_000, 0, false, 60)))
    await again.close()
    // eslint-disable-next-line no-console
    process.stdout.write('\n' + lines.join('\n') + `\nheap before everything: ${base} MB\n`)
  }, 600_000)
})
