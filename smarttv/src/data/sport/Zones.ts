/**
 * The wall clocks that sport names its times on (java.time.ZoneId). Written out with their summer time rules:
 * a 2018 TV's `Intl` cannot say how far a zone is from UTC.
 */
export type Zone = 'UTC' | 'Europe/London' | 'Europe/Amsterdam' | 'America/New_York'

const HOUR = 3_600_000

/** The [n]th Sunday of [month] (0 = January), or the last one with [n] 0; its midnight in UTC. */
function sunday(year: number, month: number, n: number): number {
  if (n === 0) {
    const end = Date.UTC(year, month + 1, 0)
    return end - new Date(end).getUTCDay() * 24 * HOUR
  }
  const first = Date.UTC(year, month, 1)
  return first + (((7 - new Date(first).getUTCDay()) % 7) + 7 * (n - 1)) * 24 * HOUR
}

/** Hours ahead of UTC in winter, and whether summer time is on at [utc]. */
function offsets(zone: Zone, year: number): { std: number; from: number; to: number } | null {
  switch (zone) {
    case 'UTC':
      return null
    case 'Europe/London':
    case 'Europe/Amsterdam':
      return { std: zone === 'Europe/London' ? 0 : 1, from: sunday(year, 2, 0) + HOUR, to: sunday(year, 9, 0) + HOUR }
    case 'America/New_York':
      return { std: -5, from: sunday(year, 2, 2) + 7 * HOUR, to: sunday(year, 10, 1) + 6 * HOUR }
  }
}

/**
 * Epoch milliseconds of this time on the clock of [zone] ([month] 1 to 12), or null when there is no such date
 * ("31 February"). A time that happens twice is the first one, a time that is skipped moves on an hour, like Java's.
 */
export function wallMs(zone: Zone, year: number, month: number, day: number, hour: number, minute: number): number | null {
  const wall = Date.UTC(year, month - 1, day, hour, minute)
  const d = new Date(wall)
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day || hour > 23 || minute > 59) return null
  const o = offsets(zone, year)
  if (o === null) return wall
  const summer = wall - (o.std + 1) * HOUR
  return summer >= o.from && summer < o.to ? summer : wall - o.std * HOUR
}
