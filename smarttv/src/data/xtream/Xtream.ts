import { Http, HttpError, NetworkError, TimeoutError } from '../../kit/http'
import { Scope, TimeSlicer } from '../../kit/scope'
import { removeSuffix, isBlank, ifBlank, pad } from '../../kit/strings'
import { t } from '../../ui/Texts'
import { JsonObj, asObj } from '../../core/Json'
import { JsonItemReader } from './JsonStream'

// A browser may not set the User-Agent header, so this is only kept for the day a platform can send it.
export const USER_AGENT = 'BoschTV/2.0 (Android TV)'

/** The IPTV line the user logged in with. */
export class Source {
  constructor(
    readonly host: string = '',
    readonly username: string = '',
    readonly password: string = '',
  ) {}

  get isConfigured(): boolean {
    return !isBlank(this.host) && !isBlank(this.username) && !isBlank(this.password)
  }

  /** A copy with some fields changed (`copy(password = "new")`). */
  copy(change: Partial<Pick<Source, 'host' | 'username' | 'password'>>): Source {
    return new Source(change.host ?? this.host, change.username ?? this.username, change.password ?? this.password)
  }

  equals(other: Source): boolean {
    return this.host === other.host && this.username === other.username && this.password === other.password
  }

  live(streamId: number, ext: string): string {
    return `${this.host}/live/${this.username}/${this.password}/${streamId}.${ext}`
  }

  movie(streamId: number, ext: string | null | undefined): string {
    return `${this.host}/movie/${this.username}/${this.password}/${streamId}.${ifBlank(ext ?? '', () => 'mp4')}`
  }

  /**
   * Catch-up: a programme that already started (or ended), as a seekable stream. The start time is
   * written in the provider's server zone ([zone], from the account info; Europe/Amsterdam if unknown).
   */
  timeshift(streamId: number, startMs: number, minutes: number, zone: string | null = null): string {
    const start = formatInZone(startMs, zone)
    return `${this.host}/timeshift/${this.username}/${this.password}/${minutes}/${start}/${streamId}.m3u8`
  }

  episode(episodeId: string, ext: string | null | undefined): string {
    return `${this.host}/series/${this.username}/${this.password}/${episodeId}.${ifBlank(ext ?? '', () => 'mp4')}`
  }

  static of(host: string, username: string, password: string): Source {
    return new Source(Source.normalizeHost(host), username.trim(), password.trim())
  }

  static normalizeHost(raw: string): string {
    let h = removeSuffix(raw.trim(), '/')
    if (h !== '' && h.indexOf('http://') !== 0 && h.indexOf('https://') !== 0) h = 'http://' + h
    return h
  }
}

/**
 * "yyyy-MM-dd:HH-mm" of [ms] on the wall clock of [zone] (java.time.ZoneId). A zone the TV does not know
 * is Europe/Amsterdam, like Kotlin's `runCatching { ZoneId.of(it) }`. Written with plain toLocale
 * formatting because `Intl.DateTimeFormat.formatToParts` does not exist on 2018 TVs.
 */
