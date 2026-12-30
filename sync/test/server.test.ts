import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { fromBase64, toBase64 } from '../format/bytes'
import * as c from '../format/crypto'
import { bytes, newTv, startServer, tv, type Server } from './server'

let s: Server
beforeAll(async () => { s = await startServer(2) })
afterAll(() => s.stop())

const item = (id: string, base: number, data = bytes(50)) => ({ id, base, data })

/** A second TV, let in by [old]. */
async function letIn(old: ReturnType<typeof tv>, extra: object = {}) {
  const me = c.keyPair(), secret = bytes(32), code = c.joinCode(me.publicKey)
  const asked = await s.call('join', { publicKey: toBase64(me.publicKey), code, secret, name: 'TV', ...extra })
  const w = c.wrapForJoin(c.random(32), me.publicKey)
  const ok = await old.call('approve', { join: asked.join, publicKey: toBase64(w.publicKey), wrapped: toBase64(w.wrapped) })
  const state = await s.call('joinState', { join: asked.join, secret })
  return { ok, state, tv: tv(s, state.device, secret) }
}

describe('the app key', () => {
  it('is asked for on every call, before anything else', async () => {
    const [now, old] = [bytes(32), bytes(32)], own = await startServer(1, { APP_KEYS: `${now},${old}` })
    const secret = bytes(32), made = await own.call('create', { secret, app: now })
    expect(made.status).toBe(200)
    for (const app of [undefined, '', ',', bytes(32), now + ' ', `${now},${old}`, 5, null]) {
      for (const name of ['lookup', 'create', 'join', 'joinState', 'cancelJoin', 'enter', 'recover', 'pull', 'push', 'household', 'erase']) {
        expect(await own.call(name, { device: made.device, secret, after: '', app })).toMatchObject({ status: 403, error: 'app_unknown' })
      }
    }
    for (const app of [now, old]) expect((await own.call('pull', { device: made.device, secret, after: '', app })).status).toBe(200)
    expect((await own.call('pull', { device: made.device, secret: bytes(32), after: '', app: now })).status).toBe(401)
    await own.stop()
  })
})

describe('saving and fetching', () => {
  it('gives another TV what the first one saved, once', async () => {
    const a = await newTv(s), b = (await letIn(a)).tv
    const one = item(bytes(16), 0), two = item(bytes(16), 0)
    expect((await a.call('push', { items: [one, two] })).saved.sort()).toEqual([one.id, two.id].sort())
    const got = await b.call('pull', { after: '' })
    expect(got.items.map((i: any) => [i.id, i.data]).sort()).toEqual([[one.id, one.data], [two.id, two.data]].sort())
    expect(got.more).toBe(false)
    const again = await b.call('pull', { after: got.next })
    expect(again.items).toEqual([])
    expect(again.next).toBe(got.next)
  })

  it('does not let a TV save over what it has not seen', async () => {
    const a = await newTv(s), id = bytes(16)
    const first = item(id, 0)
    const { rev } = await a.call('push', { items: [first] })
    const other = item(bytes(16), 0)
    const late = await a.call('push', { items: [item(id, 0), other] })
    expect(late.saved).toEqual([other.id])
    expect(late.conflicts).toEqual([{ id, rev, data: first.data }])
    expect((await a.call('push', { items: [item(id, rev)] })).saved).toEqual([id])
  })

  it('lets exactly one of two TVs win at the same moment', async () => {
    const a = await newTv(s), id = bytes(16)
    const all = await Promise.all(Array.from({ length: 8 }, () => a.call('push', { items: [item(id, 0)] })))
    expect(all.filter((r) => r.saved.length === 1)).toHaveLength(1)
    expect(all.filter((r) => r.conflicts.length === 1)).toHaveLength(7)
  })

  it('says so when the server lost an item, so that the TV can save it again', async () => {
    const a = await newTv(s), id = bytes(16)
    expect((await a.call('push', { items: [item(id, 7)] })).conflicts).toEqual([{ id, rev: 0, data: null }])
  })

  it('pages, also through many items of one save, and misses nothing that changes meanwhile', async () => {
    const a = await newTv(s), ids = Array.from({ length: 450 }, () => bytes(16))
    for (let i = 0; i < 450; i += 100) await a.call('push', { items: ids.slice(i, i + 100).map((id) => item(id, 0)) })
    const seen = new Map<string, string>()
    let after = '', pages = 0, changed = ''
    for (let more = true; more; pages++) {
      const p = await a.call('pull', { after })
      for (const i of p.items) seen.set(i.id, i.data)
      after = p.next; more = p.more
      if (pages === 0) {
        const rev = p.items[0].rev
        const n = item(p.items[0].id, rev)
        changed = n.data
        await a.call('push', { items: [n] })
        ids.unshift(n.id)
      }
    }
    expect(pages).toBe(3)
    expect(seen.size).toBe(450)
    expect(seen.get(ids[0]!)).toBe(changed)
  })

  it('keeps households apart', async () => {
    const a = await newTv(s), b = await newTv(s), id = bytes(16)
    await a.call('push', { items: [item(id, 0)] })
    expect((await b.call('pull', { after: '' })).items).toEqual([])
    expect((await b.call('push', { items: [item(id, 0)] })).saved).toEqual([id])
    expect((await a.call('pull', { after: '' })).items).toHaveLength(1)
  })
})

