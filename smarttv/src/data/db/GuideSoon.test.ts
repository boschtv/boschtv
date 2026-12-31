import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { AppDatabase } from './AppDatabase'
import { ChannelEntity, ProgrammeEntity } from './Entities'

const HOUR = 3600_000
let n = 700
const open = (id: number) => AppDatabase.create(id, { saveDelayMs: 0, rowsPerChunk: 50, guideAfterMs: 1e8 })

/** Twenty channels with an hour per programme, from two days back to four days ahead. */
async function filled(id: number): Promise<number> {
  const now = Math.floor(Date.now() / HOUR) * HOUR + 10 * 60_000
  const db = await open(id)
  await db.channels().insertChannels(Array.from({ length: 20 }, (_, i) =>
    ChannelEntity({ id: i + 1, name: 'Channel ' + i, search: 'channel ' + i, logo: null, groupId: 'g', epgId: null, num: i, sort: i, archive: false, gen: 1, family: 'f' + (i % 15) })))
  const from = now - 10 * 60_000 - 48 * HOUR
  for (let c = 1; c <= 20; c++) {
    await db.channels().insertProgrammes(Array.from({ length: 144 }, (_, k) =>
      ProgrammeEntity({ channelId: c, start: from + k * HOUR, stop: from + (k + 1) * HOUR, title: `P${c}-${k}`, description: null, genres: 1 + ((c + k) % 5) })))
  }
  await db.close()
  return now
}

const byKey = (a: { channelId: number; genres: number }, b: { channelId: number; genres: number }) => a.channelId - b.channelId || a.genres - b.genres

describe('the guide is read after the first screen', () => {
  it('says what is on now, and what kinds are coming, without reading the guide', async () => {
    const id = n++
    const now = await filled(id)
    const db = await open(id)
    const onNow = await db.channels().onNow(now)
    const kinds = await db.channels().genresBetween(now, now + 24 * HOUR)
    expect(db.guideRead).toBe(false)
    expect(onNow).toHaveLength(15)

    await db.guide()
    expect(db.guideRead).toBe(true)
    expect(await db.channels().onNow(now)).toEqual(onNow)
    expect(kinds.sort(byKey)).toEqual((await db.channels().genresBetween(now, now + 24 * HOUR)).sort(byKey))
    await db.close()
  })

  it('reads the whole guide as soon as somebody asks for more', async () => {
    const id = n++
    const now = await filled(id)
    const db = await open(id)
    expect(await db.channels().airings(now, now + 3 * HOUR, 0, 0, 1000)).toHaveLength(15 * 4)
    expect(db.guideRead).toBe(true)
    await db.close()
  })

  it('reads it by itself a moment after the start', async () => {
    const id = n++
    await filled(id)
    const db = await AppDatabase.create(id, { saveDelayMs: 0, guideAfterMs: 0 })
    await expect.poll(() => db.guideRead).toBe(true)
    await db.close()
  })

  it('loses nothing when something is written before the guide was read', async () => {
    const id = n++
    const now = await filled(id)
    const db = await open(id)
    await db.channels().insertProgrammes([ProgrammeEntity({ channelId: 1, start: now + 200 * HOUR, stop: now + 201 * HOUR, title: 'New', description: null })])
    await db.close()
    const again = await open(id)
    expect(await again.channels().programmes(1, 0, 1000)).toHaveLength(145)
    expect(await again.channels().programmes(20, 0, 1000)).toHaveLength(144)
    await again.close()
  })

  it('loses nothing when the app is closed, or other things are saved, before the guide was read', async () => {
    const id = n++
    await filled(id)
    const db = await open(id)
    await db.channels().insertChannels([ChannelEntity({ id: 99, name: 'Late', search: 'late', logo: null, groupId: 'g', epgId: null, num: 99, sort: 99, archive: false, gen: 1, family: 'late' })])
    await db.close()
    const cut = await open(id)
    const reading = cut.guide()
    await cut.close()
    await reading
    const again = await open(id)
    expect(await again.channels().programmes(7, 0, 1000)).toHaveLength(144)
    expect(await again.channels().count()).toBe(21)
    await again.close()
  })

  it('answers from the guide when what was kept has run out', async () => {
    const id = n++
    const now = await filled(id)
    const db = await open(id)
    expect(await db.channels().onNow(now + 60 * HOUR)).toHaveLength(15)
    expect(db.guideRead).toBe(true)
    await db.close()
  })

  it('forgets it with the catalog', async () => {
    const id = n++
    const now = await filled(id)
    const db = await open(id)
    await db.clearAllTables()
    await db.close()
    const again = await open(id)
    expect(await again.channels().onNow(now)).toEqual([])
    expect(await again.channels().programmes(1, 0, 10)).toEqual([])
    await again.close()
  })
})

describe('saving the guide', () => {
  const programme = (title: string) => ProgrammeEntity({ channelId: 1, start: Date.now(), stop: Date.now() + HOUR, title, description: null, source: 1 })

  it('is on disk when saveGuide says so, long before it would have been by itself', async () => {
    const id = n++
    const db = await AppDatabase.create(id, { saveDelayMs: 1e8, guideAfterMs: 1e8 })
    await db.channels().insertProgrammes([programme('Op Safari')])
    expect(await db.saveGuide()).toBe(true)

    // The app was closed there and then: nothing more was saved.
    const again = await AppDatabase.create(id, { guideAfterMs: 1e8 })
    expect(await again.channels().withSource(1, Date.now())).toEqual([1])
    await again.close()
  })
})
