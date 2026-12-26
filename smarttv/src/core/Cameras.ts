import { distinctBy, groupBy, mapNotNull, sortedBy, sortedByDescending } from '../kit/collections'
import { KEnum, Regex, isBlank, trim } from './Kt'
import { Titles } from './Text'

export type CameraKindName = 'MAIN' | 'MAP' | 'DATA' | 'ONBOARDS' | 'DRIVER'

/** What a channel of a race weekend shows. */
export class CameraKind extends KEnum<CameraKindName> {
  /** An ordinary broadcast, with commentary. */
  static readonly MAIN = new CameraKind('MAIN', 0)
  /** Where every car is on the track. */
  static readonly MAP = new CameraKind('MAP', 1)
  /** Lap times and sectors. */
  static readonly DATA = new CameraKind('DATA', 2)
  /** One picture that goes from car to car. */
  static readonly ONBOARDS = new CameraKind('ONBOARDS', 3)
  /** The camera in one driver's car. */
  static readonly DRIVER = new CameraKind('DRIVER', 4)
}

export type RaceTeamName =
  | 'RED_BULL' | 'FERRARI' | 'MERCEDES' | 'MCLAREN' | 'ASTON_MARTIN' | 'ALPINE' | 'WILLIAMS' | 'HAAS'
  | 'RACING_BULLS' | 'AUDI' | 'SAUBER' | 'CADILLAC'

/** The teams on the grid: what to call them, their colour, and how providers write them (longest first). */
export class RaceTeam extends KEnum<RaceTeamName> {
  static readonly entries: RaceTeam[] = []
  readonly spellings: string[]

  private constructor(name: RaceTeamName, readonly title: string, readonly colour: number, ...spellings: string[]) {
    super(name, RaceTeam.entries.length)
    this.spellings = spellings
    RaceTeam.entries.push(this)
  }

  static readonly RED_BULL = new RaceTeam('RED_BULL', 'Red Bull Racing', 0xff3671c6, 'red bull racing', 'redbull racing', 'red bull', 'redbull')
  static readonly FERRARI = new RaceTeam('FERRARI', 'Ferrari', 0xffe8002d, 'scuderia ferrari', 'ferrari')
  static readonly MERCEDES = new RaceTeam('MERCEDES', 'Mercedes', 0xff27f4d2, 'mercedes amg', 'mercedes')
  static readonly MCLAREN = new RaceTeam('MCLAREN', 'McLaren', 0xffff8000, 'mclaren', 'mc laren')
  static readonly ASTON_MARTIN = new RaceTeam('ASTON_MARTIN', 'Aston Martin', 0xff229971, 'aston martin', 'aston')
  static readonly ALPINE = new RaceTeam('ALPINE', 'Alpine', 0xffff87bc, 'alpine')
  static readonly WILLIAMS = new RaceTeam('WILLIAMS', 'Williams', 0xff64c4ff, 'williams')
  static readonly HAAS = new RaceTeam('HAAS', 'Haas', 0xffb6babd, 'haas f1 team', 'haas team', 'haasteam', 'haas')
  // Its old name is still in many lists.
  static readonly RACING_BULLS = new RaceTeam('RACING_BULLS', 'Racing Bulls', 0xff6692ff, 'racing bulls', 'racig bulls', 'alpha tauri', 'alphatauri')
  static readonly AUDI = new RaceTeam('AUDI', 'Audi', 0xffd0563f, 'sauber audi', 'kick sauber audi', 'audi')
  static readonly SAUBER = new RaceTeam('SAUBER', 'Sauber', 0xff52e252, 'kick sauber', 'stake sauber', 'sauber')
  static readonly CADILLAC = new RaceTeam('CADILLAC', 'Cadillac', 0xffd4c08a, 'cadillac')
}

/** One camera, read from the name of its channel. A driver has a [code] ("VER"), a [driver] and a [team]. */
export class RaceCamera {
  constructor(readonly kind: CameraKind, readonly code: string = '', readonly driver: string = '', readonly team: RaceTeam | null = null) {}
}

/** A channel and the camera it carries. */
export interface CameraOn<T> {
  readonly camera: RaceCamera
  readonly channel: T
}

/**
 * The cameras of one provider group. [drivers] come team by team, in the order the provider first names the
 * teams.
 */
export class CameraSet<T> {
  constructor(readonly broadcast: T | null, readonly extras: Array<CameraOn<T>>, readonly drivers: Array<CameraOn<T>>) {}

  get teams(): Array<Array<CameraOn<T>>> {
    return Array.from(groupBy(this.drivers, (d) => d.camera.team).values())
  }

  /** The order to step through them: the broadcast, the extra pictures, the drivers. */
  get all(): T[] {
    const main: T[] = this.broadcast !== null ? [this.broadcast] : []
    return main.concat(this.extras.map((e) => e.channel), this.drivers.map((d) => d.channel))
  }
}

