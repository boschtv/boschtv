/**
 * Subtitles from OpenSubtitles, for a film or episode whose own file has none in the viewer's language.
 * Searching is free; each download counts against a daily limit that belongs to the household (per IP
 * address without an account), not to the app's key. So every download is kept on the TV and never
 * fetched twice, and once the limit is reached nothing is asked until it resets.
 * Without an API key in the build ([apiKey] empty) it is switched off.
 *
 * Where this differs from Kotlin:
 *  - `dir: File` is an IndexedDB ([Idb], opened with [SUBTITLE_STORES]): the text of each file by name in
 *    `srt`, and what is known about it (frame rate, release, last used) in `meta`. The name is the
 *    content key and language as they are (Kotlin hashes them to make a file name).
 *  - `prefs: SharedPreferences` is a [KeyValue], which is asynchronous. The values this class reads at
 *    once ([enabled], [on], [account], [noneLeftUntil]) are copied into memory when it is made: they are
 *    right after [ready]. [offset] and [setOffset] read and write the store, so they are `async`.
 *  - A browser cannot set `User-Agent`. OpenSubtitles answers a preflight with `X-User-Agent` in its list of
 *    allowed headers (checked on api.opensubtitles.com), so the app name goes in that header.
 *  - The subtitle file itself comes from another host (dl.opensubtitles.org) that allows only the plain headers:
 *    that request carries none, or the browser would refuse it.
 *  - The files are plain text (an .srt behind the link, which the browser unpacks if the server gzips it):
 *    Kotlin does no unzipping either, so nothing to add for Chromium 53.
 *  - Logging out sends no `DELETE /logout`: [Http] only does GET and POST. The session token is dropped here
 *    and expires by itself on OpenSubtitles' side.
 */
import { SubCandidate } from '../core/SubtitlePick'
import { SubtitleCues } from '../core/SubtitleCues'
import { type JsonObj, asObj } from '../core/Json'
import { KEnum } from '../core/Kt'
import { MutableStateFlow, type StateFlow } from '../kit/flow'
import { Http, HttpError } from '../kit/http'
import type { Idb } from '../kit/idb'
import { Cancelled, orNull } from '../kit/scope'
import { sorted, sortedByDescending } from '../kit/collections'
import { isBlank, substringBefore } from '../kit/strings'
import type { KeyValue } from './KeyValue'

/** What to find subtitles for. [contentKey]: the film's title key, or the series key with season and episode. */
export interface SubtitleWanted {
  contentKey: string
  tmdbId: string | null
  episode: boolean
  name: string
  year: number | null
  season: number
  number: number
  /** The viewer's language, as the TV names it ("nl"). */
  language: string
}

export function SubtitleWanted(init: Omit<SubtitleWanted, 'season' | 'number'> & Partial<Pick<SubtitleWanted, 'season' | 'number'>>): SubtitleWanted {
  return { season: 0, number: 0, ...init }
}

/** Subtitles kept on the TV: the lines, and the frame rate they were made for. */
export class SavedSubtitles {
  constructor(
    readonly cues: SubtitleCues,
    readonly fps: number | null,
    readonly release: string,
  ) {}
}

/** How a sign-in to OpenSubtitles went. */
export class SignIn extends KEnum<'OK' | 'WRONG' | 'FAILED'> {
  static readonly entries: SignIn[] = []
  private constructor(name: 'OK' | 'WRONG' | 'FAILED') {
    super(name, SignIn.entries.length)
    SignIn.entries.push(this)
  }
  static readonly OK = new SignIn('OK')
  static readonly WRONG = new SignIn('WRONG')
  static readonly FAILED = new SignIn('FAILED')
}

/** Downloads left today and the day's allowance, as OpenSubtitles counts them for the signed-in account. */
export class Quota {
  constructor(
    readonly remaining: number,
    readonly allowed: number,
  ) {}
}

class DownloadDone {
  readonly kind = 'Done' as const
  constructor(readonly saved: SavedSubtitles) {}
}

