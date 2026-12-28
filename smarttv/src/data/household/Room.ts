/**
 * Where this device and the household's others find each other while something plays (sync/src/room.ts), so that a
 * subscription with one stream can go from one to the other: "Living room TV is watching. Watch here instead?"
 *
 * There is only a connection while a player is open here. What is said is locked with the household key; the server
 * sees that a device plays, not what. When it is away, or this device is alone, everything plays as if this were
 * not here.
 */
import { MutableStateFlow } from '../../kit/flow'
import type { Household } from './Household'

/** Another device with a stream of the subscription in use here. */
export interface Other {
  id: string
  name: string
  /** Only the silent picture of its Live TV page or Home: it stops for somebody who watches, without a question. */
  quiet: boolean
}

/** What a device was watching when it stopped for another one. */
export interface Given {
  /** ContentIds of a film or episode; "c:<family>" for a channel. */
  what: string
  /** The profile that watched (ProfileEntity.syncId): somebody else has a place of their own. */
  who: string | null
  /** The place in the film (ms). For a channel the clock time of the picture, or null at the live moment. */
  at: number | null
}

/** Stops the stream because [by] takes it. Null when there was nothing to stop. */
export type Give = (by: string) => Given | null

export type Using = 'nothing' | 'quietly' | 'watching'

/** What a player tells about itself. */
export interface Seat {
  uses(what: Using): void
  leave(): void
}

interface Play { name: string; login: string; quiet: boolean }
interface Taken { given: Given | null }

const PING_MS = 45_000
/** Between two screens, or two previews on Home, there is a while without a player. Staying costs less than coming back. */
const LINGER_MS = 60_000
/** How long somebody who waits for a film waits for the server. */
const WAIT_MS = 2_500
/** And for the other device, which has to stop its stream first. */
const GIVE_MS = 4_000
const AGAIN_MS = [2_000, 5_000, 15_000, 60_000]
const OPEN = 1

export interface RoomOptions {
  /** The subscription in use: only its streams are in each other's way. */
  login: () => string
  /** How many streams it allows. */
  streams: () => number
  socket?: (address: string) => WebSocket
  waitMs?: number
  giveMs?: number
  againMs?: number[]
  pingMs?: number
}

export class Room {
  /** Those that play now, as far as is known. */
  readonly others = new MutableStateFlow<Other[]>([])

  private readonly seats = new Map<object, { using: Using; give: Give }>()
  private readonly playing = new Map<string, Play>()
  /** Did not answer: unplugged, most likely. They count again once they say something. */
  private readonly silent = new Set<string>()
  private socket: WebSocket | null = null
  private me = ''
  private opening: Promise<boolean> | null = null
  private failures = 0
  private told: string | null = null
  /** Something came in since the last ping. A network that went away does not say so. */
  private alive = true
  private ping: ReturnType<typeof setInterval> | null = null
  private later: ReturnType<typeof setTimeout> | null = null
  private closing: ReturnType<typeof setTimeout> | null = null
  private heard: Array<() => void> = []
  private readonly asked = new Map<string, (t: Taken) => void>()
  private readonly answered = new Set<string>()

  constructor(private readonly household: Household, private readonly o: RoomOptions) {
    household.state.subscribe((s) => {
      if (!s.on) this.close()
    })
  }

  /** A player opened; [give] is called when another device wants its stream. */
  enter(give: Give): Seat {
    const key = {}
    this.seats.set(key, { using: 'nothing', give })
    if (this.closing !== null) clearTimeout(this.closing)
    this.closing = null
    void this.connect()
    return {
      uses: (using) => {
        const seat = this.seats.get(key)
        if (!seat || seat.using === using) return
        seat.using = using
        this.tell()
      },
      leave: () => {
        if (!this.seats.delete(key)) return
        this.tell()
        if (this.seats.size > 0 || this.closing !== null) return
        this.closing = setTimeout(() => {
          this.closing = null
          if (this.seats.size === 0) this.close()
        }, LINGER_MS)
      },
    }
  }

  /** False: there are no other devices, so there is nothing to ask. */
  get possible(): boolean {
    return this.household.on
  }