const race = new Regex('(?:^| )(?:f ?1|formula ?1|formula one|formule ?1|formel ?1)(?: |$)')
// Races of before, other classes and programmes about them: no picture of the race that is on now.
const other = new Regex('(?:^| )(?:replays?|herhaling(?:en)?|seasons?|seizoen(?:en)?|schema|kids|classics?|f ?[23]|formula ?[23]|formule ?[23]|formel ?[23]|(?:19|20)\\d\\d)(?: |$)')
const map = new Regex('(?:^| )(?:tracker|track map|track position(?:s|ing)?)(?: |$)')
const data = new Regex('(?:^| )(?:data channel|data|live timing|timing)(?: |$)')
const onboards = new Regex('(?:^| )on ?boards?(?: |$)')
const service = new Regex('^(?:f ?1 tv pro|f ?1 tv|f ?1)(?: |$)')
const letters = new Regex('^[a-z ]+$')
const teams: Array<[string, RaceTeam]> = sortedByDescending(
  RaceTeam.entries.reduce<Array<[string, RaceTeam]>>((all, t) => all.concat(t.spellings.map((s): [string, RaceTeam] => [s, t])), []),
  (p) => p[0].length,
)
// Three letters before a name are the driver's code ("OSC PIASTRI"), except where they are a first name.
const firstNames = new Set(['max', 'leo', 'jos', 'jan', 'tom', 'ben', 'sam', 'dan', 'jon', 'jak', 'kim'])

/** The fewest drivers in a group that make it a set of cameras: one name that happens to end in "Williams" is none. */
const DRIVERS = 3

function driver(folded: string): RaceCamera | null {
  const n = trim(service.replace(folded, ''))
  const found = teams.find(([s]) => n.endsWith(' ' + s))
  if (!found) return null
  const [spelling, team] = found
  const said = trim(n.substring(0, n.length - spelling.length))
  if (!letters.matches(said)) return null
  let words = said.split(' ').filter((w) => w.length > 0)
  if (words.length > 1) {
    const first = words[0]!
    const code = first.length >= 3 && first.length <= 4 && words.slice(1).some((w) => w.startsWith(first))
    if (code || (first.length === 3 && !firstNames.has(first))) words = words.slice(1)
  }
  if (words.length > 3) return null
  const surname = words[words.length - 1]!
  return new RaceCamera(CameraKind.DRIVER, surname.substring(0, 3).toUpperCase(), words.map((w) => w.charAt(0).toUpperCase() + w.substring(1)).join(' '), team)
}

/**
 * Providers list the cameras of a Formula 1 weekend as channels of their own: "VER VERSTAPPEN ┃ RED BULL
 * RACING", "F1 TV PRO | DATA CHANNEL", "MAP TRACKER". These rules say which channel is which camera, and
 * which ones belong together.
 */
export const Cameras = {
  /** The camera a channel called [name] carries; null for one that has nothing to do with a race. */
  read(name: string): RaceCamera | null {
    const n = Titles.fold(name)
    if (isBlank(n)) return null
    const d = driver(n)
    if (d) return d
    if (other.containsMatchIn(n)) return null
    if (map.containsMatchIn(n)) return new RaceCamera(CameraKind.MAP)
    if (data.containsMatchIn(n)) return new RaceCamera(CameraKind.DATA)
    if (onboards.containsMatchIn(n)) return new RaceCamera(CameraKind.ONBOARDS)
    if (race.containsMatchIn(n)) return new RaceCamera(CameraKind.MAIN)
    return null
  },

  /**
   * The cameras among the channels of one group; null when they are no set: fewer than [DRIVERS] drivers, and
   * not two different extra pictures either ("Timing" next to "Track positioning").
   */
  set<T>(channels: readonly T[], name: (item: T) => string): CameraSet<T> | null {
    const read = mapNotNull(channels, (channel): CameraOn<T> | null => {
      const camera = Cameras.read(name(channel))
      return camera && { camera, channel }
    })
    const drivers = distinctBy(read.filter((r) => r.camera.kind === CameraKind.DRIVER), (r) => [r.camera.code, r.camera.driver, r.camera.team!.name].join('|'))
    const extras = sortedBy(
      distinctBy(read.filter((r) => r.camera.kind !== CameraKind.DRIVER && r.camera.kind !== CameraKind.MAIN), (r) => r.camera.kind),
      (r) => r.camera.kind.ordinal,
    )
    const enough = drivers.length >= DRIVERS
    if (!enough && extras.length < 2) return null
    const broadcast = read.find((r) => r.camera.kind === CameraKind.MAIN)
    const byTeam: Array<CameraOn<T>> = []
    if (enough) groupBy(drivers, (d) => d.camera.team).forEach((list) => byTeam.push(...list))
    return new CameraSet(broadcast ? broadcast.channel : null, extras, byTeam)
  },
}
