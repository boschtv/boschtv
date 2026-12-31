/**
 * The free TV guide per country from epgshare01 (ExtraGuide.kt): three to four days ahead, with what each
 * programme is (comedy, football, kids), a picture, episode titles and the teams of a match. Most providers'
 * own guides give a day or two of titles and descriptions only. Laid over the provider's guide for the
 * channels it knows; the provider's stays for the rest, and for these when the file can't be had.
 *
 * A community service, not an official one: it may change or stop. Nothing breaks when it does.
 *
 * Differences from Kotlin:
 *  - The constructor's `File` folder is a [KeyValue] store: the downloaded files (a few MB of gzip per
 *    country) are kept in IndexedDB, with the time they were last checked in place of the file's date.
 *  - The files are `.xml.gz`, sent as plain bytes (no Content-Encoding), so the browser does not unpack them.
 *    [gunzipText] does, behind one function: with the browser's own `DecompressionStream` where there is
 *    one (Chromium 80 and up), else with the `fflate` library (TVs from 2018 to 2021). Both give the text
 *    in pieces, so the hundred MB of XML inside is never held as a whole. [setGunzip] plugs in another.
 *  - The server sends no CORS headers (checked December 2026): a page cannot read it, only a shell that
 *    fetches outside the page's rules (webOS and Tizen app packages may; a desktop browser goes through
 *    the development proxy).
 */
import type { Country } from '../core/Country'
import type { ContentPrefs } from '../core/Taxonomy'
import { Gunzip } from 'fflate'
import { mapNotNull } from '../kit/collections'
import { HttpError, type Http, type HttpResponse } from '../kit/http'
import { orNull } from '../kit/scope'
import type { KeyValue } from './KeyValue'

/** One country's file: which of our channels it is for. */
export class Guide {
  constructor(readonly code: string, readonly country: Country) {}

  get url(): string {
    return `${ExtraGuide.BASE}/epg_ripper_${this.code}.xml.gz`
  }
}

/** A downloaded file as kept: its bytes (gzip) and when it was last checked against the server. */
export interface GuideFile {
  bytes: Uint8Array
  checkedAt: number
}

/** What a gzip library has to offer: the plain bytes of a gzip file, in pieces. */
export type Gunzipper = (bytes: Uint8Array) => AsyncIterable<Uint8Array>

let gunzipper: Gunzipper | null = null

/** Plugs in another way to unpack gzip (a test, or a TV where neither of the two built in here will do). */
export function setGunzip(fn: Gunzipper | null): void {
  gunzipper = fn
}

/** A gzip file as text, in pieces (what `XmlTv.read` is fed with). Throws when this browser cannot unpack gzip. */
export async function* gunzipText(bytes: Uint8Array): AsyncGenerator<string> {
  const decoder = new TextDecoder('utf-8')
  const pieces = gunzipper ? gunzipper(bytes) : hasNativeGunzip() ? nativeGunzip(bytes) : libraryGunzip(bytes)
  for await (const piece of pieces) {
    const text = decoder.decode(piece, { stream: true })
    if (text.length > 0) yield text
  }
  const rest = decoder.decode()
  if (rest.length > 0) yield rest
}

type NativeStream = new (format: string) => { readable: ReadableStream<Uint8Array>; writable: WritableStream<Uint8Array> }

function hasNativeGunzip(): boolean {
  return typeof (globalThis as { DecompressionStream?: NativeStream }).DecompressionStream === 'function'
}

/**
 * How much of the packed file is unpacked in one go. 16 KB gives about 150 KB of XML: a real file of 2 MB
 * (18 MB of XML, measured December 2026) takes 120 turns of a millisecond or two each on a laptop. How
 * long a turn takes on a 2018 TV is not measured.
 */
const GUNZIP_STEP = 16 * 1024

/**
 * For a TV whose browser cannot unpack gzip itself. The packed file goes in a slice at a time and what
 * comes out is handed on before the next slice, so the screen gets its turn and memory stays small.
 */
export async function* libraryGunzip(bytes: Uint8Array, step: number = GUNZIP_STEP): AsyncGenerator<Uint8Array> {
  let out: Uint8Array[] = []
  const gz = new Gunzip((piece) => {
    if (piece.length > 0) out.push(piece)
  })
  for (let at = 0; at < bytes.length || at === 0; at += step) {
    const last = at + step >= bytes.length
    gz.push(bytes.subarray(at, Math.min(at + step, bytes.length)), last)
    const ready = out
    out = []
    for (let i = 0; i < ready.length; i++) yield ready[i]
    // The screen's turn (a remote key, a frame) before the next slice.
    await new Promise<void>((resolve) => setTimeout(resolve, 0))
    if (last) return
  }
}

