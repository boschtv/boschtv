/**
 * This device and the others it shares profiles and history with ("your TVs"). Everything is kept on the device
 * itself; the server (sync/README.md) only passes locked items on. When it is away, nothing here waits for it: what
 * changed meanwhile is found by comparing, and sent the next time.
 */
import { concat, fromBase64, text, toBase64, utf8 } from '../../../../sync/format/bytes'
import {
  householdKeys, joinCode, keyPair, LOGIN_ROUNDS, loginCode, loginInput, newRecoveryCode, open, random, recovery, seal, serverName, showCode, unwrapJoin, wrapForJoin,
} from '../../../../sync/format/crypto'
import { decode, encode, withMarks } from '../../../../sync/format/items'
import { hash } from '@stablelib/sha256'
import { Clock } from '../../kit/clock'
import { MutableStateFlow, type StateFlow } from '../../kit/flow'
import { openIdb, type Idb } from '../../kit/idb'
import { Mutex, reportError, type Scope } from '../../kit/scope'
import type { ProfileEntity, UserDatabase } from '../db/UserDatabase'
import { Refused, type HouseholdApi, type Member, type ServerItem } from './HouseholdApi'
import type { TitleLook } from './Homes'
import { MAX_DEVICE_NAME } from './deviceName'
import { Reconciler, type Known, type Someone, type ToSend } from './Reconciler'

/** A subscription, as far as finding a household goes. */
export interface Login { host: string; username: string; password: string }

export type Problem = null | 'offline' | 'full'

export type HouseholdState =
  /** [removed]: another device took this one out. */
  | { on: false; removed: boolean }
  /** [syncedAt]: when everything was last the same as on the server; 0 = not yet. */
  | { on: true; syncedAt: number; problem: Problem }

export type JoinStep =
  | { step: 'asking' }
  /** To be allowed on another device, which shows the same [code]. */
  | { step: 'waiting'; code: string }
  /** Allowed: getting the profiles. */
  | { step: 'loading' }
  | { step: 'done' }
  | { step: 'refused' | 'expired' | 'offline' | 'unknown' }

export interface Joining { state: StateFlow<JoinStep>; cancel(): void }

/** A device that wants to come in. */
export interface Asking { join: string; code: string; name: string; publicKey: Uint8Array }

export interface OwnDevice { id: string; name: string | null; used: number; me: boolean }
export interface Details { devices: OwnDevice[]; logins: Array<{ login: string; label: string | null }>; recovery: boolean }

export interface HouseholdOptions {
  user: UserDatabase
  titles: TitleLook
  /** What this device is called in "Your devices". */
  deviceName: () => string
  /** The subscriptions of this device, to notice a new password. */
  logins: () => readonly Login[]
  isUntouched: (p: ProfileEntity) => boolean
  /** Rows changed because of another device. */
  onChanged: () => void
  /** Series something was seen of on another device. */
  onSeries: (series: Array<[number, string]>) => Promise<void>
  idb?: Idb
  /** Milliseconds between two looks at who is asking, or whether this one may come in. */
  askEvery?: number
}

interface Me extends Member {
  key: 'me'
  /** The household key: opens everything. Never sent. */
  household: string
  /** How far the server's changes were read. */
  after: string
  syncedAt: number
  /** Came into a household that was there already, and has not had everything of it yet. */
  joining: boolean
  /** The logins this device linked, to follow a changed password. */
  linked: Array<{ host: string; username: string; code: string }>
}

const STORES = [{ name: 'meta', keyPath: 'key' }, { name: 'items', keyPath: 'id' }]
const MINUTE = 60_000
const SOON = 5_000
const REST = 1_000
const WHILE_PLAYING = 15 * MINUTE
/** Pausing again and again is passed on once in this time: the server's free requests are for everybody. */
const PAUSES = MINUTE
/** What was fetched this short ago is new enough. */
const FRESH = MINUTE / 2
const LOOK_BRISKLY = MINUTE
const LOOK_SELDOM = 5 * MINUTE
const ASK_EVERY = 3_000
const ASK_NOW_AND_THEN = 15_000
/** A page left open asks less often after a while: the server's free requests are for everybody. */
const ASK_BRISKLY = 5 * 60_000
const ASK_SELDOM = 60_000
const MAX_ITEMS = 100
const MAX_BYTES = 900_000