export const DownloadResult = {
  Done: DownloadDone,
  /** Today's downloads are used up (5 a day without an account). */
  NoneLeft: { kind: 'NoneLeft' } as const,
  Failed: { kind: 'Failed' } as const,
}
export type DownloadResult = DownloadDone | typeof DownloadResult.NoneLeft | typeof DownloadResult.Failed

/** The stores [OnlineSubtitles] wants in its IndexedDB: `openIdb({ name: 'boschtv-subtitles', version: 1, stores: SUBTITLE_STORES })`. */
export const SUBTITLE_STORES = [
  { name: 'srt', keyPath: 'name' },
  { name: 'meta', keyPath: 'name' },
]

interface SrtRow {
  name: string
  text: string
}

interface MetaRow {
  name: string
  fps: number | null
  release: string
  fileId: number
  /** Last used (ms since 1970): the ones used longest ago are dropped first. */
  modified: number
}

const BASE = 'https://api.opensubtitles.com/api/v1'
const NONE_LEFT_UNTIL = 'none_left_until'
const OFFSET = 'offset:'
const OFF = 'off'
const USER = 'account_user'
const PASS = 'account_pass'
const TOKEN = 'account_token'
const HOST = 'account_host'
const KEEP = 300
/** Keys in the store start with this, so the store can be shared. */
const PREFIX = 'subs.'

export class OnlineSubtitles {
  static readonly BASE = BASE

  private readonly _on = new MutableStateFlow(true)
  /** Downloading is switched on (Settings). */
  readonly on: StateFlow<boolean> = this._on

  private readonly _account = new MutableStateFlow<string | null>(null)
  /**
   * The viewer's own OpenSubtitles account (its username), or null: downloads then count against that
   * account (20 a day for a free one) instead of the household's anonymous 5. The password is kept on the
   * TV only to sign in again when OpenSubtitles lets the session expire.
   */
  readonly account: StateFlow<string | null> = this._account

  private readonly found = new Map<string, SubCandidate[]>()
  private left = 0

  /** Settled when the saved settings are read; [enabled], [on], [account] and [noneLeftUntil] are right from then on. */
  readonly ready: Promise<void>

  constructor(
    private readonly http: Http,
    private readonly files: Idb,
    private readonly prefs: KeyValue,
    private readonly apiKey: string,
    private readonly userAgent: string,
  ) {
    this.ready = this.load()
  }

  private async load(): Promise<void> {
    this._on.value = !((await this.prefs.get<boolean>(PREFIX + OFF)) ?? false)
    this._account.value = (await this.prefs.get<string>(PREFIX + USER)) ?? null
    this.left = (await this.prefs.get<number>(PREFIX + NONE_LEFT_UNTIL)) ?? 0
  }

  /** Built with a key, and not switched off in Settings. */
  get enabled(): boolean {
    return this.available && this._on.value
  }

  /** The build has a key: the feature exists at all. */
  get available(): boolean {
    return !isBlank(this.apiKey)
  }

  async setOn(value: boolean): Promise<void> {
    await this.prefs.set(PREFIX + OFF, !value)
    this._on.value = value
  }

  /** Downloads left are none until this moment (ms since 1970); 0 = there may be some. */
  get noneLeftUntil(): number {
    return this.left
  }

  downloadsLeft(now: number = Date.now()): boolean {
    return now >= this.left
  }

  /** The viewer's timing correction for these subtitles, in ms (positive: the lines come later). */
  async offset(contentKey: string): Promise<number> {
    return (await this.prefs.get<number>(PREFIX + OFFSET + contentKey)) ?? 0
  }

  async setOffset(contentKey: string, ms: number): Promise<void> {
    if (ms === 0) await this.prefs.remove(PREFIX + OFFSET + contentKey)
    else await this.prefs.set(PREFIX + OFFSET + contentKey, ms)
  }