async function* nativeGunzip(bytes: Uint8Array): AsyncGenerator<Uint8Array> {
  const Stream = (globalThis as { DecompressionStream?: NativeStream }).DecompressionStream
  if (!Stream) throw new Error('this browser cannot unpack gzip')
  const stream = new Stream('gzip')
  const writer = stream.writable.getWriter()
  // Written without waiting: reading below is what lets the write go on.
  writer.write(bytes).then(() => writer.close()).catch(() => undefined)
  const reader = stream.readable.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return
    if (value) yield value
  }
}

/** A country's file through our own server (sync/src/guide.ts); [since]: only when there is a newer one. */
export type GuideRelay = (code: string, since?: number) => Promise<HttpResponse>

/** For where the guide's own site can't be reached. Null in a build without that server. */
export function guideRelay(http: Http, server: string, app: string): GuideRelay | null {
  if (server === '') return null
  return (code, since) =>
    http.post(server.replace(/\/+$/, '') + '/v1/guide', {
      binary: true, timeoutMs: NO_ANSWER_MS, headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ app, code, since }),
    })
}

/** A server that is silent this long won't answer any more. */
const NO_ANSWER_MS = 30_000

export class ExtraGuide {
  /** [relay]: the way around when the site can't be reached. */
  constructor(private readonly http: Http, private readonly store: KeyValue, private readonly relay: GuideRelay | null = null) {}

  /** The files for this viewer: one for each country they chose channels of, where there is one. */
  files(content: ContentPrefs): Guide[] {
    return mapNotNull(content.tv, (it) => (it.country.guide === null ? null : new Guide(it.country.guide, it.country)))
  }

  private keyOf(f: Guide): string {
    return 'extraguide.' + f.code
  }

  /**
   * The file, downloaded again only when the copy kept here is older than a few hours and the server
   * has a newer one. Null when there is none to be had.
   */
  async fetch(f: Guide): Promise<GuideFile | null> {
    const kept = await orNull(() => this.store.get<GuideFile>(this.keyOf(f)))
    if (kept && ExtraGuide.fresh(kept)) return kept
    const ways = [
      () => this.http.get(f.url, { binary: true, timeoutMs: NO_ANSWER_MS, headers: kept ? { 'If-Modified-Since': httpDate(kept.checkedAt) } : undefined }),
    ]
    const relay = this.relay
    if (relay) ways.push(() => relay(f.code, kept?.checkedAt))
    for (const ask of ways) {
      try {
        const file: GuideFile = { bytes: await (await ask()).bytes(), checkedAt: Date.now() }
        await orNull(() => this.store.set(this.keyOf(f), file))
        return file
      } catch (e) {
        if (e instanceof HttpError && e.status === 304 && kept) {
          const touched: GuideFile = { bytes: kept.bytes, checkedAt: Date.now() }
          await orNull(() => this.store.set(this.keyOf(f), touched))
          return touched
        }
      }
    }
    return kept
  }

  /** Whether [file] is what the server had a few hours ago. An older one is only what there is while it can't be reached. */
  static fresh(file: GuideFile, now: number = Date.now()): boolean {
    return now - file.checkedAt < 6 * 3600_000
  }

  /**
   * Whether a country's file is to be read, by when it was last marked as read (0: never): every six hours.
   * [lost]: nothing of this file is in the guide. A mark that says it came in whole (it is less than five hours
   * old, see App.readFreeGuide) is then wrong: the app was closed before the guide was saved.
   */
  static due(readAt: number, lost: boolean, now: number = Date.now()): boolean {
    const age = now - readAt
    return age >= 6 * 3600_000 || (lost && age < 5 * 3600_000)
  }

  static readonly BASE = 'https://epgshare01.online/epgshare01'

  /** What [ProgrammeEntity.source] says for programmes from here. */
  static readonly SOURCE = 1
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "Thu, 17 Dec 2026 17:40:07 GMT", always in English whatever the TV's language. */
export function httpDate(ms: number): string {
  const d = new Date(ms)
  const two = (n: number): string => (n < 10 ? '0' : '') + n
  return `${DAYS[d.getUTCDay()]}, ${two(d.getUTCDate())} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()} ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}:${two(d.getUTCSeconds())} GMT`
}
