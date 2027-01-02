import type { CameraOn, RaceTeam } from '../../core/Cameras'
import { Titles } from '../../core/Text'
import { distinctBy, mapNotNull, maxByOrNull, minByOrNull, sortedBy } from '../../kit/collections'
import { substringAfterLast } from '../../kit/strings'
import type { DriverSeason, RaceFinish, RaceResult } from './F1Api'
import { EventState, F1Standings, SessionKind, SportEvent } from './Model'

const BEFORE = 45 * 60_000
const AFTER = 90 * 60_000

/** Longer than any pause within a season. */
const BREAK = 40 * 24 * 60 * 60_000

/** Two sources can differ about when a race began, never by a day. */
const SAME = 24 * 60 * 60_000

/** "1:27.335" in milliseconds. */
function millis(lap: string): number {
  const p = lap.split(/[:.]/).filter((it) => /^\d+$/.test(it)).map(Number)
  return p.length === 3 ? (p[0]! * 60 + p[1]!) * 1000 + p[2]! : Number.MAX_VALUE
}

/** "+1:14.443" in milliseconds; null for what isn't a gap. */
function gap(time: string | null): number | null {
  const p = time === null ? null : /^\+(?:(\d+):)?(\d+)\.(\d+)$/.exec(time)
  return p === null ? null : (Number(p[1] ?? 0) * 60 + Number(p[2])) * 1000 + Number(p[3])
}

function plus(ms: number): string {
  const rest = '.' + String(ms % 1000).padStart(3, '0')
  const s = Math.floor(ms / 1000)
  return s < 60 ? `+${s}${rest}` : `+${Math.floor(s / 60)}:` + String(s % 60).padStart(2, '0') + rest
}

function surname(name: string): string {
  return substringAfterLast(Titles.fold(name), ' ')
}

/** Drivers whose picture is filed under another first name than the one they race with. */
const filedAs: Record<string, string | undefined> = { 'kimi antonelli': 'andrea' }

/**
 * A driver as the race shows them: [position] in the session, [rank] and [points] in the championship, and a
 * [photo] (cut out, on nothing). What isn't known is null.
 */
export class RaceSpot {
  constructor(
    readonly name: string,
    readonly position: number | null,
    readonly rank: number | null,
    readonly points: number | null,
    readonly photo: string | null,
  ) {}
}

/**
 * What Formula 1's scoreboard says at [now]: the sessions of the [weekend] and the championship ([standings]).
 * [last] and [season] come from elsewhere and may be missing.
 */
export class RaceBoard {
  /** The session on now, or the one about to start or just over; null in between. */
  readonly session: SportEvent | null

  /** The race of the weekend. */
  readonly race: SportEvent | null

  /** Weeks from the next race the season is over, or has yet to begin: the standings are the final ones. */
  readonly over: boolean

  /** The outcome of the race in [shown]: only once it is over, and only its own, not that of the race before. */
  private readonly result: RaceResult | null

  constructor(
    readonly weekend: SportEvent[],
    readonly standings: F1Standings | null,
    now: number,
    last: RaceResult | null = null,
    private readonly season: DriverSeason[] = [],
  ) {
    this.session = maxByOrNull(weekend.filter((it) => it.state === EventState.LIVE), (it) => it.start)
      ?? maxByOrNull(weekend.filter((it) => now > it.start - BEFORE && now < it.end + AFTER), (it) => it.start)
    this.race = weekend.find((it) => it.f1?.kind === SessionKind.RACE) ?? weekend[weekend.length - 1] ?? null
    this.over = this.race !== null && this.race.state === EventState.PRE && this.race.start - now > BREAK
    const e = this.shown
    const own = last !== null && e !== null && e.f1?.kind === SessionKind.RACE && e.state === EventState.DONE && Math.abs(e.start - last.start) < SAME
    this.result = own ? last : null
  }

  /** The session to show when asked for: [session], else the last one that was driven, else the first to come. */
  get shown(): SportEvent | null {
    return this.session ?? maxByOrNull(this.weekend.filter((it) => it.state === EventState.DONE), (it) => it.start) ?? minByOrNull(this.weekend, (it) => it.start)
  }

  /** Whether the drivers stand in the order of the session now; otherwise it is that of the championship. */
  get running(): boolean {
    return (this.session?.f1?.order ?? []).length > 0
  }

  /** How the race went for [name]; null while there is no outcome. */
  finish(name: string): RaceFinish | null {
    return this.result?.finishes.find((it) => surname(it.name) === surname(name)) ?? null
  }

