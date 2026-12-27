import type { Page } from '@playwright/test'

/** The order the drivers of the stand-in race drive in: [first name, surname, points]. */
const GRID: Array<[string, string, number]> = [
  ['Max', 'Verstappen', 421], ['Lando', 'Norris', 390], ['Kimi', 'Antonelli', 442], ['Charles', 'Leclerc', 301], ['Isack', 'Hadjar', 188],
  ['George', 'Russell', 344], ['Oscar', 'Piastri', 356], ['Lewis', 'Hamilton', 255], ['Fernando', 'Alonso', 61], ['Carlos', 'Sainz', 74],
  ['Alexander', 'Albon', 70], ['Pierre', 'Gasly', 52], ['Franco', 'Colapinto', 21], ['Oliver', 'Bearman', 44], ['Esteban', 'Ocon', 38],
  ['Liam', 'Lawson', 40], ['Arvid', 'Lindblad', 28], ['Nico', 'Hulkenberg', 33], ['Gabriel', 'Bortoleto', 19], ['Lance', 'Stroll', 12],
  ['Sergio', 'Perez', 9], ['Valtteri', 'Bottas', 4],
]
const TEAMS: Array<[string, number]> = [['Mercedes', 786], ['McLaren', 746], ['Red Bull', 609], ['Ferrari', 556], ['Williams', 144], ['Haas', 82], ['Aston Martin', 73], ['Alpine', 73], ['Racing Bulls', 68], ['Audi', 52], ['Cadillac', 13]]

/**
 * A race on now, in place of ESPN's scoreboard: lap 34, 22 drivers in the order of [GRID]. The other sports are
 * empty and f1api.dev knows nothing, as during a real race. [over]: the race has just been driven, and f1api.dev
 * has its outcome: everyone 1.250 seconds behind the car ahead, the last two a lap or more down.
 */
export async function raceOn(page: Page, over = false): Promise<void> {
  const at = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString().slice(0, 16) + 'Z'
  const session = (id: string, abbreviation: string, hours: number, state: string, period: number) => ({
    id, date: at(hours), type: { id: '3', abbreviation },
    status: { clock: 0, displayClock: '0:00', period, type: { id: '1', state, completed: state === 'post' } },
    competitors: GRID.map(([first, last], i) => ({ id: `${i}`, type: 'athlete', order: i + 1, winner: false, athlete: { fullName: `${first} ${last}`, displayName: `${first} ${last}`, shortName: `${first[0]}. ${last}` } })),
  })
  const race = session('5', 'Race', over ? -3 : -1, over ? 'post' : 'in', over ? 58 : 34)
  const scoreboard = {
    events: [{
      id: '1', name: 'Abu Dhabi Grand Prix', shortName: 'Abu Dhabi GP', date: at(-51), endDate: race.date, status: race.status,
      circuit: { id: '744', fullName: 'Yas Marina Circuit', address: { city: 'Abu Dhabi', country: 'United Arab Emirates' } },
      competitions: [session('1', 'FP1', -51, 'post', 25), session('2', 'FP2', -47, 'post', 30), session('3', 'FP3', -27, 'post', 17), session('4', 'Qual', -23, 'post', 15), race],
    }],
  }
  const stats = (rank: number, points: string, n: number) => [{ name: 'rank', value: rank }, { name: points, value: n }]
  const standings = {
    children: [
      { name: 'Driver Standings', standings: { entries: GRID.slice().sort((a, b) => b[2] - a[2]).map(([first, last, n], i) => ({ athlete: { displayName: `${first} ${last}`, name: `${first} ${last}`, shortName: `${first[0]}. ${last}` }, stats: stats(i + 1, 'championshipPts', n) })) } },
      { name: 'Constructor Standings', standings: { entries: TEAMS.map(([name, n], i) => ({ team: { name, displayName: name }, stats: stats(i + 1, 'points', n) })) } },
    ],
  }
  await page.route(/api\.espn\.com/, (route) => {
    const url = decodeURIComponent(route.request().url())
    const body = !/racing\/f1/.test(url) ? { events: [] } : /standings/.test(url) ? standings : scoreboard
    return route.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) })
  })
  const time = (i: number) => (i === 0 ? '1:27:36.635' : i >= GRID.length - 2 ? `+${i - GRID.length + 3} lap${i === GRID.length - 1 ? 's' : ''}` : `+${(i * 1.25).toFixed(3)}`)
  const outcome = {
    races: {
      date: race.date.slice(0, 10), time: `${race.date.slice(11, 16)}:00Z`,
      results: GRID.map(([name, surname], i) => ({ position: i + 1, points: 0, gridPosition: i + 1, time: time(i), fastLap: null, retired: null, driver: { name, surname }, team: { teamName: 'Haas F1 Team' } })),
    },
  }
  await page.route(/f1api\.dev/, (route) =>
    over && /last\/race/.test(route.request().url())
      ? route.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(outcome) })
      : route.fulfill({ status: 503, body: '' }))
}
