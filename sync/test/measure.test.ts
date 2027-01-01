/** What a household costs: `npm run measure`. Not a check, so it is left out of `npm test`. */
import { it } from 'vitest'
import { toBase64 } from '../format/bytes'
import * as c from '../format/crypto'
import { encode, idOf, type Item } from '../format/items'
import { push, pull } from '../src/items'
import type { Env } from '../src/env'
import { newTv, startServer } from './server'
import { channels, dice, film, MONTH, profile, series, watched } from './samples'

it.skipIf(!process.env.MEASURE)('a year of a household', async () => {
  const s = await startServer(1), d = dice(11), keys = c.householdKeys(c.random(32))
  // 1,500 a year: 60 films, 40 series of 6 to 60 episodes; 40 more titles on a list, three profiles.
  const items: Item[] = []
  for (let i = 0; i < 100; i++) items.push({ ...film, key: `m:t${100_000 + d(900_000)}`, name: `Made Up Film Title ${d(1e6)}`, tmdb: d(1e6), seen: i < 60 ? film.seen : [] })
  for (let i = 0; i < 40; i++) items.push(series(d, 6 + d(60), `Made Up Series ${d(1e6)}`, 100_000 + d(200_000)))
  for (let i = 0; i < 3; i++) items.push({ ...profile, profile: 'p' + i }, { ...channels, profile: 'p' + i })
  const episodes = items.reduce((n, i) => n + (i.kind === 'title' ? i.seen.length : 0), 0)
  const rows = items.map((i) => { const id = idOf(keys.ids, i); return { id, base: 0, data: toBase64(encode(keys.lock, id, i)) } })

  const db = await s.db(), size = async () => (await db.prepare('SELECT 1').run()).meta.size_after
  const households = 40, before = await size()
  let written = 0, read = 0
  const counting = { ...db, prepare: (q: string) => db.prepare(q), batch: async (q: D1PreparedStatement[]) => {
    const r = await db.batch(q)
    for (const x of r) { written += x.meta.rows_written; read += x.meta.rows_read }
    return r
  } } as unknown as D1Database
  let me!: { shard: number; id: string; household: number; db: D1Database }
  for (let h = 1; h <= households; h++) {
    await newTv(s)
    me = { shard: 1, id: '', household: h, db: counting }
    for (let i = 0; i < rows.length; i += 50) await push({} as Env, me, { items: rows.slice(i, i + 50) })
  }
  const perHousehold = ((await size()) - before) / households
  written = read = 0
  const page = await pull(me, { after: '' })
  const one = page.items[70]!
  await push({} as Env, me, { items: [{ id: one.id, base: one.rev, data: one.data }] })
  const soap = series(d, 2000, 'Soap', 1)
  const t = performance.now(); c.login('a', 'b', 'c'); const login = performance.now() - t
  console.log({
    titles: items.length, episodesAndFilms: episodes, kilobytesPerHousehold: Math.round(perHousehold / 1000),
    rowsWrittenPerSave: written, rowsReadPerSave: read, soapOf2000EpisodesInKilobytes: Math.round(encode(keys.lock, 'x', soap).length / 1000),
    loginCodeMs: Math.round(login),
    // What is kept for the stats, of one profile.
    bytesOfAMonthWatched: encode(keys.lock, 'x', watched(d, 45, 15, MONTH)).length,
    bytesOfABusyMonthWatched: encode(keys.lock, 'x', watched(d, 240, 60, MONTH)).length,
  })
  await s.stop()
}, 120_000)
