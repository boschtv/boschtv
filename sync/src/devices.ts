import { DAY, Refusal, shard, shards, type Env } from './env'
import { b64, hex, newId, orNull, same, sha256, str, unhex, type Body } from './input'

/** A TV that proved who it is. */
export interface Device { shard: number; id: string; household: number; db: D1Database }

export const MAX_DEVICES = 20
const MAX_LOGINS = 20
const LABEL = 400

/** `device` is "<database>.<id>", so a TV's own database is known without a look-up; `secret` is what it proves itself with. */
export async function signIn(env: Env, body: Body, now: number): Promise<Device> {
  const m = /^(\d{1,2})\.([A-Za-z0-9_-]{12})$/.exec(str(body.device, 20))
  if (!m) throw new Refusal(401, 'unknown_device')
  const n = Number(m[1]), db = shard(env, n)
  const secret = await sha256(b64(body.secret, 32))
  const row = await db.prepare('SELECT household, secret, used FROM devices WHERE id = ?').bind(m[2]).first<{ household: number; secret: string; used: number }>()
  if (!row || !same(row.secret, secret)) throw new Refusal(401, 'unknown_device')
  // Once a day, to know which households are still there: writes are the scarce thing.
  if (now - row.used > DAY) {
    await db.batch([
      db.prepare('UPDATE devices SET used = ? WHERE id = ?').bind(now, m[2]),
      db.prepare('UPDATE households SET used = ? WHERE id = ?').bind(now, row.household),
    ])
  }
  return { shard: n, id: m[2]!, household: row.household, db }
}

const addDevice = (db: D1Database, id: string, household: number, secret: string, name: string | null, now: number) =>
  db.prepare(
    `INSERT INTO devices (id, household, secret, name, created, used)
     SELECT ?1, id, ?3, unhex(?4), ?5, ?5 FROM households WHERE id = ?2 AND (SELECT count(*) FROM devices WHERE household = ?2) < ${MAX_DEVICES}`,
  ).bind(id, household, secret, name, now)

/** A login code belongs to one household: whoever links it first. `wrapped` is its household key, for who has the login. */
const addLogin = (env: Env, at: { shard: number; household: number }, code: string, label: string | null, wrapped: string | null, now: number) =>
  env.DB1.prepare(
    `INSERT INTO logins (code, shard, household, label, created, wrapped)
     SELECT ?1, ?2, ?3, unhex(?4), ?5, unhex(?6) WHERE (SELECT count(*) FROM logins WHERE shard = ?2 AND household = ?3) < ${MAX_LOGINS}
     ON CONFLICT (code) DO UPDATE SET label = excluded.label, wrapped = coalesce(excluded.wrapped, wrapped)
       WHERE shard = excluded.shard AND household = excluded.household`,
  ).bind(code, at.shard, at.household, label, now, wrapped)

const loginOf = (body: Body) => b64(body.login, 16)
/** The locked household key that goes with a login; apps of before 2.44 send none. */
const wrappedOf = (body: Body) => (body.wrapped === undefined ? null : hex(b64(body.wrapped, 60)))
const blob = (v: unknown, max = LABEL) => (v === undefined || v === null ? null : hex(b64(v, 1, max)))

/** Is this provider login somebody's? */
export async function lookup(env: Env, body: Body) {
  return { known: (await env.DB1.prepare('SELECT 1 FROM logins WHERE code = ?').bind(loginOf(body)).first()) !== null }
}

/** The databases, emptiest first; equally empty ones in any order. One that does not answer is left out. */
async function emptiest(env: Env): Promise<[number, D1Database][]> {
  const sizes = await Promise.all(shards(env).map(async ([n, db]) => {
    try { return { n, db, size: (await db.prepare('SELECT 1').run()).meta.size_after, tie: Math.random() } } catch { return null }
  }))
  return sizes.filter((s) => s !== null).sort((a, b) => a.size - b.size || a.tie - b.tie).map((s) => [s.n, s.db])
}