  /**
   * The others that have to stop for this device to have a stream, silent pictures first. Empty when there are
   * streams to spare, or when it cannot be known now.
   */
  async inTheWay(): Promise<Other[]> {
    if (!this.possible) return []
    let ws: WebSocket | null = null
    const known = (async () => {
      if (!(await this.connect())) return false
      ws = this.socket
      const news = new Promise<void>((done) => this.heard.push(done))
      this.say({ who: true })
      await news
      return true
    })()
    if (!(await within(known, this.o.waitMs ?? WAIT_MS, false))) {
      // Asked, and no answer: this connection is dead (a phone that slept).
      if (ws !== null) this.lost(ws)
      return []
    }
    const others = this.others.value
    const quiet = others.filter((it) => it.quiet)
    const spare = Math.max(1, this.o.streams())
    return quiet.concat(others.filter((it) => !it.quiet)).slice(0, Math.max(0, others.length - spare + 1))
  }

  /** Whether somebody watches (not only a silent picture) in the way of this device, as far as is known. */
  get taken(): boolean {
    const others = this.others.value
    return others.length >= Math.max(1, this.o.streams()) && others.some((it) => !it.quiet)
  }

  /** Has [others] stop. What the one that watched was at, or null when none of them answered. */
  async take(others: Other[]): Promise<Given | null> {
    const answers = await Promise.all(others.map((it) => this.ask(it)))
    return answers.find((it) => it !== null) ?? null
  }

  private async ask(other: Other): Promise<Given | null> {
    const n = newId()
    const answer = new Promise<Taken>((done) => this.asked.set(n, done))
    this.sayTo(other.id, { ask: n, name: this.household.name })
    const taken = await within<Taken | null>(answer, this.o.giveMs ?? GIVE_MS, null)
    this.asked.delete(n)
    if (taken === null) this.silent.add(other.id)
    else this.playing.delete(other.id)
    this.publish()
    return taken?.given ?? null
  }

  // ---- The connection

  private connect(): Promise<boolean> {
    if (this.socket !== null && this.socket.readyState === OPEN) return Promise.resolve(true)
    if (this.opening === null) {
      const opening = this.open().catch(() => false)
      this.opening = opening
      void opening.then(() => {
        if (this.opening === opening) this.opening = null
      })
    }
    return this.opening
  }

  private async open(): Promise<boolean> {
    if (this.later !== null) clearTimeout(this.later)
    this.later = null
    if (!this.household.on) return false
    let way: { me: string; address: string } | null
    try {
      way = await this.household.room()
    } catch {
      this.again()
      return false
    }
    // Nobody else in the household; or the last player closed meanwhile.
    if (way === null || this.seats.size === 0) return false
    this.me = way.me
    const ws = this.o.socket ? this.o.socket(way.address) : new WebSocket(way.address)
    this.socket = ws
    return new Promise<boolean>((done) => {
      ws.onopen = () => {
        if (this.socket !== ws) return done(false)
        this.failures = 0
        this.told = null
        this.alive = true
        this.ping = setInterval(() => {
          if (!this.alive) return this.lost(ws)
          this.alive = false
          if (ws.readyState === OPEN) ws.send('ping')
        }, this.o.pingMs ?? PING_MS)
        this.tell()
        done(true)
      }
      ws.onmessage = (e) => {
        if (this.socket !== ws) return
        this.alive = true
        if (typeof e.data === 'string' && e.data !== 'pong') this.hear(e.data)
      }
      ws.onclose = () => {
        done(false)
        this.lost(ws)
      }
    })
  }

  private lost(ws: WebSocket): void {
    if (this.socket !== ws) return
    this.drop()
    try {
      ws.close()
    } catch {
      // Gone already.
    }
    this.again()
  }

  private again(): void {
    if (this.seats.size === 0 || this.later !== null || !this.household.on) return
    const waits = this.o.againMs ?? AGAIN_MS
    const wait = waits[Math.min(this.failures++, waits.length - 1)]!
    this.later = setTimeout(() => {
      this.later = null
      if (this.seats.size > 0) void this.connect()
    }, wait)
  }