  /** Subtitles downloaded before for this film or episode in this language; costs nothing. */
  async saved(contentKey: string, language: string): Promise<SavedSubtitles | null> {
    const name = fileName(contentKey, language)
    const row = await this.files.get<SrtRow>('srt', name)
    if (row === undefined) return null
    const s = await orNull(async () => {
      const meta = await this.files.get<MetaRow>('meta', name)
      // Recently used: kept longest.
      await this.files.put('meta', { name, fps: meta?.fps ?? null, release: meta?.release ?? '', fileId: meta?.fileId ?? 0, modified: Date.now() })
      return new SavedSubtitles(SubtitleCues.parseSrt(row.text), meta?.fps ?? null, meta?.release ?? '')
    })
    return s !== null && s.cues.cues.length > 0 ? s : null
  }

  /** What OpenSubtitles has for [w] in the viewer's language. Free; an empty list when nothing or no answer. */
  async search(w: SubtitleWanted): Promise<SubCandidate[]> {
    await this.ready
    if (!this.enabled) return []
    const key = `${w.contentKey}|${w.language}`
    const hit = this.found.get(key)
    if (hit) return hit
    const list = await orNull(async () => {
      const r = await this.http.get(OnlineSubtitles.searchUrl(w), { headers: this.headers() })
      const o = asObj(await r.json())
      return o !== null ? OnlineSubtitles.candidates(o) : null
    })
    if (list === null) return []
    // Episode searches by name can return other episodes: only this one.
    this.found.set(key, list)
    return list
  }

  /** Downloads [c] for [w] and keeps it on the TV. */
  async download(w: SubtitleWanted, c: SubCandidate): Promise<DownloadResult> {
    await this.ready
    if (!this.enabled) return DownloadResult.Failed
    if (!this.downloadsLeft()) return DownloadResult.NoneLeft
    const ask = async (): Promise<[number, JsonObj | null] | null> => {
      try {
        const headers = this.headers()
        if (this._account.value !== null) {
          const token = await this.prefs.get<string>(PREFIX + TOKEN)
          if (token !== null) headers.Authorization = 'Bearer ' + token
        }
        const r = await this.http.post(await this.downloadUrl(), { headers, json: { file_id: c.fileId } })
        const json = await orNull(async () => asObj(await r.json()))
        return [r.status, json]
      } catch (e) {
        return answerOf(e)
      }
    }
    let answer = await ask()
    if (answer === null) return DownloadResult.Failed
    // The account's session ran out: sign in again once, else the download would count as anonymous.
    if (answer[0] === 401 && this._account.value !== null && (await this.relogin())) {
      answer = await ask()
      if (answer === null) return DownloadResult.Failed
    }
    const [code, json] = answer
    if (code === 406 || (code === 429 && (json?.str('message') ?? '').toLowerCase().indexOf('download') >= 0)) {
      await this.noneLeft(json)
      return DownloadResult.NoneLeft
    }
    const link = json?.str('link') ?? null
    if (code < 200 || code > 299 || link === null || json === null) return DownloadResult.Failed
    if (json.int('remaining') === 0) await this.noneLeft(json)
    // No headers on this one: the file's host allows only the plain ones.
    const text = await orNull(async () => (await this.http.get(link)).text())
    if (text === null) return DownloadResult.Failed
    const cues = SubtitleCues.parseSrt(text)
    if (cues.cues.length === 0) return DownloadResult.Failed
    await orNull(async () => {
      const name = fileName(w.contentKey, w.language)
      const meta: MetaRow = { name, fps: c.fps, release: c.release.split('\n').join(' '), fileId: c.fileId, modified: Date.now() }
      await this.files.batch([
        { op: 'put', store: 'srt', values: [{ name, text } as SrtRow] },
        { op: 'put', store: 'meta', values: [meta] },
      ])
      await this.tidy()
    })
    return new DownloadResult.Done(new SavedSubtitles(cues, c.fps, c.release))
  }