describe('getting in', () => {
  const login = () => bytes(16)

  it('recognises a login, which alone opens nothing', async () => {
    const l = login()
    expect((await s.call('lookup', { login: l })).known).toBe(false)
    const a = await newTv(s, { login: l })
    const known = await s.call('lookup', { login: l })
    expect(Object.keys(known).sort()).toEqual(['known', 'now', 'status'])
    expect(known.known).toBe(true)
    const secret = bytes(32), me = c.keyPair()
    const asked = await s.call('join', { publicKey: toBase64(me.publicKey), code: c.joinCode(me.publicKey), secret, name: 'LG', login: l })
    const waiting = await s.call('joinState', { join: asked.join, secret })
    expect(waiting).toEqual({ status: 200, state: 'waiting', now: waiting.now })
    expect((await a.call('joins')).joins).toMatchObject([{ join: asked.join, name: 'LG', code: c.joinCode(me.publicKey) }])
  })

  it('lets a TV with the same login in at once, with the household key only that login opens', async () => {
    const l = c.login('example.com', bytes(8), 'secret'), household = c.random(32), secret = bytes(32)
    expect(await s.call('enter', { login: l.code, secret })).toMatchObject({ status: 404, error: 'login_unknown' })
    const a = await newTv(s, { login: l.code, wrapped: toBase64(c.wrapForLogin(l.key, household)) })
    const inside = await s.call('enter', { login: l.code, secret })
    expect(c.unwrapLogin(l.key, fromBase64(inside.wrapped)!)).toEqual(household)
    expect(c.unwrapLogin(c.random(32), fromBase64(inside.wrapped)!)).toBeNull()
    const b = tv(s, inside.device, secret), id = bytes(16)
    await a.call('push', { items: [item(id, 0)] })
    expect((await b.call('pull', { after: '' })).items).toHaveLength(1)
    expect((await a.call('household')).devices).toHaveLength(2)
    // Out is out, until it logs in again.
    await a.call('removeDevice', { id: inside.device.split('.')[1] })
    expect((await b.call('pull', { after: '' })).status).toBe(401)
    expect((await s.call('enter', { login: l.code, secret: bytes(32) })).status).toBe(200)
  })

  it('has no key for a login of an older app, until a device links it again', async () => {
    const l = login(), a = await newTv(s, { login: l, label: bytes(40) }), wrapped = bytes(60)
    expect(await s.call('enter', { login: l, secret: bytes(32) })).toMatchObject({ status: 409, error: 'not_open' })
    expect((await a.call('household')).devices).toHaveLength(1)
    await a.call('link', { login: l, wrapped })
    expect(await s.call('enter', { login: l, secret: bytes(32) })).toMatchObject({ status: 200, wrapped })
    // An older app links without one: that takes nothing away. Neither does another household.
    await a.call('link', { login: l })
    expect((await (await newTv(s)).call('link', { login: l, wrapped: bytes(60) })).error).toBe('login_taken')
    expect(await s.call('enter', { login: l, secret: bytes(32) })).toMatchObject({ status: 200, wrapped })
    expect((await a.call('link', { login: l, wrapped: bytes(59) })).status).toBe(400)
  })

  it('hands over the household key so that only the new TV can open it', async () => {
    const l = login(), household = c.random(32), a = await newTv(s, { login: l })
    const me = c.keyPair(), secret = bytes(32)
    const { join } = await s.call('join', { publicKey: toBase64(me.publicKey), code: c.joinCode(me.publicKey), secret, name: 'LG', login: l })
    const asked = (await a.call('joins')).joins[0]
    expect(c.joinCode(fromBase64(asked.publicKey)!)).toBe(asked.code)
    const w = c.wrapForJoin(household, fromBase64(asked.publicKey)!)
    await a.call('approve', { join, publicKey: toBase64(w.publicKey), wrapped: toBase64(w.wrapped) })
    expect((await s.call('joinState', { join, secret: bytes(32) })).state).toBe('expired')
    const state = await s.call('joinState', { join, secret })
    expect(c.unwrapJoin(fromBase64(state.wrapped)!, fromBase64(state.publicKey)!, me)).toEqual(household)
    expect((await tv(s, state.device, secret).call('household')).devices).toHaveLength(2)
  })

  it('finds a TV without a known login by its code only', async () => {
    const a = await newTv(s), me = c.keyPair(), code = c.joinCode(me.publicKey), secret = bytes(32)
    const { join } = await s.call('join', { publicKey: toBase64(me.publicKey), code, secret, name: 'LG' })
    expect((await a.call('joins')).joins).toEqual([])
    expect((await a.call('joins', { code })).joins).toHaveLength(1)
    await a.call('refuse', { join })
    expect((await s.call('joinState', { join, secret })).state).toBe('waiting')
  })

  it('does not let a stranger approve or refuse', async () => {
    const l = login(), a = await newTv(s, { login: l }), stranger = await newTv(s), secret = bytes(32), me = c.keyPair()
    const { join } = await s.call('join', { publicKey: toBase64(me.publicKey), code: c.joinCode(me.publicKey), secret, name: 'LG', login: l })
    expect((await stranger.call('approve', { join, publicKey: bytes(32), wrapped: bytes(60) })).error).toBe('join_unknown')
    await stranger.call('refuse', { join })
    expect((await stranger.call('joins', { code: c.joinCode(me.publicKey) })).joins).toEqual([])
    expect((await s.call('joinState', { join, secret })).state).toBe('waiting')
    await a.call('refuse', { join })
    expect((await s.call('joinState', { join, secret })).state).toBe('refused')
  })

  it('forgets a request the new TV takes back, and only that TV can', async () => {
    const l = login(), a = await newTv(s, { login: l }), secret = bytes(32), me = c.keyPair()
    const { join } = await s.call('join', { publicKey: toBase64(me.publicKey), code: c.joinCode(me.publicKey), secret, name: 'LG', login: l })
    await s.call('cancelJoin', { join, secret: bytes(32) })
    expect((await a.call('joins')).joins).toHaveLength(1)
    expect((await s.call('cancelJoin', { join, secret })).status).toBe(200)
    expect((await a.call('joins')).joins).toEqual([])
    expect((await s.call('joinState', { join, secret })).state).toBe('expired')
    expect((await a.call('approve', { join, publicKey: bytes(32), wrapped: bytes(60) })).error).toBe('join_unknown')
  })

  it('lets a TV in once, however often it is approved', async () => {
    const a = await newTv(s), me = c.keyPair(), secret = bytes(32)
    const { join } = await s.call('join', { publicKey: toBase64(me.publicKey), code: c.joinCode(me.publicKey), secret, name: 'LG' })
    const all = await Promise.all([1, 2, 3].map(() => a.call('approve', { join, publicKey: bytes(32), wrapped: bytes(60) })))
    expect(all.filter((r) => r.status === 200)).toHaveLength(1)
    expect((await a.call('household')).devices).toHaveLength(2)
  })

  it('forgets a request after ten minutes', async () => {
    const a = await newTv(s), me = c.keyPair(), secret = bytes(32), code = c.joinCode(me.publicKey)
    const { join } = await s.call('join', { publicKey: toBase64(me.publicKey), code, secret, name: 'LG' })
    await (await s.db()).prepare('UPDATE joins SET expires = 1 WHERE id = ?').bind(join).run()
    expect((await s.call('joinState', { join, secret })).state).toBe('expired')
    expect((await a.call('approve', { join, publicKey: bytes(32), wrapped: bytes(60) })).error).toBe('join_unknown')
  })

  it('stops a flood of requests to one household', async () => {
    const l = login(); await newTv(s, { login: l })
    const ask = () => s.call('join', { publicKey: bytes(32), code: 'ABCD2345', secret: bytes(32), name: 'x', login: l })
    for (let i = 0; i < 5; i++) expect((await ask()).status).toBe(200)
    expect((await ask()).error).toBe('too_many')
  })

  it('gives a login to one household, and links and unlinks more', async () => {
    const one = login(), two = login(), a = await newTv(s, { login: one }), b = await newTv(s)
    expect((await s.call('create', { secret: bytes(32), login: one })).error).toBe('login_taken')
    expect((await b.call('link', { login: one })).error).toBe('login_taken')
    expect((await a.call('link', { login: two, label: bytes(30) })).status).toBe(200)
    expect((await a.call('link', { login: two, label: bytes(30) })).status).toBe(200)
    await b.call('unlink', { login: two })
    expect((await a.call('household')).logins).toHaveLength(2)
    await a.call('unlink', { login: two })
    expect((await b.call('link', { login: two })).status).toBe(200)
  })

  it('gets back in with the recovery code; an old code no longer works', async () => {
    const key = c.random(32), a = await newTv(s)
    const set = async (code: string) => {
      const r = c.recovery(code)
      await a.call('setRecovery', { recovery: r.id, wrapped: toBase64(c.seal(r.key, key, 'recovery')) })
      return r
    }
    const old = await set(c.newRecoveryCode()), r = await set(c.newRecoveryCode())
    expect((await s.call('recover', { recovery: old.id, secret: bytes(32) })).error).toBe('recovery_unknown')
    const secret = bytes(32), got = await s.call('recover', { recovery: r.id, secret })
    expect(c.open(r.key, fromBase64(got.wrapped)!, 'recovery')).toEqual(key)
    expect((await tv(s, got.device, secret).call('household')).recovery).toBe(true)
  })
})

