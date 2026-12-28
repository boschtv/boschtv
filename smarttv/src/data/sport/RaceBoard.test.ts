import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { CameraKind, CameraOn, RaceCamera, RaceTeam } from '../../core/Cameras'
import { JsonObj, asObj } from '../../core/Json'
import { Circuits } from './Circuits'
import { DriverSeason, F1ApiParser, RaceFinish } from './F1Api'
import { Driver, EventState, F1Session, F1Standings, SessionKind, Sport, SportEvent, Standing } from './Model'
import { RaceBoard } from './RaceBoard'

const HOUR = 3600_000

const session = (kind: SessionKind, start: number, state: EventState, ...order: string[]) =>
  new SportEvent(kind.name, Sport.F1, 'f1', 'Formula 1', start, start + 2 * HOUR, state, '', null, null,
    new F1Session('Test Grand Prix', kind, 0, kind.name, null, order.map((n, i) => new Driver(i + 1, n, n, null))))
const standings = new F1Standings([
  new Standing(1, 'Lando Norris', 'NOR', 423), new Standing(2, 'Max Verstappen', 'VER', 421),
  new Standing(3, 'Kimi Antonelli', 'ANT', 150), new Standing(4, 'George Russell', 'RUS', 140),
], [])
const camera = (name: string): CameraOn<string> => ({ camera: new RaceCamera(CameraKind.DRIVER, name.substring(0, 3).toUpperCase(), name, RaceTeam.WILLIAMS), channel: name })
const cameras = ['Bearman', 'Russel', 'Norris', 'Verstappen'].map(camera)
const channels = (board: RaceBoard) => board.grid(cameras).map((it) => it[0].channel)
const json = (name: string): JsonObj => asObj(JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8')))!

describe('RaceBoard', () => {
  it('the session on now sets the order, the championship the points', () => {
    const board = new RaceBoard([
      session(SessionKind.QUALIFYING, 0, EventState.DONE, 'Lando Norris'),
      session(SessionKind.RACE, 24 * HOUR, EventState.LIVE, 'Max Verstappen', 'Oliver Bearman', 'Lando Norris'),
    ], standings, 25 * HOUR)
    expect(board.running).toBe(true)
    expect(channels(board)).toEqual(['Verstappen', 'Bearman', 'Norris', 'Russel'])
    const max = board.spot('VERSTAPPEN')!
    expect([max.position, max.rank, max.points]).toEqual([1, 2, 421])
    expect(board.spot('Bearman')!.points).toBeNull()
    expect(board.spot('Hamilton')).toBeNull()
  })

  it('with nothing on, the championship sets the order', () => {
    const board = new RaceBoard([
      session(SessionKind.QUALIFYING, 0, EventState.DONE, 'Max Verstappen'), session(SessionKind.RACE, 24 * HOUR, EventState.PRE),
    ], standings, 10 * HOUR)
    expect(board.session).toBeNull()
    expect(board.running).toBe(false)
    expect(board.shown!.f1!.kind).toBe(SessionKind.QUALIFYING)
    // Misspelt, and still found; one without points comes last.
    expect(channels(board)).toEqual(['Norris', 'Verstappen', 'Russel', 'Bearman'])
  })

  it('a session counts from a little before the start until a while after the end', () => {
    const race = session(SessionKind.RACE, 24 * HOUR, EventState.PRE)
    const cases: Array<[number, boolean]> = [[23 * HOUR, false], [24 * HOUR - 10 * 60_000, true], [27 * HOUR, true], [28 * HOUR, false]]
    for (const [now, on] of cases) expect(new RaceBoard([race], null, now).session !== null, String(now)).toBe(on)
  })

  it('where the photo of a driver is', () => {
    const base = 'https://media.formula1.com/content/dam/fom-website/drivers/'
    expect(RaceBoard.photo('Max Verstappen')).toBe(base + 'M/MAXVER01_Max_Verstappen/maxver01.png.transform/2col/image.png')
    expect(RaceBoard.photo('Sergio Pérez', 3)).toBe(base + 'S/SERPER01_Sergio_Perez/serper01.png.transform/3col/image.png')
    expect(RaceBoard.photo('Kimi Antonelli')).toBe(base + 'K/ANDANT01_Kimi_Antonelli/andant01.png.transform/2col/image.png')
    expect(RaceBoard.photo('Verstappen')).toBeNull()
  })

  it('a circuit is found by its own name or by that of the race', () => {
    const yas = Circuits.of('Yas Marina Circuit', '')!
    expect(Circuits.of(null, 'Abu Dhabi Grand Prix')).toBe(yas)
    expect(yas.points.length).toBeGreaterThan(20)
    expect(Circuits.of('Nowhere Raceway', 'Test Grand Prix')).toBeNull()
    for (const c of Circuits.all) expect(c.points.every(([x, y]) => x! >= 0 && x! <= c.width && y! >= 0 && y! <= c.height), c.name).toBe(true)
  })

  it("what a race's outcome says", () => {
    const race = F1ApiParser.race(json('f1api-race'))!
    expect(race.start).toBe(Date.parse('2026-12-06T13:00:00Z'))
    expect(race.finishes).toEqual([
      new RaceFinish('Verstappen', 4, '1:27:36.635', 0, '1:27.335', false),
      new RaceFinish('Piastri', 5, '+1.672', 0, '1:28.070', false),
      new RaceFinish('Kimi Antonelli', 2, '+2.315', 0, '1:28.226', false),
      new RaceFinish('Pérez', 22, null, 2, '1:30.157', false),
      new RaceFinish('Lindblad', 9, null, 0, null, true),
      new RaceFinish('Bottas', 21, null, 0, '1:31.568', true),
    ])
    expect(F1ApiParser.season(json('f1api-season'))).toEqual([
      new DriverSeason('Kimi Antonelli', RaceTeam.MERCEDES, 10), new DriverSeason('Verstappen', RaceTeam.RED_BULL, 5),
      new DriverSeason('Lawson', RaceTeam.RACING_BULLS, 0), new DriverSeason('Bortoleto', RaceTeam.AUDI, 0),
      new DriverSeason('Bottas', RaceTeam.CADILLAC, 0),
    ])
  })

  it('gaps of a minute and more', () => {
    const start = Date.parse('2026-12-06T13:00:00Z')
    const finishes = [['A One', '1:30:00.000'], ['B Two', '+59.940'], ['C Three', '+1:00.005'], ['D Four', '+2:14.443']].map(([name, time]) => new RaceFinish(name!, 1, time!, 0, null, false))
    const board = new RaceBoard([session(SessionKind.RACE, start, EventState.DONE, ...finishes.map((it) => it.name))], standings, start + 24 * HOUR, { start, finishes }, [])
    expect(finishes.map((it) => board.interval(it.name))).toEqual(['1:30:00.000', '+59.940', '+0.065', '+1:14.438'])
  })

  it('the outcome belongs to its own race', () => {
    const result = F1ApiParser.race(json('f1api-race'))!
    const names = ['Max Verstappen', 'Oscar Piastri', 'Kimi Antonelli', 'Sergio Pérez', 'Valtteri Bottas']
    const season = F1ApiParser.season(json('f1api-season'))!
    const board = (kind: SessionKind, start: number, state: EventState) =>
      new RaceBoard([session(kind, start, state, ...names)], standings, start + 24 * HOUR, result, season)
    const own = board(SessionKind.RACE, result.start - HOUR, EventState.DONE)
    expect(own.finish('Oscar Piastri')!.time).toBe('+1.672')
    expect(names.map((it) => own.gained(it))).toEqual([3, 3, -1, 18, null])
    // To the car ahead: 2.315 less 1.672. Laps down or out: not known.
    expect(names.map((it) => own.interval(it))).toEqual(['1:27:36.635', '+1.672', '+0.643', null, null])
    expect(own.fastest!.name).toBe('Verstappen')
    expect([own.climber![0].name, own.climber![1]]).toEqual(['Pérez', 18])
    expect(own.wins('Kimi Antonelli')).toBe(10)
    expect(own.team('Max Verstappen')).toBe(RaceTeam.RED_BULL)
    for (const other of [
      board(SessionKind.RACE, result.start + 7 * 24 * HOUR, EventState.DONE), board(SessionKind.RACE, result.start, EventState.LIVE),
      board(SessionKind.QUALIFYING, result.start, EventState.DONE),
    ]) {
      expect(other.finish('Oscar Piastri')).toBeNull()
      expect(other.fastest).toBeNull()
    }
  })
})
