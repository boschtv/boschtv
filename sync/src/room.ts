/**
 * Where the devices of one household that are on screen now find each other, so that a subscription with one stream
 * can go from one to the other. It passes messages on and keeps nothing: what is in them is locked with the household
 * key, so all it knows is which device plays something.
 *
 * What a device sends: `{play}` (what it plays, or null), `{who: true}` (who plays now?), `{to, data}` (for one other
 * device) and "ping". What it gets: `{here: [{id, play}]}` when it comes in and as the answer to `who`, `{from, play}`
 * when another one starts or stops, `{from, data}`, `{out: true}` when it no longer belongs here, and "pong".
 *
 * The sockets hibernate: a room where nothing is said costs nothing.
 */
import { DurableObject } from 'cloudflare:workers'
import { type Env } from './env'
import { b64, newId, type Body } from './input'

const TICKET_MS = 30_000
/** Devices ping every 45 seconds. One that was unplugged says no goodbye, and must not seem to be watching for long. */
const SILENT_MS = 100_000
const MAX_PLAY = 2_000
const MAX_DATA = 4_000
const MAX_MESSAGE = 8_000
const PER_MINUTE = 60

/** Kept with a socket, also while the room sleeps. */
interface Seat { id: string; since: number; play: string | null }

export class Room extends DurableObject<Env> {
  /** Only in memory: a ticket is used at once, and a device whose ticket got lost asks for another. */
  private readonly tickets = new Map<string, { id: string; until: number }>()
  private readonly said = new Map<string, { from: number; count: number }>()

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
  }

  /** Lets device [id] in once. A page cannot send its secret when it opens a socket, and it has no place in an address. */
  ticket(id: string): string {
    const now = Date.now()
    for (const [t, v] of this.tickets) if (v.until <= now) this.tickets.delete(t)
    const ticket = newId(16)
    this.tickets.set(ticket, { id, until: now + TICKET_MS })
    return ticket
  }

  override async fetch(request: Request): Promise<Response> {
    const ticket = new URL(request.url).pathname.split('.').pop() ?? ''
    const t = this.tickets.get(ticket)
    this.tickets.delete(ticket)
    if (!t || t.until <= Date.now()) return new Response(null, { status: 403 })
    // Came back before its old connection was missed: only the new one counts, and it says anew what it plays.
    for (const old of this.ctx.getWebSockets(t.id)) this.end(old, 'replaced')
    const { 0: theirs, 1: ours } = new WebSocketPair()
    this.ctx.acceptWebSocket(ours, [t.id])
    ours.serializeAttachment({ id: t.id, since: Date.now(), play: null } satisfies Seat)
    ours.send(this.here(t.id))
    return new Response(null, { status: 101, webSocket: theirs })
  }

  override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const seat = ws.deserializeAttachment() as Seat | null
    if (!seat) return
    if (!this.mayTalk(seat.id)) return this.end(ws, 'slow_down')
    let m: Body
    try {
      if (typeof message !== 'string' || message.length > MAX_MESSAGE) throw new Error()
      m = JSON.parse(message) as Body
      if (m.play !== undefined && m.play !== null) b64(m.play, 1, MAX_PLAY)
      if (m.to !== undefined) { b64(m.to, 9); b64(m.data, 1, MAX_DATA) }
    } catch {
      return this.end(ws, 'bad_request')
    }
    if (m.play !== undefined) {
      ws.serializeAttachment({ ...seat, play: m.play as string | null } satisfies Seat)
      this.tellOthers(seat.id, m.play as string | null)
    }
    if (m.who === true) ws.send(this.here(seat.id))
    if (m.to !== undefined) for (const other of this.ctx.getWebSockets(m.to as string)) send(other, { from: seat.id, data: m.data })
  }

  override async webSocketClose(ws: WebSocket): Promise<void> { this.left(ws) }
  override async webSocketError(ws: WebSocket): Promise<void> { this.left(ws) }

  /** Device [id] was taken out of the household; without one, the household is gone. */
  putOut(id?: string): void {
    for (const [t, v] of this.tickets) if (id === undefined || v.id === id) this.tickets.delete(t)
    for (const ws of this.ctx.getWebSockets(id)) {
      // Said as well: a close from outside the socket's own messages can reach the device late.
      send(ws, { out: true })
      this.end(ws, 'removed')
    }
  }

  private here(me: string): string {
    const now = Date.now(), here: Array<{ id: string; play: string }> = []
    for (const ws of this.ctx.getWebSockets()) {
      const s = ws.deserializeAttachment() as Seat | null
      if (!s || s.id === me || s.play === null) continue
      const heard = Math.max(s.since, this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? 0)
      if (now - heard < SILENT_MS) here.push({ id: s.id, play: s.play })
    }
    return JSON.stringify({ here })
  }

  private tellOthers(me: string, play: string | null): void {
    for (const ws of this.ctx.getWebSockets()) if ((ws.deserializeAttachment() as Seat | null)?.id !== me) send(ws, { from: me, play })
  }

  /** The free messages are for everybody. */
  private mayTalk(id: string): boolean {
    const now = Date.now(), s = this.said.get(id)
    if (!s || now - s.from > 60_000) this.said.set(id, { from: now, count: 1 })
    else if (++s.count > PER_MINUTE) return false
    return true
  }

  private end(ws: WebSocket, why: string): void {
    this.left(ws)
    try { ws.close(4000, why) } catch { /* gone already */ }
  }

  private left(ws: WebSocket): void {
    const seat = ws.deserializeAttachment() as Seat | null
    if (!seat || seat.play === null) return
    ws.serializeAttachment({ ...seat, play: null } satisfies Seat)
    this.tellOthers(seat.id, null)
  }
}

function send(ws: WebSocket, m: object): void {
  try { ws.send(JSON.stringify(m)) } catch { /* just left */ }
}