export class Household {
  readonly state = new MutableStateFlow<HouseholdState>({ on: false, removed: false })
  /** Devices waiting to be allowed in; kept up to date by [watchAsking]. */
  readonly asking = new MutableStateFlow<Asking[]>([])
  /** Questions that were answered here: a look that was still on its way then does not bring them back. */
  private readonly answered = new Set<string>()

  /**
   * Just come in, with somebody who may be in the household already. Nothing is shared until [answer] was given for
   * everybody; after a restart it is asked again.
   */
  readonly unsure = new MutableStateFlow<Someone | null>(null)
  private readonly answers = new Map<number, string | null>()
  /** "Not now" to who is who: not asked again by itself while the app is open. */
  readonly unsureLater = new MutableStateFlow(false)

  private me: Me | null = null
  private lock: Uint8Array = new Uint8Array(0)
  private rec: Reconciler | null = null
  private readonly busy = new Mutex()
  private timer: ReturnType<typeof setTimeout> | null = null
  private timerAt = 0
  private failures = 0
  private restedAt = -SOON
  /** When the last pause was, or will be, passed on. */
  private pausedAt = -PAUSES
  private fetchedAt = -FRESH
  private readonly codes = new Map<string, string>()

  private constructor(
    private readonly api: HouseholdApi,
    private readonly idb: Idb,
    private readonly scope: Scope,
    private readonly o: HouseholdOptions,
  ) {
    api.onTime = (now) => Clock.heard(now)
  }

  static async open(api: HouseholdApi, scope: Scope, o: HouseholdOptions): Promise<Household> {
    // A build without a server never keeps anything about this.
    if (!api.available) return new Household(api, null as unknown as Idb, scope, o)
    const idb = o.idb ?? (await openIdb({ name: 'boschtv-household', version: 1, stores: STORES }))
    const h = new Household(api, idb, scope, o)
    try {
      for (const c of await idb.getAll<{ key: string; code?: string }>('meta')) if (c.code) h.codes.set(c.key, c.code)
      const me = await idb.get<Me>('meta', 'me')
      if (me) {
        const items = await idb.getAll<Known>('items')
        h.begin(me, items)
      }
    } catch (e) {
      reportError(e)
    }
    return h
  }

  /** False in a build without a server: then nothing about this is shown. */
  get available(): boolean {
    return this.api.available
  }

  get on(): boolean {
    return this.me !== null
  }

  // ---- Coming in

  /** Whether another device already uses this subscription; null when that cannot be known now. */
  async isUsed(login: Login): Promise<boolean | null> {
    try {
      return (await this.api.lookup(await this.codeOf(login))).known
    } catch {
      return null
    }
  }

  /** The first device: its profiles are the household's. "used": another one was first, so ask to join that. */
  async create(login: Login | null): Promise<'done' | 'used' | 'offline'> {
    const key = random(32)
    const { lock } = householdKeys(key)
    const secret = toBase64(random(32))
    try {
      const code = login ? await this.codeOf(login) : undefined
      const { device } = await this.api.create({
        secret, name: sealName(lock, this.o.deviceName()), login: code, label: login ? sealName(lock, labelOf(login)) : undefined,
      })
      await this.enter({ device, secret }, key, login && code ? [linkOf(login, code)] : [], false)
      return 'done'
    } catch (e) {
      if (e instanceof Refused && e.code === 'login_taken') return 'used'
      return failed(e)
    }
  }

