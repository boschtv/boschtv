import { asObj, type JsonObj } from '../../core/Json'
import type { Http } from '../../kit/http'
import { Mutex, orNull } from '../../kit/scope'
import { DartsParser } from './DartsParser'
import { EventState } from './Model'
import type { Face, Tournament } from './Tournament'

const MINUTE = 60_000

interface Page { readonly year: number; readonly text: string; readonly changed: number | null }

/**
 * The World Darts Championship, from its Wikipedia page ([DartsParser]). Filled in by people a few minutes to half an
 * hour after a match, the sets of one being played now and then. Only asked for in the weeks it is played, and nothing waits for it: no answer is no tournament.
 */
export class Darts {
  private readonly http: Http
  private readonly lock = new Mutex()
  private text: Page | null = null
  private again = 0
  private readonly facesLock = new Mutex()
  private readonly known = new Map<string, Face>()
  private readonly looked = new Set<string>()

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
        if (fresh !== null) this.text = fresh
        const session = this.text === null ? null : DartsParser.worlds(year, this.text.text, now)?.session(now) ?? null
        const on = session !== null && (session.state(now) === EventState.LIVE || (session.start - now >= 0 && session.start - now <= 30 * MINUTE))
        // Nothing to show yet: soon again.
        const none = fresh === null && this.text?.year !== year
        this.again = now + (none ? MINUTE : fresh === null || on ? 4 * MINUTE : 30 * MINUTE)
      }
      // Read again each time: what is on goes by the clock as well.
      return this.text !== null && this.text.year === year ? DartsParser.worlds(year, this.text.text, now, this.text.changed) : null
    })
  }

  /** Photos that are free to use, of the darts players among [names] that have one. Empty without an answer. */
  faces(names: string[]): Promise<Map<string, Face>> {
    return this.facesLock.withLock(async () => {
      const ask = Array.from(new Set(names.filter((it) => !this.looked.has(it))))
      // Two titles a player, of the fifty that fit in one question.
      for (let i = 0; i < ask.length; i += 25) {
        const some = ask.slice(i, i + 25)
        const titles: string[] = []
        some.forEach((it) => titles.push(it, `${it} (darts player)`))
        await orNull(async () => {
          const found = DartsParser.photos(some, await this.query('prop=pageimages|description&piprop=thumbnail|name&pithumbsize=330&pilicense=free&pilimit=50&redirects=1', titles))
          const files = Array.from(found.values()).map((it) => 'File:' + it[1])
          const credits = files.length === 0 ? null : DartsParser.credits(await this.query('prop=imageinfo&iiprop=extmetadata&iiextmetadatafilter=Artist|LicenseShortName', files))
          // A photo may only be shown with who made it.
          found.forEach(([url, file], name) => {
            const credit = credits?.get(file.replace(/_/g, ' '))
            if (credit !== undefined) this.known.set(name, { url, by: credit[0], licence: credit[1] })
          })
          some.forEach((it) => this.looked.add(it))
        })
      }
      const all = new Map<string, Face>()
      names.forEach((it) => { const face = this.known.get(it); if (face !== undefined) all.set(it, face) })
      return all
    })
  }

  private async get(year: number): Promise<Page | null> {
    const root = await this.query('prop=revisions&rvprop=content|timestamp&rvslots=main&redirects=1', [`${year}_PDC_World_Darts_Championship`])
    const revision = asObj(asObj(root?.obj('query')?.list('pages')[0])?.list('revisions')[0])
    const text = revision?.obj('slots')?.obj('main')?.str('content') ?? null
    if (text === null) return null
    const changed = Date.parse(revision?.str('timestamp') ?? '')
    return { year, text, changed: isNaN(changed) ? null : changed }
  }

  private async query(what: string, titles: string[]): Promise<JsonObj | null> {
    // "origin=*" is how Wikipedia lets a page ask it; a page cannot name itself (no User-Agent).
    const url = `https://en.wikipedia.org/w/api.php?format=json&formatversion=2&action=query&${what}&titles=${encodeURIComponent(titles.join('|'))}&origin=*`
    const res = await this.http.get(url, { headers: { accept: 'application/json' } })
    return asObj(await res.json())
  }
}
