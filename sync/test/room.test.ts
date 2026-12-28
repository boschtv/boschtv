import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { toBase64 } from '../format/bytes'
import * as c from '../format/crypto'
import { bytes, newTv, startServer, tv, type Server } from './server'

let s: Server
beforeAll(async () => { s = await startServer(2) })
afterAll(() => s.stop())

type Tv = ReturnType<typeof tv>
const idOf = (t: Tv) => t.device.split('.')[1]!

async function letIn(old: Tv): Promise<Tv> {
  const me = c.keyPair(), secret = bytes(32)
  const asked = await s.call('join', { publicKey: toBase64(me.publicKey), code: c.joinCode(me.publicKey), secret, name: 'TV' })
  const w = c.wrapForJoin(c.random(32), me.publicKey)
  await old.call('approve', { join: asked.join, publicKey: toBase64(w.publicKey), wrapped: toBase64(w.wrapped) })
  return tv(s, (await s.call('joinState', { join: asked.join, secret })).device, secret)
}

const enter = async (t: Tv) => s.socket((await t.call('live')).ticket)

async function two() {
  const a = await newTv(s), b = await letIn(a), inA = await enter(a), inB = await enter(b)
  expect([await inA.next(), await inB.next()]).toEqual([{ here: [] }, { here: [] }])
  return { a, b, inA, inB }
}

describe('the room of a household', () => {
  it('has no ticket for a device that is alone, or that is nobody', async () => {
    const a = await newTv(s)
    expect(await a.call('live')).toMatchObject({ status: 200, ticket: null })
    expect(await s.call('live', { device: a.device, secret: bytes(32) })).toMatchObject({ status: 401 })
  })

  it('opens once for a ticket, and never for a made-up one', async () => {
    const a = await newTv(s)
    await letIn(a)
    const { ticket } = await a.call('live')
    expect((await s.raw('live/' + ticket, {})).status).toBe(426)
    await s.socket(ticket)
    await expect(s.socket(ticket)).rejects.toThrow('refused')
    await expect(s.socket(ticket.replace(/[^.]+$/, bytes(16)))).rejects.toThrow('refused')
  })

  it('does not take a ticket of another household', async () => {
    const [a, x] = [await newTv(s), await newTv(s)]
    await letIn(a); await letIn(x)
    const mine = (await a.call('live')).ticket as string, theirs = (await x.call('live')).ticket as string
    const own = mine.split('.').pop()!
    await expect(s.socket(theirs.replace(/[^.]+$/, own))).rejects.toThrow('refused')
  })

  it('says who plays: when it starts, when somebody comes in or asks, and when it stops', async () => {
    const { a, b, inA, inB } = await two(), play = bytes(60)
    inA.say({ play })
    expect(await inB.next()).toEqual({ from: idOf(a), play })
    inB.say({ who: true })
    expect(await inB.next()).toEqual({ here: [{ id: idOf(a), play }] })
    const third = await enter(await letIn(b))
    expect(await third.next()).toEqual({ here: [{ id: idOf(a), play }] })
    inA.say({ play: null })
    expect(await inB.next()).toEqual({ from: idOf(a), play: null })
    inB.say({ who: true })
    expect(await inB.next()).toEqual({ here: [] })
  })

  it('takes a message to one device, and to nobody else', async () => {
    const { a, b, inA, inB } = await two(), third = await enter(await letIn(a)), data = bytes(100)
    await third.next()
    inB.say({ to: idOf(a), data })
    expect(await inA.next()).toEqual({ from: idOf(b), data })
    third.say({ who: true })
    expect(await third.next()).toEqual({ here: [] })
  })

  it('does not cross into another household', async () => {
    const one = await two(), other = await two()
    one.inA.say({ to: idOf(other.a), data: bytes(20) })
    one.inA.say({ play: bytes(20) })
    await one.inB.next()
    other.inA.say({ who: true })
    expect(await other.inA.next()).toEqual({ here: [] })
    expect(other.inB.got).toEqual([])
  })

  it('tells the others when a device that played is gone', async () => {
    const { a, inA, inB } = await two()
    inA.say({ play: bytes(20) })
    await inB.next()
    inA.close()
    expect(await inB.next()).toEqual({ from: idOf(a), play: null })
  })

  it('keeps one connection for each device: the newest', async () => {
    const { a, inA, inB } = await two()
    inA.say({ play: bytes(20) })
    await inB.next()
    const again = await enter(a)
    expect(await inA.closed).toBe('replaced')
    expect(await again.next()).toEqual({ here: [] })
    expect(await inB.next()).toEqual({ from: idOf(a), play: null })
    const play = bytes(20)
    again.say({ play })
    expect(await inB.next()).toEqual({ from: idOf(a), play })
  })

  it('answers a ping', async () => {
    const { inA } = await two()
    inA.say('ping')
    expect(await inA.next()).toBe('pong')
  })

  it('puts out who was removed, and everybody when the household is erased', async () => {
    const { a, b, inA, inB } = await two()
    await a.call('removeDevice', { id: idOf(b) })
    expect(await inB.next()).toEqual({ out: true })
    expect((await b.call('live')).status).toBe(401)
    await a.call('erase')
    expect(await inA.next()).toEqual({ out: true })
  })

  it('ends the connection of a device that sends nonsense or never stops', async () => {
    for (const bad of ['{', 'null', JSON.stringify({ play: 5 }), JSON.stringify({ to: 'x', data: 'AAAA' }), JSON.stringify({ play: 'A'.repeat(9_000) })]) {
      const { inA } = await two()
      inA.say(bad)
      expect(await inA.closed).toBe('bad_request')
    }
    const { inA } = await two()
    for (let i = 0; i < 70; i++) inA.say({ who: true })
    expect(await inA.closed).toBe('slow_down')
  })
})