  /** Signs in with the viewer's own account; a fresh day's allowance, so "none left" is forgotten. */
  async signIn(user: string, pass: string): Promise<SignIn> {
    await this.ready
    if (!this.available || isBlank(user) || pass.length === 0) return SignIn.FAILED
    const name = user.trim()
    const result = await this.login(name, pass)
    if (result === SignIn.OK) {
      await this.prefs.set(PREFIX + USER, name)
      await this.prefs.set(PREFIX + PASS, pass)
      await this.prefs.remove(PREFIX + NONE_LEFT_UNTIL)
      this.left = 0
      this._account.value = name
    }
    return result
  }

  /** Forgets the account; downloads count against the household's anonymous allowance again. */
  async signOut(): Promise<void> {
    await this.ready
    for (const k of [USER, PASS, TOKEN, HOST, NONE_LEFT_UNTIL]) await this.prefs.remove(PREFIX + k)
    this.left = 0
    this._account.value = null
  }

  /** Today's downloads for the signed-in account; null without an account or without an answer. */
  async quota(): Promise<Quota | null> {
    await this.ready
    if (!this.available || this._account.value === null) return null
    const ask = async (): Promise<[number, JsonObj | null] | null> => {
      try {
        const token = await this.prefs.get<string>(PREFIX + TOKEN)
        if (token === null) return [401, null]
        const r = await this.http.get(`${BASE}/infos/user`, { headers: { ...this.headers(), Authorization: 'Bearer ' + token } })
        return [r.status, await orNull(async () => asObj(await r.json()))]
      } catch (e) {
        return answerOf(e)
      }
    }
    let answer = await ask()
    if (answer !== null && answer[0] === 401 && (await this.relogin())) answer = await ask()
    const data = answer?.[1]?.obj('data') ?? null
    if (data === null) return null
    const allowed = data.int('allowed_downloads')
    if (allowed === null) return null
    return new Quota(data.int('remaining_downloads') ?? allowed, allowed)
  }

