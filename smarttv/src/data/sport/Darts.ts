import { asObj } from '../../core/Json'
import type { Http } from '../../kit/http'
import { Mutex, orNull } from '../../kit/scope'
import { DartsParser } from './DartsParser'
import { EventState } from './Model'
import type { Tournament } from './Tournament'

const MINUTE = 60_000

/**
 * The World Darts Championship, from its Wikipedia page ([DartsParser]). Filled in by people a few minutes to half an
 * hour after a match. Only asked for in the weeks it is played, and nothing waits for it: no answer is no tournament.
 */
export class Darts {
  private readonly http: Http
  private readonly lock = new Mutex()
  private text: [number, string] | null = null
  private again = 0

  constructor(http: Http) {
    this.http = http.withTimeout(10_000)
  }

  worlds(now: number = Date.now()): Promise<Tournament | null> {
    return this.lock.withLock(async () => {
      const day = new Date(now)
      let year: number
      if (day.getUTCMonth() === 11) year = day.getUTCFullYear() + 1
      else if (day.getUTCMonth() === 0 && day.getUTCDate() <= 5) year = day.getUTCFullYear()
      else return null
      if (now >= this.again) {
        const fresh = await orNull(() => this.get(year))
        if (fresh !== null) this.text = [year, fresh]
        const session = this.text === null ? null : DartsParser.worlds(year, this.text[1], now)?.session(now) ?? null
        const on = session !== null && (session.state(now) === EventState.LIVE || (session.start - now >= 0 && session.start - now <= 30 * MINUTE))
        // Nothing to show yet: soon again.
        const none = fresh === null && this.text?.[0] !== year
        this.again = now + (none ? MINUTE : fresh === null || on ? 4 * MINUTE : 30 * MINUTE)
      }
      // Read again each time: what is on goes by the clock as well.
      return this.text !== null && this.text[0] === year ? DartsParser.worlds(year, this.text[1], now) : null
    })
  }

  private async get(year: number): Promise<string | null> {
    // "origin=*" is how Wikipedia lets a page ask it; a page cannot name itself (no User-Agent).
    const url = `https://en.wikipedia.org/w/api.php?format=json&formatversion=2&action=parse&prop=wikitext&redirects=1&page=${year}_PDC_World_Darts_Championship&origin=*`
    const res = await this.http.get(url, { headers: { accept: 'application/json' } })
    return asObj(await res.json())?.obj('parse')?.str('wikitext') ?? null
  }
}
