import { sortedBy } from '../../kit/collections'
import { substringBefore, toIntOrNull } from '../../kit/strings'

/** Where the eleven stand: ESPN gives a formation ("4-2-3-1") and a position each ("CD-L"), not a place on the pitch. */
export const Formation = {
  /** The eleven in rows from the goalkeeper forward, from left to right; [players] with their position. */
  rows<T>(formation: string | null, players: ReadonlyArray<readonly [string, T]>): T[][] {
    const ordered = sortedBy(players, (it) => depth(it[0]))
    let counts: number[] | null = null
    if (formation !== null) {
      const n = formation.split('-').map((it) => toIntOrNull(it.trim())).filter((it): it is number => it !== null)
      if (n.reduce((a, b) => a + b, 0) === players.length - 1) counts = n
    }
    let rows: Array<Array<readonly [string, T]>>
    if (counts === null) {
      const by = new Map<number, Array<readonly [string, T]>>()
      ordered.forEach((it) => {
        const d = Math.min(depth(it[0]), FORWARD)
        const row = by.get(d)
        if (row === undefined) by.set(d, [it])
        else row.push(it)
      })
      rows = Array.from(by.values())
    } else {
      let from = 0
      rows = [1].concat(counts).map((n) => {
        const row = ordered.slice(from, from + n)
        from += n
        return row
      })
    }
    return rows.map((row) => sortedBy(row, (it) => side(it[0])).map((it) => it[1]))
  },
}

const FORWARD = 5

function depth(position: string): number {
  switch (substringBefore(position, '-')) {
    case 'G': case 'GK': return 0
    case 'CD': case 'CB': case 'LB': case 'RB': case 'LCB': case 'RCB': case 'D': return 1
    // ESPN calls the one man between defence and midfield in 3-1-4-2 a sweeper.
    case 'DM': case 'SW': case 'LWB': case 'RWB': return 2
    case 'CM': case 'LM': case 'RM': case 'M': case 'LCM': case 'RCM': return 3
    case 'AM': case 'LAM': case 'RAM': return 4
    // The one in the middle is the furthest forward: in 3-4-2-1 the other two play behind him.
    case 'F': case 'ST': return FORWARD + 1
    default: return FORWARD
  }
}

function side(position: string): number {
  const end = position.slice(-2)
  if (end === '-L' || (position.length === 3 && position.charAt(0) === 'L')) return -1
  if (end === '-R' || (position.length === 3 && position.charAt(0) === 'R')) return 1
  if (position.charAt(0) === 'L') return -2
  if (position.charAt(0) === 'R') return 2
  return 0
}
