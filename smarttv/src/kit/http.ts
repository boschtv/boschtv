/**
 * What OkHttp does for the Android app, for a web page: GET and POST with a timeout, errors that carry
 * the status, text and JSON bodies, a body read as a stream (the provider's film list is tens of MB and
 * must never be held as one string), and cancellation tied to a [Scope].
 *
 *     val http = OkHttpClient.Builder().readTimeout(180, SECONDS).retryOnConnectionFailure(true).build()
 *     const http = new Http({ timeoutMs: 180_000 })
 *
 * Where the browser cannot do what OkHttp does:
 *  - No `User-Agent`. A page may not set that header (it is silently dropped), so the app's own "BoschTV/2.0"
 *    cannot be sent. Providers that insist on a user agent see the TV's own.
 *  - No separate connect timeout. A page cannot see the connect step, so [HttpOptions.timeoutMs] is one
 *    timeout for "nothing arrived": it starts again with every piece of the answer, as OkHttp's read timeout does.
 *  - Every call is made by `platform.fetch()` (a TV shell may have its own way round the same-origin rule), and
 *    every address goes through `platform.url()`: in a desktop browser plain-HTTP addresses must go through
 *    the development proxy, on a TV they go straight out.
 *  - AbortController does not exist before Chromium 66. Where it is missing a cancelled or timed-out request
 *    is not stopped, only dropped: its late answer is thrown away.
 */
import { platform } from '../platform'
import { Cancelled, Scope } from './scope'

/** The answer had a status that is not a success. Like OkHttp callers checking `isSuccessful`. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly url: string,
    /** The start of the answer's body (at most 2,000 characters), when it could be read. */
    readonly body: string = '',
    readonly headers: (name: string) => string | null = () => null,
  ) {
    super('HTTP ' + status)
    this.name = 'HttpError'
  }
}

/** The line broke before an answer came (Kotlin: IOException). */
export class NetworkError extends Error {
  constructor(message: string = 'network error') {
    super(message)
    this.name = 'NetworkError'
  }
}

/**
 * What the app says when no connection could be made, in OkHttp's words, so a message such as
 * "That didn't work: Failed to connect to /192.168.1.20:8080" reads as on Android. A browser only says
 * "Failed to fetch", whatever went wrong. An address in numbers is written as Android writes it, with a
 * slash; after a name Android adds the number it looked up, which a page never learns.
 */