describe('getting out', () => {
  it('shuts a removed TV out at once, and cannot remove another household\'s', async () => {
    const a = await newTv(s), b = (await letIn(a)).tv, stranger = await newTv(s)
    const id = b.device.split('.')[1]
    await stranger.call('removeDevice', { id })
    expect((await b.call('pull', { after: '' })).status).toBe(200)
    await a.call('removeDevice', { id })
    expect((await b.call('pull', { after: '' })).error).toBe('unknown_device')
  })

  it('leaves nothing behind, by erasing or when the last TV leaves', async () => {
    const own = await startServer(1)
    const left = async () => {
      let n = 0
      for (const t of ['households', 'devices', 'items', 'logins', 'recoveries', 'joins']) n += (await (await own.db()).prepare(`SELECT count(*) AS n FROM ${t}`).first<{ n: number }>())!.n
      return n
    }
    for (const way of ['erase', 'removeDevice']) {
      const a = await newTv(own, { login: bytes(16) })
      await a.call('push', { items: [item(bytes(16), 0)] })
      await a.call('setRecovery', { recovery: bytes(16), wrapped: bytes(60) })
      expect(await left()).toBe(5)
      await a.call(way, { id: a.device.split('.')[1] })
      expect(await left()).toBe(0)
    }
    await own.stop()
  })
})

