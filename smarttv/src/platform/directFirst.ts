/**
 * "Try the direct call first, go around when the TV blocks it."
 *
 * A provider's API is plain HTTP on another host and sends no CORS headers. Whether a TV lets the app's
 * page call it directly is not settled for every TV (see platforms/<name>/README.md), so the webOS and
 * Tizen shells both do the same: ask directly; when that fails the way a blocked cross-origin call
 * fails (a TypeError while the TV is online), ask the platform's own way around, and remember for the
 * rest of the session which hosts need it.
 */

export type Fetcher = (address: string, init?: RequestInit) => Promise<Response>

export interface DirectFirstOptions {
  direct: Fetcher
  /** The platform's own way around. May reject when it is not available: the direct error is then thrown. */
  around: Fetcher
  /** The TV has a network line. A call that fails offline is not blocked, just offline. */
  online: () => boolean
  /** Some calls cannot go around (a POST that the way around cannot carry). Default: all can. */
  canGoAround?: (address: string, init?: RequestInit) => boolean
}

/** `http://host:80/path` -> `http://host:80`, the unit a TV blocks or allows. */
export function originOf(address: string): string {
  const m = /^(https?:\/\/[^/?#]+)/i.exec(address)
  return m ? m[1]!.toLowerCase() : ''
}

function isAbort(e: unknown): boolean {
  return !!e && (e as { name?: string }).name === 'AbortError'
}

export function directFirst(o: DirectFirstOptions): Fetcher {
  // Hosts the TV did not let the page call directly. A host that answered directly once is not asked about again.
  const blocked = new Set<string>()
  return async (address, init) => {
    const origin = originOf(address)
    const mayGoAround = origin !== '' && (o.canGoAround ? o.canGoAround(address, init) : true)
    if (mayGoAround && blocked.has(origin)) return o.around(address, init)
    try {
      return await o.direct(address, init)
    } catch (e) {
      // A cancelled call is not a blocked one. Neither is a call made without a network line.
      if (!mayGoAround || isAbort(e) || !(e instanceof TypeError) || !o.online()) throw e
      let answer: Response
      try {
        answer = await o.around(address, init)
      } catch (_ignored) {
        // The way around is not there either: the caller sees the error of the direct call.
        throw e
      }
      // A 502 from the relay means the host itself did not answer: then the direct call was not what failed.
      if (answer.status !== 502) blocked.add(origin)
      return answer
    }
  }
}