  /**
   * How far behind the car that finished just ahead [name] was ("+0.643"), and the winner's own time. Null when
   * that can't be told: of someone laps down only the laps are known.
   */
  interval(name: string): string | null {
    const all = this.result?.finishes ?? []
    const i = all.findIndex((it) => surname(it.name) === surname(name))
    if (i <= 0) return all[i]?.time ?? null
    const own = gap(all[i]!.time)
    const ahead = i === 1 ? 0 : gap(all[i - 1]!.time)
    return own === null || ahead === null || own < ahead ? null : plus(own - ahead)
  }

  /** The places [name] won (or lost, below zero) from the start to the finish; null for someone who dropped out. */
  gained(name: string): number | null {
    const f = this.finish(name)
    if (f === null || f.out || f.grid === null) return null
    const place = this.shown?.f1?.order.find((it) => surname(it.name) === surname(name))?.position
    return place === undefined ? null : f.grid - place
  }

  /** Whose lap was the fastest of the race. */
  get fastest(): RaceFinish | null {
    return this.result === null ? null : minByOrNull(this.result.finishes.filter((it) => it.lap !== null), (it) => millis(it.lap!))
  }

  /** Who won the most places, and how many; null when nobody won any. */
  get climber(): [RaceFinish, number] | null {
    if (this.result === null) return null
    const best = maxByOrNull(mapNotNull(this.result.finishes, (f): [RaceFinish, number] | null => {
      const n = this.gained(f.name)
      return n === null ? null : [f, n]
    }), (it) => it[1])
    return best !== null && best[1] > 0 ? best : null
  }

  team(name: string): RaceTeam | null {
    return this.season.find((it) => surname(it.name) === surname(name))?.team ?? null
  }

  wins(name: string): number {
    return this.season.find((it) => surname(it.name) === surname(name))?.wins ?? 0
  }

  private known: RaceSpot[] | null = null

  private get spots(): RaceSpot[] {
    if (this.known !== null) return this.known
    const order = this.session?.f1?.order ?? []
    const drivers = this.standings?.drivers ?? []
    const names = distinctBy(order.map((it) => it.name).concat(drivers.map((it) => it.name)), surname)
    this.known = names.map((name) => {
      const rank = drivers.find((it) => surname(it.name) === surname(name))
      const place = order.find((it) => surname(it.name) === surname(name))
      return new RaceSpot(name, place?.position ?? null, rank?.rank ?? null, rank?.points ?? null, RaceBoard.photo(name))
    })
    return this.known
  }

  /** The driver a channel or a list calls [name] ("Verstappen", "Max Verstappen", "RUSSEL"). */
  spot(name: string): RaceSpot | null {
    const s = surname(name)
    const exact = this.spots.find((it) => surname(it.name) === s)
    if (exact !== undefined) return exact
    // Providers misspell: three letters that only one driver's name starts with are enough.
    const near = this.spots.filter((it) => surname(it.name).substring(0, 3) === s.substring(0, 3))
    return near.length === 1 ? near[0]! : null
  }

  /** The number a driver has on the grid: the place in the session, or in the championship when none is on. */
  number(spot: RaceSpot | null): number | null {
    return (this.running ? spot?.position : spot?.rank) ?? null
  }

  /** The cameras of the drivers as a starting grid: in the order of [number], those it doesn't know last, as they came. */
  grid<T>(drivers: ReadonlyArray<CameraOn<T>>): Array<[CameraOn<T>, RaceSpot | null]> {
    return sortedBy(drivers.map((it): [CameraOn<T>, RaceSpot | null] => [it, this.spot(it.camera.driver)]), (it) => this.number(it[1]) ?? Number.MAX_VALUE)
  }

  /**
   * Formula 1's own picture of a driver, from the full name: "Max Verstappen" is
   * "M/MAXVER01_Max_Verstappen/maxver01.png". Someone without one gives an error, never another driver.
   */
  static photo(name: string, columns: number = 2): string | null {
    const words = Titles.fold(name).split(' ').filter((it) => it.length > 0)
    if (words.length < 2) return null
    const code = (filedAs[words.join(' ')] ?? words[0]!).substring(0, 3) + words[words.length - 1]!.substring(0, 3) + '01'
    const said = words.map((w) => w.charAt(0).toUpperCase() + w.substring(1)).join('_')
    return `https://media.formula1.com/content/dam/fom-website/drivers/${said.charAt(0)}/${code.toUpperCase()}_${said}/${code}.png.transform/${columns}col/image.png`
  }
}