  /** POST /login: keeps the session token and the server the account is meant to use. */
  private async login(user: string, pass: string): Promise<SignIn> {
    try {
      const r = await this.http.post(`${BASE}/login`, { headers: { ...this.headers(), 'Content-Type': 'application/json' }, body: OnlineSubtitles.loginJson(user, pass) })
      const json = await orNull(async () => asObj(await r.json()))
      const token = json?.str('token') ?? null
      if (json !== null && token !== null) {
        await this.prefs.set(PREFIX + TOKEN, token)
        const raw = json.str('base_url')
        const host = raw === null ? null : substringBefore(raw.replace(/^https:\/\//, '').replace(/^http:\/\//, ''), '/')
        if (host === null || isBlank(host)) await this.prefs.remove(PREFIX + HOST)
        else await this.prefs.set(PREFIX + HOST, host)
        return SignIn.OK
      }
      return SignIn.FAILED
    } catch (e) {
      if (e instanceof Cancelled) throw e
      if (e instanceof HttpError && (e.status === 401 || e.status === 400)) return SignIn.WRONG
      return SignIn.FAILED
    }
  }

  /** The session ran out: signs in again with the kept account. */
  private async relogin(): Promise<boolean> {
    const user = await this.prefs.get<string>(PREFIX + USER)
    if (user === null) return false
    const pass = await this.prefs.get<string>(PREFIX + PASS)
    if (pass === null) return false
    return (await this.login(user, pass)) === SignIn.OK
  }

  /** The download address: the account's own server (VIP accounts get another one) or the usual one. */
  private async downloadUrl(): Promise<string> {
    const stored = await this.prefs.get<string>(PREFIX + HOST)
    const host = stored !== null && this._account.value !== null && /opensubtitles\.com$/.test(stored) ? stored : null
    return (host !== null ? `https://${host}/api/v1` : BASE) + '/download'
  }

  private async noneLeft(json: JsonObj | null): Promise<void> {
    const reset = json?.str('reset_time_utc') ?? null
    const parsed = reset !== null ? Date.parse(reset) : NaN
    // Unknown: try again in a few hours, not all day.
    const until = isNaN(parsed) ? Date.now() + 6 * 3600_000 : parsed
    this.left = until
    await this.prefs.set(PREFIX + NONE_LEFT_UNTIL, until)
  }

  private headers(): Record<string, string> {
    return { 'Api-Key': this.apiKey, 'X-User-Agent': this.userAgent, Accept: 'application/json' }
  }

  /** At most [KEEP] subtitle files: the ones not watched for longest go first. */
  private async tidy(): Promise<void> {
    const all = sortedByDescending(await this.files.getAll<MetaRow>('meta'), (m) => m.modified)
    const old = all.slice(KEEP).map((m) => m.name)
    if (old.length === 0) return
    await this.files.deleteMany('srt', old)
    await this.files.deleteMany('meta', old)
  }

  /**
   * The search address. OpenSubtitles wants its parameters in alphabetical order and in lower case
   * (otherwise it answers with a redirect). By TMDB id when the catalog has one, else by name.
   */
  static searchUrl(w: SubtitleWanted): string {
    const p = new Map<string, string>()
    p.set('languages', OnlineSubtitles.language(w.language))
    if (w.episode) {
      if (w.tmdbId !== null) p.set('parent_tmdb_id', w.tmdbId)
      else p.set('query', w.name.toLowerCase())
      p.set('season_number', String(w.season))
      p.set('episode_number', String(w.number))
    } else if (w.tmdbId !== null) {
      p.set('tmdb_id', w.tmdbId)
    } else {
      p.set('query', w.name.toLowerCase())
      if (w.year !== null) p.set('year', String(w.year))
    }
    // A sorted map in Kotlin: by the code of each letter.
    const keys = sorted(Array.from(p.keys()))
    return `${BASE}/subtitles?` + keys.map((k) => `${k}=${queryEncode(p.get(k) as string)}`).join('&')
  }

  /** {"username":…,"password":…}, with whatever the password holds escaped properly. */
  static loginJson(user: string, pass: string): string {
    return JSON.stringify({ username: user, password: pass })
  }

  /** The TV's language code as OpenSubtitles writes it (it splits Portuguese and Chinese). */
  static language(code: string): string {
    const c = substringBefore(substringBefore(code.toLowerCase(), '-'), '_')
    switch (c) {
      case 'pt': return 'pt-pt'
      case 'zh': return 'zh-cn'
      case 'nb': case 'nn': return 'no'
      default: return c
    }
  }

  static candidates(json: JsonObj): SubCandidate[] {
    const out: SubCandidate[] = []
    for (const x of json.list('data')) {
      const a = asObj(x)?.obj('attributes') ?? null
      if (a === null) continue
      let file: number | null = null
      for (const f of a.list('files')) {
        const id = asObj(f)?.long('file_id') ?? null
        if (id !== null) { file = id; break }
      }
      if (file === null) continue
      const fps = a.double('fps')
      out.push(new SubCandidate(
        file,
        a.str('language') ?? '',
        a.str('release') ?? '',
        fps !== null && fps > 0 ? fps : null,
        a.int('download_count') ?? 0,
        a.bool('from_trusted'),
        a.bool('hearing_impaired'),
        a.bool('machine_translated') || a.bool('ai_translated'),
        a.bool('foreign_parts_only'),
      ))
    }
    return out
  }
}

function fileName(contentKey: string, language: string): string {
  return `${contentKey}|${language}`
}

/** What a failed call still says: a status with the body OpenSubtitles sent along; null when no answer came. */
function answerOf(e: unknown): [number, JsonObj | null] | null {
  if (e instanceof Cancelled) throw e
  if (!(e instanceof HttpError)) return null
  let json: JsonObj | null = null
  try {
    json = asObj(JSON.parse(e.body))
  } catch (_ignored) {
    // Not JSON: only the status counts.
  }
  return [e.status, json]
}

/** OkHttp's `addQueryParameter`: everything but letters, digits and `-_.~*` is written as %XX. */
function queryEncode(s: string): string {
  return encodeURIComponent(s).replace(/[!'()]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase())
}