  /** Asks the devices of the household with [login] to be let in, and waits for that. */
  join(login: Login | null): Joining {
    const state = new MutableStateFlow<JoinStep>({ step: 'asking' })
    const secret = toBase64(random(32))
    /** The question that is on the other devices now. */
    let open: string | null = null
    // Best effort: without it the question goes away by itself after ten minutes.
    const takeBack = () => {
      if (open !== null) this.api.cancelJoin({ join: open, secret }).catch(() => {})
      open = null
    }
    const job = this.scope.launch(async (s) => {
      const pair = keyPair()
      const code = joinCode(pair.publicKey)
      try {
        const found = login ? await s.guard(this.codeOf(login)) : undefined
        // Not given up on halfway: what was asked has to be known to take it back.
        const { join } = await this.api.join({
          publicKey: toBase64(pair.publicKey), code, secret, name: this.o.deviceName().slice(0, MAX_DEVICE_NAME), login: found,
        })
        open = join
        if (!s.active) return takeBack()
        state.value = { step: 'waiting', code: showCode(code) }
        for (;;) {
          await s.delay(this.o.askEvery ?? ASK_EVERY)
          let answer
          try {
            answer = await s.guard(this.api.joinState({ join, secret }))
          } catch (e) {
            // A moment without internet: the question still stands.
            if (e instanceof Refused || !s.active) throw e
            continue
          }
          if (answer.state === 'waiting') continue
          open = null
          if (answer.state !== 'approved') {
            state.value = { step: answer.state }
            return
          }
          const theirs = fromBase64(answer.publicKey ?? '')
          const wrapped = fromBase64(answer.wrapped ?? '')
          const key = theirs && wrapped ? unwrapJoin(wrapped, theirs, pair) : null
          if (!key || !answer.device) {
            state.value = { step: 'refused' }
            return
          }
          state.value = { step: 'loading' }
          await this.enter({ device: answer.device, secret }, key, login && found ? [linkOf(login, found)] : [], true)
          state.value = { step: 'done' }
          return
        }
      } catch (e) {
        if (!s.active) return
        state.value = { step: e instanceof Refused && e.code === 'login_unknown' ? 'unknown' : 'offline' }
      }
    })
    const cancel = () => {
      job.cancel()
      takeBack()
    }
    return { state, cancel }
  }

  /** In with the recovery code, when no other device is at hand. */
  async recover(typed: string): Promise<'done' | 'unknown' | 'offline'> {
    const code = recovery(typed)
    const secret = toBase64(random(32))
    try {
      const { device, wrapped } = await this.api.recover({ recovery: code.id, secret })
      const sealed = fromBase64(wrapped)
      const key = sealed ? open(code.key, sealed, 'recovery') : null
      if (!key) return 'unknown'
      await this.enter({ device, secret }, key, [], true)
      // Only what it is called in the list: not worth failing for.
      await this.api.rename({ device, secret }, sealName(this.lock, this.o.deviceName())).catch(() => {})
      return 'done'
    } catch (e) {
      if (e instanceof Refused && e.code === 'recovery_unknown') return 'unknown'
      return failed(e)
    }
  }

  private async enter(m: Member, key: Uint8Array, linked: Me['linked'], joined: boolean): Promise<void> {
    if (this.me) await this.leave(false)
    this.unsureLater.value = false
    const me: Me = { key: 'me', device: m.device, secret: m.secret, household: toBase64(key), after: '', syncedAt: 0, joining: joined, linked }
    // First of all kept: without its key this device would be a stranger again after a restart.
    await this.idb.batch([{ op: 'clear', store: 'items' }, { op: 'put', store: 'meta', values: [me] }])
    this.begin(me, [])
    this.rec!.correctTimes(Clock.offset, Clock.now())
    await this.sync()
  }

  private begin(me: Me, items: Known[]): void {
    const key = fromBase64(me.household)
    if (!key) return
    const keys = householdKeys(key)
    this.me = me
    this.lock = keys.lock
    this.rec = new Reconciler(this.o.user, this.o.titles, keys.ids, (what) => {
      // The place a film was left at is saved just after leaving it.
      const playing = what === 'progress' && running() - this.restedAt > SOON
      this.soon(playing ? WHILE_PLAYING : what === 'progress' ? REST : SOON)
    })
    for (const k of items) this.rec.known.set(k.id, k.item && k.item.kind === 'title' ? { ...k, item: withMarks(k.item) } : k)
    this.state.value = { on: true, syncedAt: me.syncedAt, problem: null }
  }