export function failedToConnect(url: string): string {
  const m = /^(https?):\/\/(?:[^@/?#]*@)?(\[[^\]]*\]|[^:/?#]+)(?::(\d+))?/i.exec(url)
  if (!m) return 'Failed to connect'
  const host = m[2]!
  const port = m[3] ?? (m[1]!.toLowerCase() === 'https' ? '443' : '80')
  const numbers = host[0] === '[' || /^\d+\.\d+\.\d+\.\d+$/.test(host)
  return 'Failed to connect to ' + (numbers ? '/' : '') + host + ':' + port
}

/** Nothing arrived for the whole timeout (Kotlin: SocketTimeoutException). */
export class TimeoutError extends NetworkError {
  constructor() {
    super('timeout')
    this.name = 'TimeoutError'
  }
}

export interface HttpOptions {
  /** Milliseconds without any news from the server before giving up. Default 30 s; the app uses 180 s. */
  timeoutMs?: number
  /**
   * OkHttp's `retryOnConnectionFailure(true)`: a GET that failed before any answer came (a connection that
   * had gone stale) is tried once more, silently. Never after a status, a timeout or a cancel. Default true.
   */
  retryOnConnectionFailure?: boolean
  /** Which address to really ask for; defaults to `platform.url`. */
  rewrite?: (url: string) => string
  /** Force a transport: 'fetch' or 'xhr'. By default fetch when it can stream, else XMLHttpRequest. */
  transport?: 'fetch' | 'xhr'
}

export interface RequestOptions {
  method?: 'GET' | 'POST'
  headers?: Record<string, string>
  /** A text body. For a form use [formBody]; for JSON use [json]. */
  body?: string
  /** Sent as the body, as JSON, with the right Content-Type. */
  json?: unknown
  /** Cancels the request when the scope is cancelled (and throws Cancelled). */
  scope?: Scope
  /** Overrides the client's timeout for this call, like `client.newBuilder().readTimeout(...)`. */
  timeoutMs?: number
  /** Overrides the client's retry for this call. */
  retry?: boolean
  /** The text encoding of the answer when it is not UTF-8 ("iso-8859-1"). Only fetch needs it; XMLHttpRequest follows the headers. */
  encoding?: string
  /** The answer is a file of bytes (a .gz), read with [HttpResponse.bytes], not text. */
  binary?: boolean
}

export interface HttpResponse {
  readonly status: number
  /** The address that was asked for. */
  readonly url: string
  /**
   * The address the answer came from, after redirects (OkHttp's `response.request.url`): where relative
   * addresses in the body (a playlist's pieces) are resolved from. The address asked when the engine does not say.
   */
  readonly address: string
  header(name: string): string | null
  /** The whole body as text. */
  text(encoding?: string): Promise<string>
  /** The whole body, decoded as JSON. Empty body: null. */
  json<T = unknown>(encoding?: string): Promise<T | null>
  /**
   * The body as text in pieces, as it arrives; [onChunk] is awaited before the next piece is read, so a slow
   * reader slows the download down instead of piling up memory. Multi-byte characters split between two
   * pieces are kept whole.
   */
  stream(onChunk: (text: string) => void | Promise<void>, encoding?: string): Promise<void>
  /** The whole body as it came, for a file that is not text. Ask for it with `binary: true`. */
  bytes(): Promise<Uint8Array>
  /** Stops the download (a body not read to the end). */
  close(): void
}

/** `a=1&b=2` with every part escaped, for a POST of a form. */
export function formBody(fields: Record<string, string | number | boolean>): string {
  return Object.keys(fields)
    .map((k) => encodeURIComponent(k) + '=' + encodeURIComponent(String(fields[k])))
    .join('&')
}

/** `base` with [params] added as a query. */
export function withQuery(base: string, params: Record<string, string | number | boolean | null | undefined>): string {
  const parts: string[] = []
  Object.keys(params).forEach((k) => {
    const v = params[k]
    if (v !== null && v !== undefined) parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(String(v)))
  })
  if (!parts.length) return base
  return base + (base.indexOf('?') < 0 ? '?' : '&') + parts.join('&')
}

const DEFAULT_TIMEOUT = 30000

export class Http {
  private readonly o: Required<Omit<HttpOptions, 'rewrite' | 'transport'>> & Pick<HttpOptions, 'rewrite' | 'transport'>

  constructor(opts: HttpOptions = {}) {
    this.o = {
      timeoutMs: opts.timeoutMs ?? DEFAULT_TIMEOUT,
      retryOnConnectionFailure: opts.retryOnConnectionFailure ?? true,
      rewrite: opts.rewrite,
      transport: opts.transport,
    }
  }

  /** A client like this one with another timeout (`client.newBuilder().readTimeout(...).build()`). */
  withTimeout(timeoutMs: number): Http {
    return new Http({ ...this.o, timeoutMs })
  }

  /** Asks for [url]. Throws [HttpError] for a status that is not 2xx, [NetworkError], [TimeoutError] or Cancelled. */
  async get(url: string, opts: RequestOptions = {}): Promise<HttpResponse> {
    return this.request(url, { ...opts, method: 'GET' })
  }

  async post(url: string, opts: RequestOptions = {}): Promise<HttpResponse> {
    return this.request(url, { ...opts, method: 'POST' })
  }

  async request(url: string, opts: RequestOptions = {}): Promise<HttpResponse> {
    const method = opts.method ?? 'GET'
    const headers = { ...(opts.headers ?? {}) }
    let body = opts.body
    if (opts.json !== undefined) {
      body = JSON.stringify(opts.json)
      if (!hasHeader(headers, 'content-type')) headers['Content-Type'] = 'application/json'
    } else if (body !== undefined && method === 'POST' && !hasHeader(headers, 'content-type')) {
      headers['Content-Type'] = 'application/x-www-form-urlencoded'
    }
    const target = (this.o.rewrite ?? platform.url)(url)
    // Only the platform's own rewriting can be undone by the platform.
    const back = this.o.rewrite ? undefined : platform.original
    const original = (address: string): string => (back ? back.call(platform, address) : address)
    const timeoutMs = opts.timeoutMs ?? this.o.timeoutMs
    const retry = (opts.retry ?? this.o.retryOnConnectionFailure) && method === 'GET'
    const scope = opts.scope
    const useFetch = this.o.transport ? this.o.transport === 'fetch' : canStreamWithFetch()

    for (let attempt = 0; ; attempt++) {
      if (scope && !scope.active) throw new Cancelled()
      try {
        const res = useFetch
          ? await openFetch(target, url, original, method, headers, body, timeoutMs, scope)
          : await openXhr(target, url, original, method, headers, body, timeoutMs, scope, opts.binary === true)
        if (res.status === 502 && res.header('x-relay-error') === '1') {
          // Not the provider's answer: the app's own relay (or the development proxy) could not reach it.
          res.close()
          throw new NetworkError(failedToConnect(url))
        }
        if (res.status < 200 || res.status > 299) {
          // Taken now: an aborted XMLHttpRequest forgets its status.
          const status = res.status
          let text = ''
          try {
            // The body of an error is a courtesy: the first part is enough, and it may be huge.
            await res.stream((s) => {
              text += s
              if (text.length >= 2000) throw new EnoughRead()
            })
          } catch (_ignored) {
            // Cut short on purpose, or unreadable.
          }
          text = text.slice(0, 2000)
          res.close()
          throw new HttpError(status, url, text, (n) => res.header(n))
        }
        return res
      } catch (e) {
        // Only a plain connection failure is tried again (OkHttp: retryOnConnectionFailure).
        if (retry && attempt === 0 && e instanceof NetworkError && !(e instanceof TimeoutError)) continue
        throw e
      }
    }
  }

  /** GET [url] and read all of it as text. */
  async text(url: string, opts: RequestOptions = {}): Promise<string> {
    const res = await this.get(url, opts)
    return res.text(opts.encoding)
  }

  /** GET [url] and decode it as JSON. */
  async json<T = unknown>(url: string, opts: RequestOptions = {}): Promise<T | null> {
    const res = await this.get(url, opts)
    return res.json<T>(opts.encoding)
  }

  /** GET [url] and hand its text to [onChunk] in pieces (see [HttpResponse.stream]). */
  async stream(url: string, onChunk: (text: string) => void | Promise<void>, opts: RequestOptions = {}): Promise<void> {
    const res = await this.get(url, opts)
    try {
      await res.stream(onChunk, opts.encoding)
    } finally {
      res.close()
    }
  }
}

class EnoughRead extends Error {}

function hasHeader(h: Record<string, string>, lower: string): boolean {
  return Object.keys(h).some((k) => k.toLowerCase() === lower)
}

function canStreamWithFetch(): boolean {
  return typeof fetch === 'function' && typeof Response !== 'undefined' && 'body' in Response.prototype && typeof TextDecoder !== 'undefined'
}

/**
 * Ties a request to a scope and a timeout. [abort] is what stops the real request (when it can be
 * stopped); [fail] settles the pending promise from outside.
 */
class Guard {
  private timer: ReturnType<typeof setTimeout> | null = null
  private withdraw: () => void = () => {}
  dropped: Error | null = null
  private readonly listeners: Array<(e: Error) => void> = []

  constructor(
    private readonly timeoutMs: number,
    scope: Scope | undefined,
    private readonly abort: () => void,
    private readonly onDrop: (e: Error) => void,
  ) {
    this.touch()
    if (scope) this.withdraw = scope.invokeOnCancel(() => this.drop(new Cancelled()))
  }

  /** News from the server: the timeout starts again. */
  touch(): void {
    if (this.dropped) return
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = setTimeout(() => this.drop(new TimeoutError()), this.timeoutMs)
  }

  drop(e: Error): void {
    if (this.dropped) return
    this.dropped = e
    this.done()
    try {
      this.abort()
    } catch (_ignored) {
      // Nothing left to stop.
    }
    this.onDrop(e)
    this.listeners.forEach((fn) => fn(e))
  }

  /** Told when the request is dropped (after it answered, while its body is being read). */
  listen(fn: (e: Error) => void): void {
    this.listeners.push(fn)
  }

  /** The request is over: no more timeout, no more listening to the scope. */
  done(): void {
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = null
    this.withdraw()
    this.withdraw = () => {}
  }
}

// ---- fetch -----------------------------------------------------------------------------------------

function openFetch(
  url: string,
  asked: string,
  original: (address: string) => string,
  method: string,
  headers: Record<string, string>,
  body: string | undefined,
  timeoutMs: number,
  scope: Scope | undefined,
): Promise<HttpResponse> {
  return new Promise<HttpResponse>((resolve, reject) => {
    const controller = typeof AbortController === 'undefined' ? null : new AbortController()
    let settled = false
    const guard = new Guard(
      timeoutMs,
      scope,
      () => controller && controller.abort(),
      (e) => {
        if (!settled) {
          settled = true
          reject(e)
        }
      },
    )
    const init: RequestInit = { method, headers, body, credentials: 'omit', cache: 'no-store' }
    if (controller) init.signal = controller.signal
    platform.fetch(url, init).then(
      (r) => {
        // Late answer of a request that was already dropped (no AbortController): thrown away.
        if (guard.dropped) {
          try {
            if (r.body) r.body.cancel()
          } catch (_ignored) {
            // Already gone.
          }
          return
        }
        guard.touch()
        settled = true
        resolve(new FetchResponse(r, asked, r.url && r.url !== '' ? original(r.url) : asked, guard))
      },
      () => {
        if (settled || guard.dropped) return
        settled = true
        guard.done()
        // No answer at all. A browser gives no reason ("Failed to fetch"): say what could not be reached.
        reject(new NetworkError(failedToConnect(asked)))
      },
    )
  })
}

class FetchResponse implements HttpResponse {
  readonly status: number
  private used = false

  constructor(
    private readonly r: Response,
    readonly url: string,
    readonly address: string,
    private readonly guard: Guard,
  ) {
    this.status = r.status
    guard.listen((e) => {
      if (this.pending) this.pending(e)
    })
  }

  header(name: string): string | null {
    return this.r.headers.get(name)
  }

  async text(encoding?: string): Promise<string> {
    let all = ''
    await this.stream((s) => {
      all += s
    }, encoding)
    return all
  }

  async json<T>(encoding?: string): Promise<T | null> {
    const t = await this.text(encoding)
    return t.trim() ? (JSON.parse(t) as T) : null
  }

  async stream(onChunk: (text: string) => void | Promise<void>, encoding?: string): Promise<void> {
    if (this.used) throw new Error('the body was already read')
    this.used = true
    const body = this.r.body
    if (!body) {
      // No stream on this engine after all: the whole answer in one piece.
      const t = await this.r.text()
      this.guard.done()
      if (t) await onChunk(t)
      return
    }
    const decoder = new TextDecoder(encoding || 'utf-8')
    await this.read(body, async (piece) => {
      const text = decoder.decode(piece, { stream: true })
      if (text) await onChunk(text)
    })
    const tail = decoder.decode()
    if (tail) await onChunk(tail)
  }

  async bytes(): Promise<Uint8Array> {
    if (this.used) throw new Error('the body was already read')
    this.used = true
    const body = this.r.body
    if (!body) {
      const all = new Uint8Array(await this.r.arrayBuffer())
      this.guard.done()
      return all
    }
    const pieces: Uint8Array[] = []
    let size = 0
    await this.read(body, (piece) => {
      pieces.push(piece)
      size += piece.length
    })
    const all = new Uint8Array(size)
    let at = 0
    for (let i = 0; i < pieces.length; i++) {
      all.set(pieces[i], at)
      at += pieces[i].length
    }
    return all
  }

  /** Reads [body] to its end, piece by piece; every piece is news from the server for the timeout. */
  private async read(body: ReadableStream<Uint8Array>, onPiece: (piece: Uint8Array) => void | Promise<void>): Promise<void> {
    const reader = body.getReader()
    // Waits for the next piece, or for the guard to drop the request (timeout, cancel).
    const next = () =>
      new Promise<{ done: boolean; value?: Uint8Array }>((resolve, reject) => {
        if (this.guard.dropped) return reject(this.guard.dropped)
        // Engines that cannot abort do not reject the read: the guard's error ends the wait.
        this.pending = reject
        reader.read().then(
          (r) => {
            this.pending = null
            resolve(r)
          },
          (e) => {
            this.pending = null
            reject(this.guard.dropped ?? new NetworkError(e && e.message ? String(e.message) : 'network error'))
          },
        )
      })
    try {
      for (;;) {
        this.guard.touch()
        const r = await next()
        if (r.done) break
        if (r.value) await onPiece(r.value)
      }
    } finally {
      this.guard.done()
      this.pending = null
    }
  }

  /** Rejects the read that waits right now, when the guard drops the request. */
  private pending: ((e: Error) => void) | null = null

  close(): void {
    this.guard.done()
    try {
      if (this.r.body && !this.used) this.r.body.cancel()
    } catch (_ignored) {
      // Already closed.
    }
  }
}

// ---- XMLHttpRequest --------------------------------------------------------------------------------

function openXhr(
  url: string,
  asked: string,
  original: (address: string) => string,
  method: string,
  headers: Record<string, string>,
  body: string | undefined,
  timeoutMs: number,
  scope: Scope | undefined,
  binary: boolean,
): Promise<HttpResponse> {
  return new Promise<HttpResponse>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    let settled = false
    const res: XhrResponse = new XhrResponse(xhr, asked, original, binary)
    const guard = new Guard(
      timeoutMs,
      scope,
      () => xhr.abort(),
      (e) => {
        res.fail(e)
        if (!settled) {
          settled = true
          reject(e)
        }
      },
    )
    res.guard = guard
    xhr.open(method, url, true)
    Object.keys(headers).forEach((k) => xhr.setRequestHeader(k, headers[k]))
    // Decided before sending: a request for text cannot give its bytes back afterwards.
    xhr.responseType = binary ? 'arraybuffer' : 'text'
    xhr.onreadystatechange = () => {
      if (xhr.readyState === 2 && !settled && !guard.dropped) {
        // Headers are in: the status is known, the body follows.
        guard.touch()
        settled = true
        resolve(res)
      }
    }
    xhr.onprogress = () => {
      guard.touch()
      res.progress()
    }
    xhr.onload = () => {
      guard.touch()
      res.finish()
      guard.done()
      if (!settled) {
        settled = true
        resolve(res)
      }
    }
    xhr.onerror = () => {
      if (guard.dropped) return
      guard.done()
      // Before an answer: nothing could be reached. After its start: the line broke while reading.
      const e = settled ? new NetworkError() : new NetworkError(failedToConnect(asked))
      res.fail(e)
      if (!settled) {
        settled = true
        reject(e)
      }
    }
    xhr.onabort = () => {
      // Started by the guard (which already told everybody).
    }
    try {
      xhr.send(body === undefined ? null : body)
    } catch (e) {
      guard.done()
      settled = true
      reject(new NetworkError(e && (e as Error).message ? (e as Error).message : 'network error'))
    }
  })
}