/** Adds a household to the emptiest database that may still take one today. It stays there for good. */
async function addHousehold(env: Env, now: number): Promise<{ n: number; db: D1Database; household: number } | null> {
  // Every database takes its share of the day's limit, so that none has to know what the others did.
  const share = Math.max(1, Math.floor(Number(env.NEW_HOUSEHOLDS_PER_DAY ?? 200) / shards(env).length))
  for (const [n, db] of await emptiest(env)) {
    const made = await db.prepare(
      `INSERT INTO households (created, used) SELECT ?1, ?1
       WHERE coalesce((SELECT created FROM households ORDER BY id DESC LIMIT 1 OFFSET ?2), 0) <= ?1 - ${DAY} RETURNING id`,
    ).bind(now, share - 1).first<{ id: number }>()
    if (made) return { n, db, household: made.id }
  }
  return null
}

/** A new household with this TV in it. Without a `login` nobody is recognised by it ("start separately"). */
export async function create(env: Env, body: Body, now: number) {
  const secret = await sha256(b64(body.secret, 32))
  const name = blob(body.name), login = body.login === undefined ? null : loginOf(body), label = blob(body.label), wrapped = wrappedOf(body)
  const made = await addHousehold(env, now)
  if (!made) throw new Refusal(503, 'busy')
  const { n, db, household } = made, id = newId(9)
  await addDevice(db, id, household, secret, name, now).run()
  if (login !== null && (await addLogin(env, { shard: n, household }, login, label, wrapped, now).run()).meta.changes === 0) {
    await erase(env, n, db, household)
    throw new Refusal(409, 'login_taken')
  }
  return { device: `${n}.${id}` }
}

/** A TV with the same login: it is in at once, and opens the household key with its login. */
export async function enter(env: Env, body: Body, now: number) {
  const secret = await sha256(b64(body.secret, 32))
  const row = await env.DB1.prepare('SELECT shard, household, hex(wrapped) AS wrapped, wrapped IS NULL AS old FROM logins WHERE code = ?')
    .bind(loginOf(body)).first<{ shard: number; household: number; wrapped: string; old: number }>()
  if (!row) throw new Refusal(404, 'login_unknown')
  if (row.old) throw new Refusal(409, 'not_open')
  const id = newId(9)
  if ((await addDevice(shard(env, row.shard), id, row.household, secret, null, now).run()).meta.changes === 0) throw new Refusal(409, 'too_many')
  return { device: `${row.shard}.${id}`, wrapped: unhex(row.wrapped) }
}

// ---- Letting another TV in from this one: only apps of before 2.44 do this

const JOIN_MS = 600_000
const MAX_WAITING = 5

/** The new TV asks. With a `login` its household sees the question; without one, somebody there types the code. */
export async function join(env: Env, body: Body, now: number) {
  const publicKey = b64(body.publicKey, 32)
  const code = str(body.code, 8)
  if (!/^[0-9A-HJKMNP-TV-Z]{8}$/.test(code)) throw new Refusal(400, 'bad_request')
  const secret = await sha256(b64(body.secret, 32)), name = str(body.name, 40)
  let at: { shard: number; household: number } | null = null
  if (body.login !== undefined) {
    at = await env.DB1.prepare('SELECT shard, household FROM logins WHERE code = ?').bind(loginOf(body)).first()
    if (!at) throw new Refusal(404, 'login_unknown')
  }
  const id = newId(16)
  const made = await env.DB1.prepare(
    `INSERT INTO joins (id, code, secret, public_key, name, shard, household, expires)
     SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8
     WHERE ?7 IS NULL OR (SELECT count(*) FROM joins WHERE shard = ?6 AND household = ?7 AND state = 'waiting' AND expires > ?9) < ${MAX_WAITING}`,
  ).bind(id, code, secret, publicKey, name, at?.shard ?? null, at?.household ?? null, now + JOIN_MS, now).run()
  if (made.meta.changes === 0) throw new Refusal(429, 'too_many')
  return { join: id, expires: now + JOIN_MS }
}

/** The new TV asks how it stands. Once approved: its `device`, and the household key only it can open. */
export async function joinState(env: Env, body: Body, now: number) {
  const row = await env.DB1.prepare('SELECT secret, state, shard, device, approver_key, wrapped FROM joins WHERE id = ? AND expires > ?')
    .bind(b64(body.join, 16), now)
    .first<{ secret: string; state: string; shard: number; device: string; approver_key: string; wrapped: string }>()
  if (!row || !same(row.secret, await sha256(b64(body.secret, 32)))) return { state: 'expired' }
  if (row.state !== 'approved') return { state: row.state }
  return { state: row.state, device: `${row.shard}.${row.device}`, publicKey: row.approver_key, wrapped: row.wrapped }
}