  // ---- Going out

  /** This device goes on by itself, with a copy of everything. Throws when the server cannot be told. */
  async stop(): Promise<void> {
    const me = this.me
    if (!me) return
    await this.sync()
    await this.told(() => this.api.removeDevice(me, idOfDevice(me.device)))
    await this.leave(false)
  }

  /** Erases the household from the server; every device keeps its own copy. */
  async erase(): Promise<void> {
    const me = this.me
    if (!me) return
    await this.told(() => this.api.erase(me))
    await this.leave(false)
  }

  /** A device that was taken out already is also gone. */
  private async told(fn: () => Promise<unknown>): Promise<void> {
    try {
      await fn()
    } catch (e) {
      if (!isGone(e)) throw e
    }
  }

  private async leave(removed: boolean): Promise<void> {
    this.me = null
    this.rec?.close()
    this.rec = null
    this.lock = new Uint8Array(0)
    this.failures = 0
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = null
    this.asking.value = []
    this.unsure.value = null
    this.answers.clear()
    this.state.value = { on: false, removed }
    await this.idb.batch([{ op: 'clear', store: 'items' }, { op: 'delete', store: 'meta', keys: ['me'] }])
  }

  // ---- "Your devices"

  async details(): Promise<Details> {
    const me = this.mine()
    const o = await this.asked(() => this.api.household(me))
    return {
      devices: o.devices.map((d) => ({ id: d.id, name: this.openName(d.name), used: d.used, me: d.me })),
      logins: o.logins.map((l) => ({ login: l.login, label: this.openName(l.label) })),
      recovery: o.recovery,
    }
  }

  async remove(device: string): Promise<void> {
    const me = this.mine()
    await this.asked(() => this.api.removeDevice(me, device))
  }

  /** A new code to come in with; the one before stops working. */
  async newRecoveryCode(): Promise<string> {
    const me = this.mine()
    const code = newRecoveryCode()
    const r = recovery(code)
    await this.asked(() => this.api.setRecovery(me, { recovery: r.id, wrapped: toBase64(seal(r.key, fromBase64(me.household)!, 'recovery')) }))
    return showCode(code)
  }

  /** Looks for devices that want to come in with a subscription of this household, or with [typed], the code they show. */
  async lookForAsking(typed?: string): Promise<Asking[]> {
    const me = this.me
    if (!me) return []
    const { joins } = await this.asked(() => this.api.joins(me, typed))
    const out: Asking[] = []
    for (const j of joins) {
      const publicKey = fromBase64(j.publicKey)
      // The code comes from the key itself: a server that put another key in shows another code.
      if (publicKey && publicKey.length === 32) out.push({ join: j.join, code: showCode(joinCode(publicKey)), name: j.name, publicKey })
    }
    if (typed === undefined) this.asking.value = out.filter((it) => !this.answered.has(it.join))
    return out
  }

  /** Keeps looking while [scope] is there. [near]: "Your devices" is open, so somebody is waiting for it. */
  watchAsking(scope: Scope, near = true): void {
    scope.launch(async (s) => {
      const since = Date.now()
      for (;;) {
        await this.lookForAsking().catch(() => {})
        await s.delay(this.o.askEvery ?? (Date.now() - since < ASK_BRISKLY ? (near ? ASK_EVERY : ASK_NOW_AND_THEN) : ASK_SELDOM))
      }
    })
  }

  async approve(a: Asking): Promise<void> {
    const me = this.mine()
    const { publicKey, wrapped } = wrapForJoin(fromBase64(me.household)!, a.publicKey)
    await this.asked(() => this.api.approve(me, { join: a.join, publicKey: toBase64(publicKey), wrapped: toBase64(wrapped), name: sealName(this.lock, a.name) }))
    this.gone(a)
  }

  async refuse(a: Asking): Promise<void> {
    const me = this.mine()
    this.asking.update((l) => l.filter((it) => it.join !== a.join))
    await this.asked(() => this.api.refuse(me, a.join))
    this.gone(a)
  }

