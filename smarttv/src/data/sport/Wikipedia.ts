/** data/sport/Wikipedia.kt: one question to the English Wikipedia. Throws when it can't be reached. */
import { asObj, type JsonObj } from '../../core/Json'
import type { Http } from '../../kit/http'

export class Wikipedia {
  private readonly http: Http

  constructor(http: Http) {
    this.http = http.withTimeout(10_000)
  }

  async query(what: string): Promise<JsonObj | null> {
    // "origin=*" is how Wikipedia lets a page ask it; a page cannot name itself (no User-Agent).
    const res = await this.http.get(`https://en.wikipedia.org/w/api.php?format=json&formatversion=2&action=query&${what}&origin=*`, { headers: { accept: 'application/json' } })
    return asObj(await res.json())
  }

  titles(what: string, titles: string[]): Promise<JsonObj | null> {
    return this.query(`${what}&titles=${encodeURIComponent(titles.join('|'))}`)
  }
}
