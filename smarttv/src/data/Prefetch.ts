import { MutableStateFlow, type StateFlow } from '../kit/flow'
import { Scope, orDefault, orNull } from '../kit/scope'
import { isBlank } from '../kit/strings'
import type { AppDatabase } from './db/AppDatabase'
import { KIND_MOVIE } from './db/Entities'
import { backdrop, toCard, type Card, type Catalog } from './Catalog'
import type { Trends } from './Trends'
import { Watching } from './Watching'

/**
 * A queue nobody ever fills up (Kotlin's `Channel.UNLIMITED`): items go in with [send], and the one loop that
 * reads waits in [receive] until there is one.
 */
class Inbox<T> {
  private readonly items: T[] = []
  private waiting: (() => void) | null = null

  send(item: T): void {
    this.items.push(item)
    this.wake()
  }

  tryReceive(): T | null {
    const item = this.items.shift()
    return item === undefined ? null : item
  }

  /** Called when something arrives; the reader sets it while it waits. */
  onItem(fn: (() => void) | null): void {
    this.waiting = fn
  }

  private wake(): void {
    const fn = this.waiting
    this.waiting = null
    if (fn) fn()
  }
}

/** Waits until one of [inboxes] has something, and gives the first of the first one that has (Kotlin's `select`, in order). */
async function receiveAny<T>(s: Scope, ...inboxes: Inbox<T>[]): Promise<T> {
  for (;;) {
    s.ensureActive()
    for (const box of inboxes) {
      const item = box.tryReceive()
      if (item !== null) return item
    }
    await new Promise<void>((resolve) => {
      const withdraw = s.invokeOnCancel(resolve)
      const done = (): void => {
        withdraw()
        inboxes.forEach((b) => b.onItem(null))
        resolve()
      }
      inboxes.forEach((b) => b.onItem(done))
    })
  }
}

/**
 * Fills in what the big area above the rows shows (description, picture, genres) just before it is
 * needed, instead of for the whole catalog in advance: the tile you rest on, then the next few in its
 * row. Only titles that lack something are asked about, one request at a time, and nothing is asked
 * while focus keeps moving. What is found is stored, so every title is asked about once.
 */
export class Prefetch {
  private readonly wanted = new MutableStateFlow<string[]>([])
  private readonly _filled = new MutableStateFlow<ReadonlyMap<string, Card>>(new Map())
  /** Tiles completed since their row was built, by key: shown instead of the row's own copy. */
  readonly filled: StateFlow<ReadonlyMap<string, Card>> = this._filled

  /** [keys]: the selected tile first, then the ones after it. Replaces what was wanted before. */
  want(keys: string[]): void {
    this.wanted.value = keys
  }

  private readonly _posters = new MutableStateFlow<ReadonlyMap<string, string>>(new Map())
  /** Posters found for tiles that had none, by key: kept until the rows are built again with them. */
  readonly posters: StateFlow<ReadonlyMap<string, string>> = this._posters

  private readonly posterless = new Inbox<string[]>()
  private readonly artless = new Inbox<string>()
  private readonly askedArt = new Set<string>()

  private readonly artNow = new Inbox<string>()
  private readonly askedArtNow = new Set<string>()
  private readonly asked = new Set<string>()

  constructor(
    scope: Scope,
    private readonly db: AppDatabase,
    private readonly catalog: Catalog,
    private readonly trends: Trends,
  ) {
    scope.launch((s) => this.fillPosters(s))
    scope.launch((s) => this.fillArt(s))
    // collectLatest: a new list of wanted keys drops the one being worked on.
    let current: Scope | null = null
    const stop = this.wanted.collect((keys) => {
      if (current) current.cancel()
      current = scope.launch((s) => this.fillWanted(s, keys))
    })
    scope.invokeOnCancel(stop)
  }

  /**
   * A title whose wide picture is not known yet: looked up at TMDB, once; shown via [filled]. [soon]: one
   * the ring is on or about to reach, looked up before the rest of the rows.
   */
  needArt(key: string, soon: boolean = false): void {
    if (soon) {
      if (!this.askedArtNow.has(key)) {
        this.askedArtNow.add(key)
        this.artNow.send(key)
      }
    } else if (!this.askedArt.has(key)) {
      this.askedArt.add(key)
      this.artless.send(key)
    }
  }

  /** Tiles on screen without a poster: looked up at TMDB right away, each once, so they do not stay blank. */
  needPosters(keys: readonly string[]): void {
    const fresh = keys.filter((k) => {
      if (this.asked.has(k)) return false
      this.asked.add(k)
      return true
    })
    if (fresh.length > 0) this.posterless.send(fresh)
  }

  private async fillPosters(s: Scope): Promise<void> {
    for (;;) {
      const keys = await receiveAny(s, this.posterless)
      for (const key of keys) {
        await s.guard(Watching.awaitIdle())
        // Also when it was looked up already, after its row was built: the poster is stored then.
        await orNull(() => this.trends.lookUpOne(key))
        const found = await orNull(async () => {
          const t = await this.catalog.title(key)
          return t ? toCard(t).poster : null
        })
        if (found === null || isBlank(found)) continue
        const next = new Map(this._posters.value)
        next.set(key, found)
        this._posters.value = next
      }
    }
  }

  private async fillArt(s: Scope): Promise<void> {
    for (;;) {
      // The tiles the ring is about to reach first; the rest of the rows after them.
      const key = await receiveAny(s, this.artNow, this.artless)
      await s.guard(Watching.awaitIdle())
      const title = await orNull(() => this.db.catalog().title(key))
      if (!title) continue
      if (title.tCard !== null) continue // found already (asked twice: soon and later)
      if (await orDefault(false, () => this.trends.lookUpOne(key))) {
        const t = await this.catalog.title(key)
        if (!t) continue
        this.addFilled(key, toCard(t))
      }
    }
  }

  private async fillWanted(s: Scope, keys: readonly string[]): Promise<void> {
    await s.delay(350) // still moving through the row: nothing yet
    for (const key of keys) {
      s.ensureActive()
      if (await orDefault(false, () => this.fill(s, key))) {
        const t = await s.guard(this.catalog.title(key))
        if (!t) continue
        this.addFilled(key, toCard(t))
      }
    }
  }

  private addFilled(key: string, card: Card): void {
    const old = this._filled.value
    const next = new Map(old.size > 3000 ? [] : old)
    next.set(key, card)
    this._filled.value = next
  }

  /** True when something new was stored for [key]. */
  private async fill(s: Scope, key: string): Promise<boolean> {
    const t = await s.guard(this.db.catalog().title(key))
    if (!t) return false
    let changed = await s.guard(this.trends.lookUpOne(key))
    // A film whose description or picture TMDB could not give: the provider's own page, once.
    const now = changed ? ((await s.guard(this.db.catalog().title(key))) ?? t) : t
    const noPlot = (now.lPlot ?? now.dPlot ?? now.pPlot) === null
    if (now.kind === KIND_MOVIE && now.enriched === 0 && (noPlot || backdrop(now) === null)) {
      const fetched = await orNull(async () => {
        await this.catalog.fetchMovie(now)
        return true
      })
      if (fetched) changed = true
    }
    return changed
  }
}