  private gone(a: Asking): void {
    this.answered.add(a.join)
    this.asking.update((l) => l.filter((it) => it.join !== a.join))
  }

  /** Makes [login] a way in as well. "used": it is another household's. */
  async link(login: Login): Promise<'done' | 'used'> {
    const me = this.mine()
    const code = await this.codeOf(login)
    try {
      await this.asked(() => this.api.link(me, { login: code, label: sealName(this.lock, labelOf(login)) }))
    } catch (e) {
      if (e instanceof Refused && e.code === 'login_taken') return 'used'
      throw e
    }
    await this.saveMe({ linked: me.linked.filter((l) => l.code !== code).concat(linkOf(login, code)) })
    return 'done'
  }

  async unlink(code: string): Promise<void> {
    const me = this.mine()
    await this.asked(() => this.api.unlink(me, code))
    await this.saveMe({ linked: me.linked.filter((l) => l.code !== code) })
  }

  /** The code [login] is known by in [Details.logins]. */
  async codeOf(login: Login): Promise<string> {
    const input = loginInput(login.host, login.username, login.password)
    const name = 'login:' + toBase64(hash(concat(input.salt, input.password)))
    let code = this.codes.get(name)
    if (code === undefined) {
      code = await slowly(login)
      this.codes.set(name, code)
      this.idb.put('meta', { key: name, code }).catch(() => {})
    }
    return code
  }

  // ---- The household's room (Room.ts)

  /** What this device is called on the others. */
  get name(): string {
    return this.o.deviceName().slice(0, MAX_DEVICE_NAME)
  }

  /** The way in, and what this device is called there. Null when there is no other device. */
  async room(): Promise<{ me: string; address: string } | null> {
    const me = this.me
    if (!me) return null
    const { ticket } = await this.asked(() => this.api.live(me))
    return ticket === null ? null : { me: idOfDevice(me.device), address: this.api.liveAddress(ticket) }
  }

  /** [about] says who tells it to whom: the server cannot pass it off as something else. */
  lockFor(about: string, value: unknown): string {
    return toBase64(seal(this.lock, utf8(JSON.stringify(value)), about))
  }

  openFrom(about: string, locked: string): unknown {
    const data = fromBase64(locked)
    const plain = data && this.me ? open(this.lock, data, about) : null
    try {
      return plain ? JSON.parse(text(plain)) : null
    } catch {
      return null
    }
  }

  // ---- Keeping up

  /** The app came on screen, or somebody else is watching now. */
  look(): void {
    if (!this.me) return
    this.failures = 0
    this.soon(0)
  }

  /** A film or episode was left. */
  rested(): void {
    this.restedAt = running()
    if (this.me && this.timer !== null && this.failures === 0) this.soon(REST)
  }

  /** A film or episode was paused, and its place saved: somebody may go on with it on another device. */
  paused(): void {
    const now = running()
    if (this.pausedAt <= now) this.pausedAt = Math.max(now + REST, this.pausedAt + PAUSES)
    this.soon(this.pausedAt - now)
  }

  /** What was watched is on screen: fetches what other devices did, unless that was done only just now. */
  freshen(): void {
    if (running() - this.fetchedAt >= FRESH) this.soon(0)
  }

  /** Keeps fetching while [scope] is there; less often when the screen is left open for longer. */
  keepFresh(scope: Scope): void {
    scope.launch(async (s) => {
      const since = running()
      for (;;) {
        if (typeof document === 'undefined' || document.visibilityState !== 'hidden') this.freshen()
        await s.delay(running() - since < ASK_BRISKLY ? LOOK_BRISKLY : LOOK_SELDOM)
      }
    })
  }

  catalogChanged(): void {
    this.rec?.catalogChanged()
    if (this.me) this.soon(SOON)
  }

  /** Waits until what is kept here is on the disk. */
  async flush(): Promise<void> {
    await this.busy.withLock(async () => {})
  }

