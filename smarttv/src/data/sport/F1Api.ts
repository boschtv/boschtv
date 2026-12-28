import { JsonObj, asObj } from '../../core/Json'
import { RaceTeam } from '../../core/Cameras'
import { mapNotNull } from '../../kit/collections'
import type { Http } from '../../kit/http'
import { orNull } from '../../kit/scope'

/**
 * What a driver did in a race. [grid]: the place they started from. [time]: the winner's own, for the others the
 * gap to it ("+1.672"); null for someone who is [lapsDown] or [out]. [lap]: their fastest ("1:27.335").
 */
export class RaceFinish {
  constructor(
    readonly name: string,
    readonly grid: number | null,
    readonly time: string | null,
    readonly lapsDown: number,
    readonly lap: string | null,
    readonly out: boolean,
  ) {}
}

/** The outcome of the race that began at [start]. */
export class RaceResult {
  constructor(readonly start: number, readonly finishes: RaceFinish[]) {}
}

/** A driver's season: who they drive for and how many races they won. */
export class DriverSeason {
  constructor(readonly name: string, readonly team: RaceTeam | null, readonly wins: number) {}
}

interface Entry {
  readonly at: number
  readonly value: unknown
}

const API = 'https://f1api.dev/api'
const KEEP = 15 * 60_000
const RETRY = 2 * 60_000

/**
 * What ESPN doesn't tell of Formula 1, from f1api.dev (free, no key): times, gaps, starting places, fastest laps
 * and wins. Filled in after a race, never during one. One person's project, so nothing may wait for it or need
 * it: a short timeout, and no answer is an empty one.
 */
export class F1Api {
  private readonly cache = new Map<string, Entry>()

  constructor(private readonly http: Http) {}

  /** The last race with a result. */
  lastRace(): Promise<RaceResult | null> {
    return this.cached(`${API}/current/last/race`, (it) => F1ApiParser.race(it))
  }

  async season(): Promise<DriverSeason[]> {
    return (await this.cached(`${API}/current/drivers-championship`, (it) => F1ApiParser.season(it))) ?? []
  }

  /** An answer is kept for a quarter of an hour, no answer for two minutes; until a new one comes the last one stands. */
  private async cached<T>(url: string, parse: (root: JsonObj) => T | null): Promise<T | null> {
    const hit = this.cache.get(url)
    const now = Date.now()
    const last = hit === undefined ? null : (hit.value as T | null)
    if (hit !== undefined && now < hit.at) return last
    const fresh = await orNull(async () => {
      // Only "accept": it is one of the headers a page may send without asking first (no preflight).
      const root = asObj(await (await this.http.get(url, { headers: { accept: 'application/json' }, timeoutMs: 5000 })).json())
      return root === null ? null : parse(root)
    })
    this.cache.set(url, { at: now + (fresh !== null ? KEEP : RETRY), value: fresh ?? last })
    return fresh ?? last
  }
}

const laps = /^\+(\d+) laps?$/

/** f1api.dev's JSON as our own model. */
export const F1ApiParser = {
  race(root: JsonObj): RaceResult | null {
    const race = root.obj('races')
    if (race === null) return null
    const start = Date.parse(`${race.str('date')}T${race.str('time')}`)
    if (isNaN(start)) return null
    const finishes = mapNotNull(race.list('results'), (it) => {
      const r = asObj(it)
      const name = r?.obj('driver')?.str('surname') ?? null
      if (r === null || name === null) return null
      const said = (r.str('time') ?? '').trim()
      const down = laps.exec(said)
      const timed = said.indexOf(':') >= 0 || said.indexOf('.') >= 0
      const grid = r.int('gridPosition')
      return new RaceFinish(name, grid !== null && grid > 0 ? grid : null, timed ? said : null, down === null ? 0 : Number(down[1]), r.str('fastLap'), said.startsWith('DNF'))
    })
    return finishes.length > 0 ? new RaceResult(start, finishes) : null
  },

  season(root: JsonObj): DriverSeason[] | null {
    const list = mapNotNull(root.list('drivers_championship'), (it) => {
      const d = asObj(it)
      const name = d?.obj('driver')?.str('surname') ?? null
      if (d === null || name === null) return null
      const id = d.str('teamId') ?? ''
      return new DriverSeason(name, id === 'rb' ? RaceTeam.RACING_BULLS : RaceTeam.of(id.replace(/_/g, ' ')), d.int('wins') ?? 0)
    })
    return list.length > 0 ? list : null
  },
}