describe('more databases', () => {
  it('fills all ten by itself: a new household goes to the emptiest', async () => {
    const own = await startServer(10), at = (t: { device: string }) => Number(t.device.split('.')[0])
    // Nine that hold something: the tenth is the only empty one left.
    for (let n = 1; n <= 9; n++) await (await own.db(n)).prepare('INSERT INTO items VALUES (0, ?, 1, zeroblob(100000))').bind(new Uint8Array(16)).run()
    const a = await newTv(own)
    expect(at(a)).toBe(10)
    for (let i = 0; i < 4; i++) expect((await a.call('push', { items: [item(bytes(16), 0, bytes(60_000))] })).status).toBe(200)
    const next = await newTv(own)
    expect(at(next)).not.toBe(10)
    // Who is in, stays where they are.
    expect((await a.call('pull', { after: '' })).items).toHaveLength(4)
    await own.stop()
  })

  it('takes another one when the emptiest had its share of the day, and stops at the limit of all together', async () => {
    const own = await startServer(2, { NEW_HOUSEHOLDS_PER_DAY: '4' }), used: string[] = []
    for (let i = 0; i < 4; i++) used.push((await newTv(own)).device.split('.')[0]!)
    expect(used.sort()).toEqual(['1', '1', '2', '2'])
    expect((await own.call('create', { secret: bytes(32) })).error).toBe('busy')
    await own.stop()
  })

  it('keeps the directory in the first, wherever the household is', async () => {
    const own = await startServer(2), l = bytes(16)
    await (await own.db(1)).prepare('INSERT INTO items VALUES (0, ?, 1, zeroblob(100000))').bind(new Uint8Array(16)).run()
    const a = await newTv(own, { login: l })
    expect(a.device.startsWith('2.')).toBe(true)
    await (await own.db(1)).prepare('DELETE FROM items').run()
    await a.call('push', { items: [item(bytes(16), 0)] })
    const count = async (n: number, t: string) => (await (await own.db(n)).prepare(`SELECT count(*) AS n FROM ${t}`).first<{ n: number }>())!.n
    expect([await count(1, 'items'), await count(2, 'items'), await count(1, 'logins'), await count(2, 'logins')]).toEqual([0, 1, 1, 0])
    // The same TV id in another database is nobody.
    expect((await tv(own, a.device.replace('2.', '1.'), a.secret).call('pull', { after: '' })).error).toBe('unknown_device')
    expect((await tv(own, a.device.replace('2.', '7.'), a.secret).call('pull', { after: '' })).error).toBe('unknown_device')
    await own.stop()
  })
})