  private soon(ms: number): void {
    if (!this.me) return
    if (this.failures > 0) ms = Math.max(ms, Math.min(60, Math.pow(2, this.failures - 1)) * MINUTE)
    const at = running() + ms
    if (this.timer !== null) {
      if (this.timerAt <= at) return
      clearTimeout(this.timer)
    }
    this.timerAt = at
    this.timer = setTimeout(() => {
      this.timer = null
      void this.sync()
    }, ms)
  }

  /** Makes everything the same here and there. Never throws: what went wrong is in [state], and it is tried again. */
  sync(): Promise<void> {
    return this.busy.withLock(async () => {
      const me = this.me
      const rec = this.rec
      if (!me || !rec) return
      this.fetchedAt = running()
      try {
        await this.pull(rec)
        if (this.rec !== rec) return
        if (this.me?.joining && !(await this.settle(rec))) {
          this.failures = 0
          this.state.value = { on: true, syncedAt: this.me!.syncedAt, problem: null }
          return
        }
        await this.reconcile(rec)
        if (this.rec !== rec) return
        await this.followPasswords()
        this.failures = 0
        await this.saveMe({ syncedAt: Clock.now() })
        this.state.value = { on: true, syncedAt: this.me!.syncedAt, problem: null }
      } catch (e) {
        if (this.rec !== rec) return
        rec.again()
        if (isGone(e)) return this.leave(true)
        // What did come in is shown all the same.
        const full = e instanceof Refused && e.code === 'household_full'
        this.failures = full ? 7 : this.failures + 1
        if (e instanceof Refused && e.status < 500 && !full && e.code !== 'slow_down') reportError(e)
        this.state.value = { on: true, syncedAt: this.me!.syncedAt, problem: full ? 'full' : 'offline' }
        this.soon(0)
      }
    })
  }

  /** [who] is the household's [other], or null for somebody else. */
  async answer(who: Someone, other: string | null): Promise<void> {
    const clear = await this.busy.withLock(async () => {
      const rec = this.rec
      if (!rec || this.unsure.value !== who) return false
      this.answers.set(who.id, other)
      return this.settle(rec)
    })
    if (clear) await this.sync()
  }

  /** Who is who, before anything is put together. False: that has to be asked first. */
  private async settle(rec: Reconciler): Promise<boolean> {
    rec.becomeFirst(this.o.isUntouched)
    const who = rec.unsure(this.answers)
    if (who === null) {
      rec.unite(this.answers)
      await this.saveMe({ joining: false })
      this.answers.clear()
      this.o.onChanged()
    }
    // The same question stays the same object: somebody may be looking at it.
    if (JSON.stringify(who) !== JSON.stringify(this.unsure.value)) this.unsure.value = who
    return who === null
  }

  private async pull(rec: Reconciler): Promise<void> {
    for (;;) {
      const me = this.me
      if (!me || this.rec !== rec) return
      const r = await this.api.pull(me, me.after)
      if (this.rec !== rec) return
      const fresh = r.items.filter((it) => (rec.known.get(it.id)?.rev ?? -1) < it.rev).map((it) => this.read(it))
      fresh.forEach((k) => rec.learn(k))
      this.me = { ...this.me!, after: r.next }
      await this.idb.batch([{ op: 'put', store: 'items', values: fresh }, { op: 'put', store: 'meta', values: [this.me] }])
      if (!r.more) return
    }
  }

  private async reconcile(rec: Reconciler): Promise<void> {
    // More than once only when another device sent the same thing at the same moment.
    for (let round = 0; round < 6; round++) {
      const out = await rec.run()
      if (out.changed) this.o.onChanged()
      if (out.series.length > 0) this.o.onSeries(out.series).catch(reportError)
      if (out.send.length === 0 || this.rec !== rec) return
      if (await this.push(rec, out.send)) return
    }
    throw new Refused('busy', 503)
  }