/**
 * The XMLHttpRequest answer. A request object keeps the whole text it has received so far, so unlike
 * fetch this holds the full body in memory; it is only the fallback for engines without a streaming fetch.
 */
class XhrResponse implements HttpResponse {
  guard: Guard | null = null
  private offset = 0
  private ended = false
  private error: Error | null = null
  private wake: (() => void) | null = null
  private used = false

  constructor(
    private readonly xhr: XMLHttpRequest,
    readonly url: string,
    private readonly original: (address: string) => string,
    private readonly binary: boolean = false,
  ) {}

  /** `responseURL` is empty on engines that do not tell it. */
  get address(): string {
    const at = this.xhr.responseURL
    return at && at !== '' ? this.original(at) : this.url
  }

  get status(): number {
    return this.xhr.status
  }

  header(name: string): string | null {
    return this.xhr.getResponseHeader(name)
  }

  progress(): void {
    this.poke()
  }

  finish(): void {
    this.ended = true
    this.poke()
  }

  fail(e: Error): void {
    this.error = e
    this.poke()
  }

  private poke(): void {
    const w = this.wake
    this.wake = null
    if (w) w()
  }

  async text(encoding?: string): Promise<string> {
    let all = ''
    await this.stream((s) => {
      all += s
    }, encoding)
    return all
  }