  private drop(): void {
    if (this.ping !== null) clearInterval(this.ping)
    this.ping = null
    this.socket = null
    this.told = null
    this.playing.clear()
    this.silent.clear()
    this.publish()
    this.news()
  }

  /** Nothing plays here any more, or this device no longer belongs to the household. */
  close(): void {
    const ws = this.socket
    if (this.later !== null) clearTimeout(this.later)
    this.later = null
    this.failures = 0
    if (ws === null) return
    this.drop()
    try {
      ws.close()
    } catch {
      // Gone already.
    }
  }

  // ---- What is said

  private tell(): void {
    if (this.socket === null || this.socket.readyState !== OPEN) return
    const using = Array.from(this.seats.values()).map((it) => it.using)
    const play: Play | null = using.every((it) => it === 'nothing')
      ? null
      : { name: this.household.name, login: this.o.login(), quiet: using.indexOf('watching') < 0 }
    const now = JSON.stringify(play)
    // The server takes a device without news for one that plays nothing.
    if (now === (this.told ?? 'null')) return
    this.told = now
    this.say({ play: play === null ? null : this.household.lockFor('live:' + this.me, play) })
  }

  private say(m: object): void {
    if (this.socket !== null && this.socket.readyState === OPEN) this.socket.send(JSON.stringify(m))
  }

  private sayTo(id: string, m: object): void {
    this.say({ to: id, data: this.household.lockFor(`live:${this.me}:${id}`, m) })
  }

  private hear(message: string): void {
    let m: { here?: Array<{ id: string; play: string }>; from?: string; play?: string | null; data?: string; out?: boolean }
    try {
      m = JSON.parse(message)
    } catch {
      return
    }
    if (m.out) return this.close()
    if (m.here) {
      this.playing.clear()
      m.here.forEach((it) => this.learn(it.id, it.play))
      this.publish()
      this.news()
    } else if (typeof m.from === 'string' && m.play !== undefined) {
      this.silent.delete(m.from)
      this.learn(m.from, m.play)
      this.publish()
    } else if (typeof m.from === 'string' && typeof m.data === 'string') this.spoken(m.from, m.data)
  }

  private learn(id: string, locked: string | null): void {
    const play = locked === null ? null : (this.household.openFrom('live:' + id, locked) as Play | null)
    if (play !== null && typeof play.login === 'string') this.playing.set(id, play)
    else this.playing.delete(id)
  }

  private spoken(from: string, data: string): void {
    const m = this.household.openFrom(`live:${from}:${this.me}`, data) as { ask?: string; name?: string; gave?: string; given?: Given | null } | null
    if (m === null) return
    if (typeof m.gave === 'string') this.asked.get(m.gave)?.({ given: m.given ?? null })
    // Once per question: a message that comes by again stops nothing.
    else if (typeof m.ask === 'string' && !this.answered.has(m.ask)) {
      this.answered.add(m.ask)
      const by = typeof m.name === 'string' ? m.name : ''
      let given: Given | null = null
      Array.from(this.seats.values()).forEach((seat) => {
        if (seat.using === 'nothing') return
        const watched = seat.using === 'watching'
        const it = seat.give(by)
        if (watched) given = it ?? given
      })
      this.sayTo(from, { gave: m.ask, given })
    }
  }

  private publish(): void {
    const login = this.o.login()
    const now: Other[] = []
    this.playing.forEach((p, id) => {
      if (p.login === login && !this.silent.has(id)) now.push({ id, name: p.name, quiet: p.quiet === true })
    })
    if (JSON.stringify(now) !== JSON.stringify(this.others.value)) this.others.value = now
  }

  private news(): void {
    const l = this.heard
    this.heard = []
    l.forEach((done) => done())
  }
}

function within<T>(p: Promise<T>, ms: number, otherwise: T): Promise<T> {
  return new Promise<T>((done) => {
    const timer = setTimeout(() => done(otherwise), ms)
    p.then((v) => {
      clearTimeout(timer)
      done(v)
    }, () => {
      clearTimeout(timer)
      done(otherwise)
    })
  })
}

const newId = () => Math.random().toString(36).slice(2) + Date.now().toString(36)
