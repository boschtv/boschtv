import { BE, isDigit, Regex, trimChars, WORD } from '../../core/Kt'
import { substringAfterLast, substringBeforeLast } from '../../kit/strings'
import { GuideItem } from './MatchFinder'
import { wallMs, type Zone } from './Zones'

const HOUR = 3_600_000
const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const MONTH = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*'
const TIME = '(\\d{1,2}):(\\d{2}) ?(am|pm)?'

/** "UK SAT 20 DEC 8:00PM", "@ Dec 13 13:30 PM ET", "2026-12-19 10:55:00". */
// ICU's `\b` before a word, as a group: what it takes of the name before the match is counted off again.
const BOUND = `(^|(?!${WORD}).)`
const dayFirstPattern = new Regex(`${BOUND}(uk|et|cet)? ?(?:mon|tue|wed|thu|fri|sat|sun)[a-z]* (\\d{1,2}) ${MONTH} ${TIME}`, true)
const monthFirstPattern = new Regex(`(?:@ ?| |${BOUND})${MONTH} (\\d{1,2}),? ${TIME}(?: ?(uk|et|est|edt|cet)${BE})?`, true)
const isoPattern = new Regex('\\(?(?:start:)?(\\d{4})-(\\d{2})-(\\d{2}) (\\d{2}):(\\d{2})', true)
const numberedEvent = /\bevents? ?\d+\b/i
const channelNumber = new Regex('^[A-Za-z+ ]{2,24} ?\\d{1,3} ?: ?')

/** When a name says its event is: on the clock of [zone] (null: it names none), found at [from]. */
interface Found {
  readonly at: number
  readonly zone: Zone | null
  readonly from: number
}

function found(at: number | null, zone: Zone | null, from: number): Found | null {
  return at === null ? null : { at, zone, from }
}

function iso(name: string): Found | null {
  const m = isoPattern.find(name)
  if (m === null) return null
  const [, y, mo, d, h, min] = m.groupValues.map(Number)
  return found(wallMs('UTC', y!, mo!, d!, h!, min!), null, m.start)
}

function dayFirst(name: string, now: number): Found | null {
  const m = dayFirstPattern.find(name)
  if (m === null) return null
  const g = m.groupValues
  const zone = zoneOf(g[2]!)
  return found(date(g[4]!, g[3]!, g[5]!, g[6]!, g[7]!, zone, now), zone, m.start + g[1]!.length)
}

function monthFirst(name: string, now: number): Found | null {
  const m = monthFirstPattern.find(name)
  if (m === null) return null
  const g = m.groupValues
  const zone = zoneOf(g[7]!)
  return found(date(g[2]!, g[3]!, g[4]!, g[5]!, g[6]!, zone, now), zone, m.start + g[1]!.length)
}

/** No year in these names: the one that puts it nearest to [now]. */
function date(month: string, day: string, hour: string, minute: string, half: string, zone: Zone | null, now: number): number | null {
  let h = Number(hour)
  if (half.toLowerCase() === 'pm' && h < 12) h += 12
  else if (half.toLowerCase() === 'am' && h === 12) h = 0
  const year = new Date(now).getUTCFullYear()
  const m = months.indexOf(month.toLowerCase()) + 1
  // The clocks are compared as they are written; only the chosen one is taken to its zone.
  let best: number | null = null
  let far = Infinity
  for (let y = year - 1; y <= year + 1; y++) {
    const at = wallMs('UTC', y, m, Number(day), h, Number(minute))
    if (at === null) continue
    const d = Math.abs(Math.trunc((at - now) / 60_000))
    if (d < far) {
      best = y
      far = d
    }
  }
  return best === null ? null : wallMs(zone ?? 'UTC', best, m, Number(day), h, Number(minute))
}

function zoneOf(name: string): Zone | null {
  switch (name.toLowerCase()) {
    case 'uk': return 'Europe/London'
    case 'et': case 'est': case 'edt': return 'America/New_York'
    case 'cet': return 'Europe/Amsterdam'
    default: return null
  }
}

/**
 * Pay-per-view and event channels have no guide: what is on is in the channel's own name, "PPV EVENT 2 | FURY VS
 * JOSHUA UK SAT 20 DEC 8:00PM ET SAT 20 DEC 3:00PM". Read as a programme, so a match finds these channels like any
 * other. A name without a date says nothing: most of these channels are empty, or still carry last month's event.
 */
export const EventChannels = {
  /** One of a row of channels for events ("SKY SPORTS+ EVENT 3"): guides give all of them the same programme, also when only one has it. */
  isNumbered(channel: string): boolean {
    return numberedEvent.test(channel)
  },

  /** The programme [name] says is on this channel around [now], or null. */
  read(channelKey: string, name: string, country: string | null, now: number): GuideItem | null {
    if (name.indexOf(':') < 0 || !Array.from(name).some((it) => isDigit(it))) return null
    const f = iso(name) ?? dayFirst(name, now) ?? monthFirst(name, now)
    if (f === null) return null
    const at = f.at
    if (Math.abs(at - now) > 30 * HOUR) return null
    // What stands before the event is the channel's own name and number.
    const title = trimChars(channelNumber.replace(substringAfterLast(trimChars(name.slice(0, f.from), ' @(|-:'), '|'), ''), ' :-')
    if (title.length === 0) return null
    // Without a time zone only the day is sure.
    const slack = f.zone === null ? 8 * HOUR : 0
    return new GuideItem(channelKey, name, country, at - slack, at + 4 * HOUR + slack, title, null, null, null, true)
  },

  /** The channel itself, without the event in its name: "PPV EVENT 2". The event is the title it is shown under. */
  channelName(name: string): string {
    if (name.indexOf(':') < 0 || !Array.from(name).some((it) => isDigit(it))) return name
    let from = -1
    for (const it of [isoPattern, dayFirstPattern, monthFirstPattern]) {
      const m = it.find(name)
      if (m !== null) {
        // Group 1 of the dated patterns is what stands before the word boundary; in the ISO one it is the year.
        from = m.start + (it === isoPattern ? 0 : m.groupValues[1]!.length)
        break
      }
    }
    if (from < 0) return name
    const before = name.slice(0, from)
    const own = before.indexOf('|') >= 0 ? substringBeforeLast(before, '|') : channelNumber.find(before)?.value ?? ''
    return trimChars(own, ' |:-') || name
  },
}