/** The new TV goes back, or uses the recovery code: the others need not answer any more. */
export async function cancelJoin(env: Env, body: Body) {
  await env.DB1.prepare(`DELETE FROM joins WHERE id = ? AND secret = ? AND state = 'waiting'`)
    .bind(b64(body.join, 16), await sha256(b64(body.secret, 32))).run()
  return {}
}

/** TVs asking to be let into this household; with a `code`, also the one showing that code. */
export async function joins(env: Env, me: Device, body: Body, now: number) {
  const code = body.code === undefined ? null : str(body.code, 8)
  const { results } = await env.DB1.prepare(
    `SELECT id AS "join", code, name, public_key AS publicKey, expires FROM joins WHERE state = 'waiting' AND expires > ?1
       AND ((shard = ?2 AND household = ?3) OR (household IS NULL AND code = ?4)) ORDER BY expires`,
  ).bind(now, me.shard, me.household, code).all()
  return { joins: results }
}

export async function approve(env: Env, me: Device, body: Body, now: number) {
  const id = b64(body.join, 16), key = b64(body.publicKey, 32), wrapped = b64(body.wrapped, 60), name = blob(body.name)
  const mine = `id = ?1 AND state = 'waiting' AND expires > ?2 AND (household IS NULL OR (shard = ?3 AND household = ?4))`
  const row = await env.DB1.prepare(`SELECT secret FROM joins WHERE ${mine}`).bind(id, now, me.shard, me.household).first<{ secret: string }>()
  if (!row) throw new Refusal(404, 'join_unknown')
  const device = newId(9)
  if ((await addDevice(me.db, device, me.household, row.secret, name, now).run()).meta.changes === 0) throw new Refusal(409, 'too_many')
  // The two can be in different databases. Two TVs approving at once: the second one's device goes again.
  const won = await env.DB1.prepare(
    `UPDATE joins SET state = 'approved', shard = ?3, household = ?4, device = ?5, approver_key = ?6, wrapped = ?7 WHERE ${mine}`,
  ).bind(id, now, me.shard, me.household, device, key, wrapped).run()
  if (won.meta.changes === 0) {
    await me.db.prepare('DELETE FROM devices WHERE id = ?').bind(device).run()
    throw new Refusal(404, 'join_unknown')
  }
  return {}
}

/** Only for a TV that asked by login: one that shows a code is somebody else's until its code is typed. */
export async function refuse(env: Env, me: Device, body: Body) {
  await env.DB1.prepare(`UPDATE joins SET state = 'refused' WHERE id = ? AND state = 'waiting' AND shard = ? AND household = ?`)
    .bind(b64(body.join, 16), me.shard, me.household).run()
  return {}
}

// ---- The recovery code

/** A new code replaces the old one. */
export async function setRecovery(env: Env, me: Device, body: Body) {
  await env.DB1.prepare(
    `INSERT INTO recoveries (shard, household, id, wrapped) VALUES (?1, ?2, ?3, unhex(?4))
     ON CONFLICT (shard, household) DO UPDATE SET id = excluded.id, wrapped = excluded.wrapped`,
  ).bind(me.shard, me.household, await sha256(b64(body.recovery, 16)), hex(b64(body.wrapped, 60))).run()
  return {}
}

export async function recover(env: Env, body: Body, now: number) {
  const secret = await sha256(b64(body.secret, 32))
  const row = await env.DB1.prepare('SELECT shard, household, hex(wrapped) AS wrapped FROM recoveries WHERE id = ?')
    .bind(await sha256(b64(body.recovery, 16))).first<{ shard: number; household: number; wrapped: string }>()
  if (!row) throw new Refusal(404, 'recovery_unknown')
  const id = newId(9)
  if ((await addDevice(shard(env, row.shard), id, row.household, secret, null, now).run()).meta.changes === 0) throw new Refusal(409, 'too_many')
  return { device: `${row.shard}.${id}`, wrapped: unhex(row.wrapped) }
}

// ---- "Your TVs"

