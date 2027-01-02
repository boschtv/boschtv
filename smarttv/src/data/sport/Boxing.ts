/** data/sport/Boxing.kt */
import type { Http } from '../../kit/http'
import { Mutex, orNull } from '../../kit/scope'
import { type BoxingNight, BoxingParser } from './BoxingParser'
import { EventState } from './Model'
import type { Tournament } from './Tournament'
import { Wikipedia } from './Wikipedia'

const MINUTE = 60_000

/**
 * The fights of a boxing night, from the Wikipedia page of its main event ([BoxingParser]): no free service has them.
 * Only asked for when somebody opens the night, which the guide gave us. Most small ones have no page.
 */
export class Boxing {
  private readonly wikipedia: Wikipedia
  private readonly lock = new Mutex()
  private readonly known = new Map<string, { night: BoxingNight | null; until: number }>()

  constructor(http: Http) {
    this.wikipedia = new Wikipedia(http)
  }

  /** Null without a page, and for a night that is not called after its two fighters. */
  night(t: Tournament, now: number = Date.now()): Promise<BoxingNight | null> {
    return this.lock.withLock(async () => {
      const names = (t.words[0] ?? '').split(' ')
      if (t.id.indexOf('fight.') !== 0 || names.length !== 2 || /\d/.test(t.words[0]!)) return null
      const old = this.known.get(t.id)
      if (old !== undefined && now < old.until) return old.night
      const search = encodeURIComponent(names.map((it) => `intitle:"${it}"`).join(' ') + ' boxing')
      const answer = await orNull(async () => ({
        night: BoxingParser.night(await this.wikipedia.query(`generator=search&gsrlimit=4&gsrnamespace=0&prop=revisions&rvprop=content|timestamp&rvslots=main&gsrsearch=${search}`), t),
      }))
      const on = t.session(now)?.state(now) === EventState.LIVE
      const night = answer?.night ?? old?.night ?? null
      this.known.set(t.id, { night, until: now + (answer === null ? 1 : on ? 4 : 30) * MINUTE })
      return night
    })
  }
}