  /** True when all of it was taken as it is. */
  private async push(rec: Reconciler, all: ToSend[]): Promise<boolean> {
    let clean = true
    for (let i = 0; i < all.length;) {
      const batch: Array<{ id: string; base: number; data: string }> = []
      const items = new Map<string, ToSend>()
      for (let size = 0; i < all.length && batch.length < MAX_ITEMS; i++) {
        const it = all[i]!
        const data = toBase64(encode(this.lock, it.id, it.item))
        if (batch.length > 0 && size + data.length > MAX_BYTES) break
        size += data.length
        batch.push({ id: it.id, base: it.base, data })
        items.set(it.id, it)
      }
      const me = this.me
      if (!me || this.rec !== rec) return false
      const r = await this.api.push(me, batch)
      if (this.rec !== rec) return false
      const known: Known[] = r.saved.map((id) => ({ id, rev: r.rev, item: items.get(id)!.item, newer: false }))
      const lost: string[] = []
      for (const c of r.conflicts) {
        clean = false
        if (c.data === null) {
          rec.unlearn(c.id)
          lost.push(c.id)
        } else known.push(this.read(c))
      }
      known.forEach((k) => rec.learn(k))
      await this.idb.batch([{ op: 'put', store: 'items', values: known }, { op: 'delete', store: 'items', keys: lost }])
    }
    return clean
  }

  private read(it: ServerItem): Known {
    const data = fromBase64(it.data ?? '')
    const item = data ? decode(this.lock, it.id, data) : 'damaged'
    return { id: it.id, rev: it.rev, item: typeof item === 'string' ? null : item, newer: item === 'newer' }
  }

  /** The provider gave a new password: the household is found by the new one from now on. */
  private async followPasswords(): Promise<void> {
    for (const login of this.o.logins()) {
      const old = this.me?.linked.find((l) => l.host === serverName(login.host) && l.username === login.username.trim())
      if (!old) continue
      const code = await this.codeOf(login)
      if (code === old.code) continue
      if ((await this.link(login)) === 'done') await this.unlink(old.code)
      else await this.saveMe({ linked: this.me!.linked.filter((l) => l !== old) })
    }
  }

  // ---- Small things

  private mine(): Me {
    if (!this.me) throw new Error('not in a household')
    return this.me
  }

  /** A call for somebody who is looking: finds out in passing that this device was taken out. */
  private async asked<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn()
    } catch (e) {
      if (isGone(e) && this.me) await this.leave(true)
      throw e
    }
  }

  private async saveMe(change: Partial<Me>): Promise<void> {
    if (!this.me) return
    this.me = { ...this.me, ...change }
    await this.idb.put('meta', this.me)
  }

  private openName(sealed: string | null): string | null {
    const data = fromBase64(sealed ?? '')
    const plain = data ? open(this.lock, data, 'label') : null
    return plain ? text(plain) : null
  }
}

const running = () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now())
const sealName = (lock: Uint8Array, name: string) => toBase64(seal(lock, utf8(name.slice(0, MAX_DEVICE_NAME)), 'label'))
const labelOf = (login: Login) => serverName(login.host)
const linkOf = (login: Login, code: string) => ({ host: serverName(login.host), username: login.username.trim(), code })
/** "<database>.<id>" → id. */
const idOfDevice = (device: string) => device.slice(device.indexOf('.') + 1)
const isGone = (e: unknown) => e instanceof Refused && e.code === 'unknown_device'

function failed(e: unknown): 'offline' {
  if (e instanceof Refused && e.status < 500 && e.code !== 'slow_down') reportError(e)
  return 'offline'
}

/** By the TV itself where that can be: a hundred thousand rounds take an old one seconds in JavaScript. */
async function slowly(login: Login): Promise<string> {
  const subtle = typeof crypto !== 'undefined' ? crypto.subtle : undefined
  if (subtle) {
    try {
      const { password, salt } = loginInput(login.host, login.username, login.password)
      const key = await subtle.importKey('raw', password as BufferSource, 'PBKDF2', false, ['deriveBits'])
      const bits = await subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations: LOGIN_ROUNDS }, key, 128)
      return toBase64(new Uint8Array(bits))
    } catch {
      // Older TVs know some of these words and not others.
    }
  }
  // Lets the screen say that it is busy first.
  await new Promise((r) => setTimeout(r, 50))
  return loginCode(login.host, login.username, login.password)
}