describe('limits', () => {
  it('stops a household that is full, but lets it tidy up', async () => {
    const own = await startServer(1, { MAX_HOUSEHOLD_BYTES: '1000' }), a = await newTv(own), id = bytes(16)
    const { rev } = await a.call('push', { items: [item(id, 0, bytes(900))] })
    expect((await a.call('push', { items: [item(bytes(16), 0, bytes(200))] })).error).toBe('household_full')
    expect((await a.call('pull', { after: '' })).items).toHaveLength(1)
    expect((await a.call('push', { items: [item(id, rev, bytes(100))] })).saved).toEqual([id])
    expect((await a.call('push', { items: [item(bytes(16), 0, bytes(200))] })).saved).toHaveLength(1)
    expect((await (await own.db()).prepare('SELECT bytes FROM households').first())).toEqual({ bytes: 300 })
    await own.stop()
  })

  it('makes only so many households a day', async () => {
    const own = await startServer(1, { NEW_HOUSEHOLDS_PER_DAY: '3' })
    for (let i = 0; i < 3; i++) expect((await own.call('create', { secret: bytes(32) })).status).toBe(200)
    expect((await own.call('create', { secret: bytes(32) })).error).toBe('busy')
    await (await own.db()).prepare('UPDATE households SET created = created - 86400000 WHERE id = 1').run()
    expect((await own.call('create', { secret: bytes(32) })).status).toBe(200)
    await own.stop()
  })

  it('slows a stranger down who keeps asking', async () => {
    const own = await startServer(1, {}, true)
    for (let i = 0; i < 5; i++) await own.call('lookup', { login: bytes(16) })
    expect((await own.call('lookup', { login: bytes(16) })).error).toBe('slow_down')
    await own.stop()
  })
})

