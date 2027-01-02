import { Service } from '../core/Taxonomy'
import { orNull } from '../kit/scope'
import { Card } from './Catalog'
import type { Soon } from './EpisodeDates'
import type { KeyValue } from './KeyValue'
import { HomeRow, RowStyle } from './Recommender'

/** Under this name: when each page was kept. */
const TIMES = 'home-times'

/*
 * Android keeps one JSON file per name in the app's cache folder (`Context.cacheDir/home`); here the same JSON text
 * is kept in a [KeyValue] store under "home:<name>", so the constructor takes that instead of a `Context`.
 */

/**
 * The home rows as they were last shown, per subscription, profile and page, so the app opens on them at
 * once while the fresh ones are worked out (on a slow TV box that takes a moment). Only what a tile shows
 * is kept; a stored file that cannot be read is simply ignored.
 */
export class HomeCache {
  constructor(private readonly store: KeyValue) {}

  private key(name: string): string {
    return 'home:' + name
  }

  async load(name: string): Promise<HomeRow[] | null> {
    try {
      const text = await this.store.get<string>(this.key(name))
      if (typeof text !== 'string') return null
      const rows = JSON.parse(text) as unknown
      if (!Array.isArray(rows)) return null
      return rows.map((o) => this.row(o as Record<string, unknown>))
    } catch (_e) {
      return null
    }
  }

  async save(name: string, rows: readonly HomeRow[]): Promise<void> {
    try {
      await this.store.set(this.key(name), JSON.stringify(rows.map((r) => this.json(r))))
      await this.store.set(TIMES, { ...(await this.times()), [name]: Date.now() })
    } catch (_e) {
      // Nothing is lost: the rows are worked out again.
    }
  }

  /** Whether [name] was kept less than [ageMs] ago. */
  async kept(name: string, ageMs: number, now: number = Date.now()): Promise<boolean> {
    const at = (await this.times())[name]
    return at !== undefined && now - at >= 0 && now - at < ageMs
  }

  /** Forgets the pages of [subscription]: another provider has other titles. */
  async forget(subscription: number): Promise<void> {
    const times = await this.times()
    for (const name of Object.keys(times)) {
      if (name.indexOf('s' + subscription + '-') !== 0) continue
      delete times[name]
      await orNull(() => this.store.remove(this.key(name)))
    }
    await orNull(() => this.store.set(TIMES, times))
  }

  /** When each page was kept (Android asks the file). */
  private async times(): Promise<Record<string, number>> {
    return { ...((await orNull(() => this.store.get<Record<string, number>>(TIMES))) ?? {}) }
  }

  private json(r: HomeRow): Record<string, unknown> {
    return { id: r.id, title: r.title, style: r.style.name, services: r.services.map((s) => s.name), cards: r.cards.map((c) => this.cardJson(c)), ...(r.note !== null ? { note: r.note } : {}), ...(r.start > 0 ? { start: r.start } : {}) }
  }

  private cardJson(c: Card): Record<string, unknown> {
    const o: Record<string, unknown> = { key: c.key, kind: c.kind, title: c.title }
    if (c.year !== null) o.year = c.year
    if (c.poster !== null) o.poster = c.poster
    if (c.backdrop !== null) o.backdrop = c.backdrop
    o.rating = c.rating
    o.genres = c.genres
    o.services = c.services
    o.flags = c.flags
    o.lang = c.lang
    o.addedTs = c.addedTs
    if (c.plot !== null) o.plot = c.plot
    if (c.progress !== null) o.progress = c.progress
    if (c.label !== null) o.label = c.label
    if (c.wideImage !== null) o.wideImage = c.wideImage
    if (c.logo !== null) o.logo = c.logo
    if (c.soon !== null) o.soon = c.soon
    return o
  }

  private row(o: Record<string, unknown>): HomeRow {
    const services = (o.services as unknown[]).map((n) => Service.entries.find((s) => s.name === n)).filter((s): s is Service => s !== undefined)
    const cards = (o.cards as Array<Record<string, unknown>>).map((c) => this.card(c))
    // `RowStyle.valueOf` throws for a style it does not know, which makes the whole file unreadable.
    const style = RowStyle.entries.find((it) => it.name === req(o, 'style'))
    if (!style) throw new Error('unknown row style')
    return new HomeRow(req(o, 'id'), req(o, 'title'), cards, style, services, null, typeof o.note === 'string' && o.note !== '' ? o.note : null,
      typeof o.start === 'number' ? Math.min(Math.max(o.start, 0), Math.max(cards.length - 1, 0)) : 0)
  }

  /** `optString(x).ifEmpty { null }`: missing and empty are the same. */
  private text(o: Record<string, unknown>, k: string): string | null {
    const v = o[k]
    return typeof v === 'string' && v !== '' ? v : null
  }

  private card(o: Record<string, unknown>): Card {
    return new Card(
      req(o, 'key'), num(o, 'kind'), req(o, 'title'),
      'year' in o ? num(o, 'year') : null,
      this.text(o, 'poster'), this.text(o, 'backdrop'),
      num(o, 'rating'), num(o, 'genres'), num(o, 'services'), num(o, 'flags'), num(o, 'lang'), num(o, 'addedTs'),
      this.text(o, 'plot'),
      'progress' in o ? num(o, 'progress') : null,
      this.text(o, 'label'), this.text(o, 'wideImage'),
      'logo' in o ? req(o, 'logo') : null,
      null, null,
      (o.soon as Soon | undefined) ?? null,
    )
  }
}

/** `getString`: the field must be there and be text. */
function req(o: Record<string, unknown>, k: string): string {
  const v = o[k]
  if (typeof v !== 'string') throw new Error('missing ' + k)
  return v
}

/** `getInt` / `getLong` / `getDouble`: the field must be there and be a number. */
function num(o: Record<string, unknown>, k: string): number {
  const v = o[k]
  if (typeof v !== 'number') throw new Error('missing ' + k)
  return v
}
