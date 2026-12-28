import { reportError } from '../kit/scope'

/**
 * An answer that is looked up again once it is older than [keep], once for everyone who asks meanwhile. When the
 * lookup fails the last answer stays, and it is tried again after [retry]. Never throws.
 */
export class Latest<T> {
  private looking: Promise<T> | null = null
  private last: { value: T; until: number; ok: boolean } | null = null

  constructor(
    private readonly keep: number,
    private readonly retry: number,
    private readonly none: T,
    private readonly load: (now: number) => Promise<T>,
  ) {}

  /** The last answer, however old, without waiting. */
  get known(): T {
    return this.last === null ? this.none : this.last.value
  }

  /** Whether the last lookup gave an answer: if not, it is worth asking again soon. */
  get settled(): boolean {
    return this.last !== null && this.last.ok
  }

  async get(now: number): Promise<T> {
    if (this.last !== null && now < this.last.until) return this.last.value
    if (this.looking === null) this.looking = this.look(now)
    return this.looking
  }

  private async look(now: number): Promise<T> {
    let value: T
    let ok = true
    try {
      value = await this.load(now)
    } catch (e) {
      reportError(e)
      value = this.known
      ok = false
    }
    this.last = { value, until: now + (ok ? this.keep : this.retry), ok }
    this.looking = null
    return value
  }
}
