import { Refusal, type Env } from './env'
import { b64, hex, int, list, newId, unhex, type Body } from './input'
import type { Device } from './devices'

/** Per save. A series with thousands of episodes is some tens of kilobytes. */
export const MAX_ITEMS = 100
export const MAX_ITEM_BYTES = 200_000
const PAGE = 200
const PAGE_BYTES = 1_000_000

/**
 * Items changed after [after] (the `next` of the last answer; "" for everything), oldest change first.
 * An item changed again while a TV is paging moves to the end and comes by later, so nothing is missed.
 */
export async function pull(me: Device, body: Body) {
  const m = /^(\d{1,15})\.([0-9a-f]{32})$/.exec(typeof body.after === 'string' ? body.after : '')
  if (!m && body.after !== '') throw new Refusal(400, 'bad_request')
  const { results } = await me.db.prepare(
    `SELECT hex(id) AS id, rev, hex(data) AS data FROM items
     WHERE household = ?1 AND (rev, id) > (?2, unhex(?3)) ORDER BY rev, id LIMIT ?4`,
  ).bind(me.household, m ? Number(m[1]) : 0, m ? m[2]! : '', PAGE + 1).all<{ id: string; rev: number; data: string }>()
  let n = 0
  for (let bytes = 0; n < Math.min(results.length, PAGE); n++) {
    bytes += results[n]!.data.length / 2
    if (n > 0 && bytes > PAGE_BYTES) break
  }
  const page = results.slice(0, n)
  const last = page[n - 1]
  return {
    items: page.map((r) => ({ id: unhex(r.id), rev: r.rev, data: unhex(r.data) })),
    next: last ? `${last.rev}.${last.id.toLowerCase()}` : body.after,
    more: results.length > n,
  }
}

/**
 * Saves items. Each comes with the revision the TV last saw of it (0: never seen). When another TV was first,
 * the item is not saved and its present version is in `conflicts`: merge and save again. `rev: 0` there means the
 * server has no such item (any more).
 *
 * One transaction with a fixed number of statements, however many items: the free plan allows few per request.
 */
export async function push(env: Env, me: Device, body: Body) {
  const seen = new Set<string>()
  const items = list(body.items, MAX_ITEMS).map((i) => {
    const id = hex(b64(i.id, 16))
    if (seen.has(id)) throw new Refusal(400, 'bad_request')
    seen.add(id)
    return { i: id, b: int(i.base), d: hex(b64(i.data, 1, MAX_ITEM_BYTES)) }
  })
  if (items.length === 0) return { saved: [], conflicts: [] }
  const json = JSON.stringify(items)
  const max = Number(env.MAX_HOUSEHOLD_BYTES ?? 10_000_000)
  const saving = newId(9)

  // The items another TV has not changed in the meantime.
  const fresh = `SELECT j.value ->> 'i' AS i, j.value ->> 'd' AS d, coalesce(length(o.data), 0) AS had
    FROM json_each(?2) j LEFT JOIN items o ON o.household = ?1 AND o.id = unhex(j.value ->> 'i')
    WHERE coalesce(o.rev, 0) = (j.value ->> 'b')`
  const [counted, saved, now] = await me.db.batch<{ rev: number; id: string; data: string }>([
    // Shrinking is always allowed, so a household at its limit can still tidy up.
    me.db.prepare(
      `UPDATE households SET rev = rev + 1, saving = ?3, bytes = bytes + d.n
       FROM (SELECT coalesce(sum(length(d) / 2 - had), 0) AS n FROM (${fresh})) d
       WHERE id = ?1 AND (bytes + d.n <= ?4 OR d.n <= 0) RETURNING rev`,
    ).bind(me.household, json, saving, max),
    me.db.prepare(
      `INSERT INTO items (household, id, rev, data)
       SELECT ?1, unhex(f.i), h.rev, unhex(f.d) FROM (${fresh}) f JOIN households h ON h.id = ?1 AND h.saving = ?3 WHERE true
       ON CONFLICT (household, id) DO UPDATE SET rev = excluded.rev, data = excluded.data RETURNING hex(id) AS id`,
    ).bind(me.household, json, saving),
    me.db.prepare(
      `SELECT hex(id) AS id, rev, hex(data) AS data FROM items
       WHERE household = ?1 AND id IN (SELECT unhex(value ->> 'i') FROM json_each(?2))
         AND rev <> (SELECT rev FROM households WHERE id = ?1)`,
    ).bind(me.household, json),
  ])
  const rev = counted!.results[0]?.rev
  if (rev === undefined) throw new Refusal(413, 'household_full')
  const done = new Set(saved!.results.map((r) => r.id.toLowerCase()))
  const present = new Map(now!.results.map((r) => [r.id.toLowerCase(), r]))
  return {
    rev,
    saved: items.filter((i) => done.has(i.i)).map((i) => unhex(i.i)),
    conflicts: items.filter((i) => !done.has(i.i)).map((i) => {
      const p = present.get(i.i)
      return { id: unhex(i.i), rev: p?.rev ?? 0, data: p ? unhex(p.data) : null }
    }),
  }
}
