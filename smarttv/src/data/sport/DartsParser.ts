import { Regex, toDoubleOrNull, trim } from '../../core/Kt'
import { mapNotNull, sortedBy, sumOf } from '../../kit/collections'
import { substringAfterLast, substringBefore } from '../../kit/strings'
import { EventState, SportKind } from './Model'
import { Bout, Session, Side, Stage, Tournament } from './Tournament'
import { wallMs } from './Zones'

const MIN = 60_000
const months = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']

const day = new Regex('\\|title=\\s*(?:[A-Za-z]+day,? )?(\\d{1,2} [A-Za-z]+ \\d{4})\\s*\\}\\}')
const caption = new Regex('\\|\\+[^\\n]*session[^\\n]*?\\((\\d{1,2}):(\\d{2})')
const numberCell = new Regex("^\\|\\s*'''(\\d+)'''")
const roundCell = new Regex('^(\\d|QF|SF|F)$')
const player = new Regex('\\{\\{PDCFlag\\|([^|}]+)([^}]*)\\}\\}')
const average = new Regex('avg=([\\d.]+)')
const won = new Regex('\\|\\s*b\\s*=\\s*1')
const score = new Regex('\\{\\{dart score\\|(\\d+)\\|(\\d+)')
const scheduleStart = new Regex('\\n==\\s*Schedule\\s*==')
const nextSection = new Regex('\\n==[^=]')
const rowBreak = new Regex('\\n\\|-[^\\n]*\\n')

/** Sets needed to win in each round: tells a match that is over from one the page is being filled in for. */
function toWin(stage: Stage, round: number): number {
  if (stage === Stage.QUARTER_FINAL) return 5
  if (stage === Stage.SEMI_FINAL) return 6
  if (stage === Stage.FINAL) return 7
  return round <= 2 ? 3 : 4
}

/** "12 December 2026" (`DateTimeFormatter.ofPattern("d MMMM yyyy")`): year, month, day. */
function dateOf(text: string): [number, number, number] | null {
  const parts = text.split(' ')
  const month = months.indexOf((parts[1] ?? '').toLowerCase()) + 1
  return month === 0 ? null : [Number(parts[2]), month, Number(parts[0])]
}

function pair(cell: string): [number, number] | null {
  const m = score.find(cell)
  return m === null ? null : [Number(m.groupValues[1]), Number(m.groupValues[2])]
}

/** "Michael van Gerwen" is "M. van Gerwen". */
function shortName(name: string): string {
  const w = name.split(' ')
  return w.length < 2 ? name : `${w[0]!.slice(0, 1)}. ${w.slice(1).join(' ')}`
}

function side(cell: string | undefined, sets: number | null, legs: number[], winner: boolean): Side | null {
  const m = cell === undefined ? null : player.find(cell)
  if (m === null) return null
  const name = trim(substringBefore(m.groupValues[1]!, '('))
  if (name.length === 0) return null
  const rest = m.groupValues[2]!
  const avg = average.find(rest)
  return new Side(name, shortName(name), null, null, avg === null ? null : toDoubleOrNull(avg.groupValues[1]!), null,
    sets, legs, winner || won.containsMatchIn(rest))
}

function session(start: number, table: string): Session | null {
  let stage = Stage.ROUND
  let round = 1
  const bouts = mapNotNull(rowBreak.split(table), (row) => {
    const found = numberCell.find(trim(row))
    if (found === null) return null
    const no = found.groupValues[1]!
    const cells = trim(row).split('\n')[0]!.split('||').map(trim).slice(1)
    // Only the first match of a round has a cell for it, which stands for the ones below as well.
    const first = cells[0]
    const r = first === undefined ? null : roundCell.find(trim(substringAfterLast(first, '|')))
    if (r !== null) {
      cells.shift()
      if (r.value === 'QF') { stage = Stage.QUARTER_FINAL; round = 0 }
      else if (r.value === 'SF') { stage = Stage.SEMI_FINAL; round = 0 }
      else if (r.value === 'F') { stage = Stage.FINAL; round = 0 }
      else { stage = Stage.ROUND; round = Number(r.value) }
    }
    const sets = cells[1] === undefined ? null : pair(cells[1])
    const legs = mapNotNull(cells.slice(3), pair)
    const over = sets !== null && Math.max(sets[0], sets[1]) >= toWin(stage, round)
    const started = sets !== null && (over || sets[0] + sets[1] > 0 || legs.length > 0)
    return new Bout(no.replace(/^0+/, '') || no, stage, round, start,
      over ? EventState.DONE : started ? EventState.LIVE : EventState.PRE,
      side(cells[0], started ? sets![0] : null, legs.map((it) => it[0]), over && sets![0] > sets![1]),
      side(cells[2], started ? sets![1] : null, legs.map((it) => it[1]), over && sets![1] > sets![0]))
  })
  if (bouts.length === 0) return null
  // A match takes some three quarters of an hour in the first rounds and up to two at the end.
  const minutes = sumOf(bouts, (b) => b.stage === Stage.FINAL ? 150 : b.stage === Stage.SEMI_FINAL ? 110 : b.stage === Stage.QUARTER_FINAL ? 90 : b.round <= 2 ? 55 : 75)
  return new Session(start, start + minutes * MIN, bouts)
}

/**
 * The World Darts Championship from the text of its Wikipedia page: nobody else gives sets, legs and averages for
 * free. The Schedule section has a block per day, a table per session and a line per match. People write that page by
 * hand, so a line that is not as expected is skipped, never guessed at.
 */
export const DartsParser = {
  worlds(year: number, text: string, now: number): Tournament | null {
    const head = scheduleStart.find(text)
    if (head === null) return null
    const after = text.slice(head.last)
    const next = nextSection.find(after)
    const schedule = next === null ? after : after.slice(0, next.start)
    const days = day.findAll(schedule)
    const sessions: Session[] = []
    days.forEach((d, i) => {
      const on = dateOf(d.groupValues[1]!)
      if (on === null) return
      const block = schedule.slice(d.last, days[i + 1]?.start ?? schedule.length)
      const tables = caption.findAll(block)
      tables.forEach((c, n) => {
        const start = wallMs('Europe/London', on[0], on[1], on[2], Number(c.groupValues[1]), Number(c.groupValues[2]))
        if (start === null) return
        const s = session(start, block.slice(c.last, tables[n + 1]?.start ?? block.length))
        if (s !== null) sessions.push(s)
      })
    })
    if (sessions.length === 0) return null
    return new Tournament(`pdc.worlds.${year}`, 'World Darts Championship', SportKind.DARTS, 'Alexandra Palace, London',
      ['world darts championship', 'wk darts', 'wereldkampioenschap darts', 'darts wm', 'wm darts', 'championnat du monde', 'campeonato del mundo', 'dunya sampiyonasi'],
      sortedBy(sessions, (it) => it.start), 'Wikipedia, CC BY-SA 4.0')
  },
}