describe('at night', () => {
  it('drops what nobody has used for a year, and nothing else', async () => {
    const own = await startServer(1), old = await newTv(own, { login: bytes(16) }), fresh = await newTv(own)
    await (await own.db()).prepare('UPDATE households SET used = used - 366 * 86400000 WHERE id = 1').run()
    const worker = await own.mf.getWorker()
    await (worker as any).scheduled({ cron: '17 3 * * *' })
    expect((await old.call('pull', { after: '' })).error).toBe('unknown_device')
    expect((await fresh.call('pull', { after: '' })).status).toBe(200)
    await own.stop()
  })
})

describe('at night, with ten databases', () => {
  it('erases a few of all together', async () => {
    const own = await startServer(10)
    for (let n = 1; n <= 10; n++) await (await own.db(n)).prepare('INSERT INTO households (created, used) VALUES (1, 1)').run()
    const left = async () => { let c = 0; for (let n = 1; n <= 10; n++) c += (await (await own.db(n)).prepare('SELECT count(*) AS c FROM households').first<{ c: number }>())!.c; return c }
    const worker = await own.mf.getWorker()
    await (worker as any).scheduled({ cron: '17 3 * * *' })
    expect(await left()).toBe(5)
    await (worker as any).scheduled({ cron: '17 3 * * *' })
    expect(await left()).toBe(0)
    await own.stop()
  })
})

describe('nonsense', () => {
  it('is refused without a word about the inside', async () => {
    const a = await newTv(s)
    const bad: [string, object][] = [
      ['push', { items: 'x' }], ['push', { items: [null] }], ['push', { items: [{ id: 'x', base: 0, data: 'AA' }] }],
      ['push', { items: [item(bytes(16), -1)] }], ['push', { items: [item(bytes(16), 0, "'); DROP TABLE items")] }],
      ['push', { items: Array.from({ length: 101 }, () => item(bytes(16), 0)) }],
      ['pull', {}], ['pull', { after: "1.' OR 1=1" }], ['approve', {}], ['link', { login: 5 }], ['rename', { name: '' }],
    ]
    for (const [name, body] of bad) expect([name, await a.call(name, body)]).toMatchObject([name, { status: 400, error: 'bad_request' }])
    const id = bytes(16)
    expect((await a.call('push', { items: [item(id, 0), item(id, 0)] })).error).toBe('bad_request')
    expect((await tv(s, a.device, bytes(32)).call('pull', { after: '' })).error).toBe('unknown_device')
    expect((await s.call('pull', { after: '' })).error).toBe('bad_request')
    for (const name of ['toString', 'constructor', 'nothing']) expect((await s.call(name, {})).error).toBe('unknown_call')
    expect((await s.raw('lookup', { method: 'POST', body: '{' })).status).toBe(400)
    expect((await s.raw('lookup', { method: 'POST', body: 'x'.repeat(1_100_000) })).status).toBe(413)
    expect((await s.raw('lookup', {})).status).toBe(405)
  })

  it('answers a page from anywhere, without asking first', async () => {
    const r = await s.raw('lookup', { method: 'POST', body: JSON.stringify({ login: bytes(16) }), headers: { Origin: 'null' } })
    expect(r.headers.get('access-control-allow-origin')).toBe('*')
    expect(((await r.json()) as any).now).toBeGreaterThan(1.7e12)
  })
})