  async json<T>(encoding?: string): Promise<T | null> {
    const t = await this.text(encoding)
    return t.trim() ? (JSON.parse(t) as T) : null
  }

  async bytes(): Promise<Uint8Array> {
    if (!this.binary) throw new Error('asked for as text: pass `binary: true` to read bytes')
    if (this.used) throw new Error('the body was already read')
    this.used = true
    for (;;) {
      if (this.error) throw this.error
      if (this.ended) return new Uint8Array((this.xhr.response as ArrayBuffer | null) ?? new ArrayBuffer(0))
      await new Promise<void>((resolve) => {
        this.wake = resolve
      })
    }
  }

  async stream(onChunk: (text: string) => void | Promise<void>, encoding?: string): Promise<void> {
    if (this.binary) throw new Error('asked for as bytes: read with bytes()')
    if (this.used) throw new Error('the body was already read')
    this.used = true
    for (;;) {
      if (this.error) throw this.error
      // responseText is already text: characters are whole here.
      const all = this.xhr.responseText
      if (all.length > this.offset) {
        // Do not cut a surrogate pair in two.
        let end = all.length
        const last = all.charCodeAt(end - 1)
        if (!this.ended && last >= 0xd800 && last <= 0xdbff) end--
        const piece = all.slice(this.offset, end)
        this.offset = end
        if (piece) await onChunk(piece)
        continue
      }
      if (this.ended) return
      await new Promise<void>((resolve) => {
        this.wake = resolve
      })
    }
  }

  close(): void {
    if (this.guard) this.guard.done()
    if (!this.ended) {
      try {
        this.xhr.abort()
      } catch (_ignored) {
        // Already finished.
      }
    }
  }
}