export async function household(env: Env, me: Device) {
  const [devices, logins, code] = await Promise.all([
    me.db.prepare('SELECT id, hex(name) AS name, name IS NULL AS unnamed, created, used FROM devices WHERE household = ? ORDER BY created, id')
      .bind(me.household).all<{ id: string; name: string; unnamed: number; created: number; used: number }>(),
    env.DB1.prepare('SELECT code, hex(label) AS label, label IS NULL AS unnamed FROM logins WHERE shard = ? AND household = ? ORDER BY created, code')
      .bind(me.shard, me.household).all<{ code: string; label: string; unnamed: number }>(),
    env.DB1.prepare('SELECT 1 FROM recoveries WHERE shard = ? AND household = ?').bind(me.shard, me.household).first(),
  ])
  return {
    devices: devices.results.map((d) => ({ id: d.id, name: orNull(d.unnamed ? null : d.name), created: d.created, used: d.used, me: d.id === me.id })),
    logins: logins.results.map((l) => ({ login: l.code, label: orNull(l.unnamed ? null : l.label) })),
    recovery: code !== null,
  }
}

const roomOf = (env: Env, me: Device) => env.ROOMS.getByName(`${me.shard}.${me.household}`)

/** The way into the household's room (room.ts), for `GET /v1/live/<ticket>`. Nobody else there: no ticket. */
export async function live(env: Env, me: Device) {
  const other = await me.db.prepare('SELECT 1 FROM devices WHERE household = ? AND id <> ? LIMIT 1').bind(me.household, me.id).first()
  return { ticket: other ? `${me.shard}.${me.household}.${await roomOf(env, me).ticket(me.id)}` : null }
}

/** Out of the room too. When that fails the device is out all the same: it gets no ticket any more. */
export async function putOut(env: Env, me: Device, id?: string) {
  try { await roomOf(env, me).putOut(id) } catch { /* its connection ends by itself */ }
}

export async function rename(me: Device, body: Body) {
  await me.db.prepare('UPDATE devices SET name = unhex(?) WHERE id = ?').bind(hex(b64(body.name, 1, LABEL)), me.id).run()
  return {}
}

/** Also how a TV stops syncing: it removes itself. The last one out takes the household with it. */
export async function removeDevice(env: Env, me: Device, body: Body) {
  await me.db.prepare('DELETE FROM devices WHERE id = ? AND household = ?').bind(b64(body.id, 9), me.household).run()
  await putOut(env, me, b64(body.id, 9))
  const left = await me.db.prepare('SELECT 1 FROM devices WHERE household = ? LIMIT 1').bind(me.household).first()
  if (!left) await erase(env, me.shard, me.db, me.household)
  return {}
}

export async function link(env: Env, me: Device, body: Body, now: number) {
  const code = loginOf(body)
  if ((await addLogin(env, me, code, blob(body.label), wrappedOf(body), now).run()).meta.changes > 0) return {}
  const taken = await env.DB1.prepare('SELECT 1 FROM logins WHERE code = ?').bind(code).first()
  throw new Refusal(409, taken ? 'login_taken' : 'too_many')
}

export async function unlink(env: Env, me: Device, body: Body) {
  await env.DB1.prepare('DELETE FROM logins WHERE code = ? AND shard = ? AND household = ?').bind(loginOf(body), me.shard, me.household).run()
  return {}
}

/** Everything of a household. First the ways in, then what is behind them. */
export async function erase(env: Env, n: number, db: D1Database, id: number) {
  await env.DB1.batch(['logins', 'recoveries', 'joins'].map((t) => env.DB1.prepare(`DELETE FROM ${t} WHERE shard = ? AND household = ?`).bind(n, id)))
  await db.batch([
    db.prepare('DELETE FROM devices WHERE household = ?').bind(id),
    db.prepare('DELETE FROM items WHERE household = ?').bind(id),
    db.prepare('DELETE FROM households WHERE id = ?').bind(id),
  ])
}

const KEEP = 365 * DAY
/** A few a night, of all databases together: deleting counts as writing, and a run may ask 50 things at most. */
const PER_NIGHT = 5

/** Every night: requests nobody answered, and households no TV of which has called for a year. */
export async function tidy(env: Env, now: number) {
  await env.DB1.prepare('DELETE FROM joins WHERE expires <= ?').bind(now).run()
  let left = PER_NIGHT
  for (const [n, db] of shards(env)) {
    if (left <= 0) return
    const { results } = await db.prepare('SELECT id FROM households WHERE used < ? LIMIT ?').bind(now - KEEP, left).all<{ id: number }>()
    for (const h of results) await erase(env, n, db, h.id)
    left -= results.length
  }
}