export function formatInZone(ms: number, zone: string | null): string {
  const read = (tz: string): number[] | null => {
    try {
      const text = new Intl.DateTimeFormat('en-US', {
        timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
      }).format(new Date(ms))
      // "12/17/2026, 21:05": month, day, year, hour, minute. Midnight may come as 24.
      const m = /(\d+)\D+(\d+)\D+(\d+)\D+(\d+)\D+(\d+)/.exec(text)
      return m ? [Number(m[3]), Number(m[1]), Number(m[2]), Number(m[4]) % 24, Number(m[5])] : null
    } catch (_e) {
      return null
    }
  }
  const p = (zone ? read(zone) : null) ?? read('Europe/Amsterdam')
  if (!p) {
    // No time zone support at all: UTC is at least a real time.
    const d = new Date(ms)
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}:${pad(d.getUTCHours())}-${pad(d.getUTCMinutes())}`
  }
  return `${p[0]}-${pad(p[1])}-${pad(p[2])}:${pad(p[3])}-${pad(p[4])}`
}

export interface Account {
  active: boolean
  message: string
  expiresAt: number | null
  maxConnections: number
  trial: boolean
  formats: string[]
  /** The provider server's time zone, e.g. "Europe/Amsterdam"; catch-up addresses use it. */
  timezone: string | null
}

/** Kotlin's java.io.IOException: a line, a server or an answer that did not work out. */
export class IOException extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'IOException'
  }
}

export class AuthException extends IOException {
  constructor(message: string) {
    super(message)
    this.name = 'AuthException'
  }
}

export interface XCategory {
  id: string
  name: string
}

type Extra = ReadonlyArray<readonly [string, string]>

/** Xtream Codes `player_api.php` client. Large lists are streamed item by item, never held as one blob. */
export class XtreamClient {
  constructor(private readonly http: Http) {}

  private url(src: Source, action: string | null, extra: Extra = []): string {
    let q = 'username=' + encodeURIComponent(src.username) + '&password=' + encodeURIComponent(src.password)
    if (action !== null) q += '&action=' + encodeURIComponent(action)
    extra.forEach(([k, v]) => {
      q += '&' + encodeURIComponent(k) + '=' + encodeURIComponent(v)
    })
    return `${src.host}/player_api.php?${q}`
  }

  /** What `if (!resp.isSuccessful) throw IOException(...)` does. */
  private async asked<T>(call: () => Promise<T>): Promise<T> {
    try {
      return await call()
    } catch (e) {
      if (e instanceof HttpError) throw new IOException(t('err_server', e.status))
      throw e
    }
  }

  /** The whole answer as one JSON object; an empty or unreadable answer is null (Kotlin's lenient reader gave `empty`). */
  private async getObj(url: string, scope?: Scope): Promise<JsonObj | null> {
    const text = await this.asked(() => this.http.text(url, { scope }))
    if (isBlank(text)) return null
    try {
      return asObj(JSON.parse(text))
    } catch (_e) {
      return null
    }
  }

  async account(src: Source, scope?: Scope): Promise<Account> {
    const root = await this.getObj(this.url(src, null), scope)
    const u = root?.obj('user_info')
    if (!root || !u) throw new AuthException(t('err_invalid'))
    if (u.int('auth') === 0) throw new AuthException(t('err_login'))
    const status = (u.str('status') ?? '').toLowerCase()
    const exp = u.long('exp_date')
    const expired = status === 'expired' || status === 'disabled' || status === 'banned' || (exp !== null && exp * 1000 <= Date.now())
    const zone = root.obj('server_info')?.str('timezone')
    return {
      active: !expired,
      message: expired ? t('err_expired') : t('active'),
      expiresAt: exp === null ? null : exp * 1000,
      maxConnections: u.int('max_connections') ?? 1,
      trial: u.bool('is_trial'),
      formats: u.list('allowed_output_formats').filter((x): x is string => typeof x === 'string'),
      timezone: zone && !isBlank(zone) ? zone : null,
    }
  }

  async categories(src: Source, action: string, scope?: Scope): Promise<XCategory[]> {
    const out: XCategory[] = []
    await this.forEach(src, action, [], (o) => {
      const id = o.str('category_id')
      if (id === null) return
      const name = o.str('category_name')
      if (name === null) return
      out.push({ id, name })
    }, scope)
    return out
  }

  /**
   * Streams a top-level JSON array (or id-keyed object) and hands each element to [onItem], giving the
   * screen a turn now and then ([slice]). [extra] are more query parameters (Kotlin: the vararg pairs).
   */
  forEach(src: Source, action: string, onItem: (o: JsonObj) => void | Promise<void>, scope?: Scope): Promise<number>
  forEach(src: Source, action: string, extra: Extra, onItem: (o: JsonObj) => void | Promise<void>, scope?: Scope, slice?: TimeSlicer): Promise<number>
  async forEach(
    src: Source,
    action: string,
    a: Extra | ((o: JsonObj) => void | Promise<void>),
    b?: ((o: JsonObj) => void | Promise<void>) | Scope,
    c?: Scope,
    slice: TimeSlicer = new TimeSlicer(),
  ): Promise<number> {
    const extra: Extra = typeof a === 'function' ? [] : a
    const onItem = (typeof a === 'function' ? a : b) as (o: JsonObj) => void | Promise<void>
    const scope = (typeof a === 'function' ? b : c) as Scope | undefined
    const reader = new JsonItemReader()
    let count = 0
    await this.asked(() =>
      this.http.stream(this.url(src, action, extra), async (text) => {
        for (const raw of reader.push(text)) {
          if (slice.due()) await slice.rest()
          if (scope) scope.ensureActive()
          count++
          await onItem(new JsonObj(raw))
        }
      }, { scope }),
    ).catch((e) => {
      // The line broke before the length the provider had promised: said below, as any other cut.
      if (!(e instanceof NetworkError) || e instanceof TimeoutError || !reader.cutOff) throw e
    })
    if (reader.cutOff) throw new Error(t('incomplete_list'))
    return count
  }

  /**
   * The provider's whole programme guide as one XMLTV file, handed to [block] as text pieces: [block] gets
   * a function that reads the body piece by piece (see HttpResponse.stream). [encoding] is for a guide that
   * is not UTF-8.
   */
  async xmltv<T>(src: Source, block: (read: (onChunk: (text: string) => void | Promise<void>) => Promise<void>) => Promise<T>, scope?: Scope, encoding?: string): Promise<T> {
    const url = `${src.host}/xmltv.php?username=${encodeURIComponent(src.username)}&password=${encodeURIComponent(src.password)}`
    const res = await this.asked(() => this.http.get(url, { scope, encoding }))
    try {
      return await block((onChunk) => res.stream(onChunk, encoding))
    } finally {
      res.close()
    }
  }

  obj(src: Source, action: string, extra: Extra = [], scope?: Scope): Promise<JsonObj | null> {
    return this.getObj(this.url(src, action, extra), scope)
  }
}
