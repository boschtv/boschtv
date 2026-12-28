/** The calls of the sync server (sync/README.md). Nothing here knows what is in the items it sends and gets. */
import { Http, HttpError } from '../../kit/http'
import type { Scope } from '../../kit/scope'

/** The server said no; [code] is its own word for why ("slow_down", "login_taken"). */
export class Refused extends Error {
  constructor(readonly code: string, readonly status: number) {
    super(code)
    this.name = 'Refused'
  }
}

/** What a device shows who it is with. */
export interface Member { device: string; secret: string }

export interface ServerItem { id: string; rev: number; data: string | null }
export interface Waiting { join: string; code: string; name: string; publicKey: string; expires: number }
export interface JoinState { state: 'waiting' | 'approved' | 'refused' | 'expired'; device?: string; publicKey?: string; wrapped?: string }
export interface Overview {
  devices: Array<{ id: string; name: string | null; created: number; used: number; me: boolean }>
  logins: Array<{ login: string; label: string | null }>
  recovery: boolean
}

export class HouseholdApi {
  /** Called with the server's time on every answer that says it. */
  onTime: (now: number) => void = () => {}

  constructor(
    private readonly http: Http,
    private readonly url: string,
    private readonly appKey: string,
  ) {}

  get available(): boolean {
    return this.url !== ''
  }

  private async call<T>(name: string, body: object, scope?: Scope): Promise<T> {
    let answer: (T & { now?: number }) | null
    try {
      // As plain text with everything in the body: a browser then asks the server nothing beforehand, and no
      // key ends up in an address or a log.
      const r = await this.http.post(`${this.url.replace(/\/+$/, '')}/v1/${name}`, {
        body: JSON.stringify({ ...body, app: this.appKey }), headers: { 'Content-Type': 'text/plain' }, timeoutMs: 20_000, scope,
      })
      answer = await r.json<T & { now?: number }>()
    } catch (e) {
      if (e instanceof HttpError) throw new Refused(reason(e.body), e.status)
      throw e
    }
    if (answer === null || typeof answer !== 'object') throw new Refused('bad_answer', 200)
    if (typeof answer.now === 'number') this.onTime(answer.now)
    return answer
  }

  // ---- Not in a household yet

  lookup = (login: string, scope?: Scope) => this.call<{ known: boolean }>('lookup', { login }, scope)
  create = (b: { secret: string; name?: string; login?: string; label?: string }) => this.call<{ device: string }>('create', b)
  join = (b: { publicKey: string; code: string; secret: string; name: string; login?: string }) => this.call<{ join: string; expires: number }>('join', b)
  joinState = (b: { join: string; secret: string }) => this.call<JoinState>('joinState', b)
  cancelJoin = (b: { join: string; secret: string }) => this.call<object>('cancelJoin', b)
  recover = (b: { recovery: string; secret: string }) => this.call<{ device: string; wrapped: string }>('recover', b)

  // ---- In one

  pull = (m: Member, after: string) => this.call<{ items: ServerItem[]; next: string; more: boolean }>('pull', { ...who(m), after })
  push = (m: Member, items: Array<{ id: string; base: number; data: string }>) =>
    this.call<{ rev: number; saved: string[]; conflicts: ServerItem[] }>('push', { ...who(m), items })
  joins = (m: Member, code?: string) => this.call<{ joins: Waiting[] }>('joins', { ...who(m), code })
  approve = (m: Member, b: { join: string; publicKey: string; wrapped: string; name?: string }) => this.call<object>('approve', { ...who(m), ...b })
  refuse = (m: Member, join: string) => this.call<object>('refuse', { ...who(m), join })
  setRecovery = (m: Member, b: { recovery: string; wrapped: string }) => this.call<object>('setRecovery', { ...who(m), ...b })
  household = (m: Member) => this.call<Overview>('household', who(m))
  rename = (m: Member, name: string) => this.call<object>('rename', { ...who(m), name })
  removeDevice = (m: Member, id: string) => this.call<object>('removeDevice', { ...who(m), id })
  link = (m: Member, b: { login: string; label?: string }) => this.call<object>('link', { ...who(m), ...b })
  unlink = (m: Member, login: string) => this.call<object>('unlink', { ...who(m), login })
  erase = (m: Member) => this.call<object>('erase', who(m))
  /** A way into the household's room, for once; null when there is no other device. */
  live = (m: Member) => this.call<{ ticket: string | null }>('live', who(m))

  /** Where the room of [ticket] is. */
  liveAddress(ticket: string): string {
    return `${this.url.replace(/\/+$/, '').replace(/^http/, 'ws')}/v1/live/${ticket}`
  }
}

/** Only these two: what is kept about a device holds its keys too. */
const who = (m: Member): Member => ({ device: m.device, secret: m.secret })

function reason(body: string): string {
  try {
    const code = (JSON.parse(body) as { error?: unknown }).error
    return typeof code === 'string' ? code : 'unknown'
  } catch {
    return 'unknown'
  }
}
