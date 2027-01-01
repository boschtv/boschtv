/**
 * The clock texts of player/Timeline.kt, which the whole app uses ("20:30", "Tomorrow 20:30",
 * "Friday 20:30"). They are in a file of their own, without anything of the screen in it, because the
 * data layer needs them too; player/Timeline.tsx (the TV guide) hands them on under the Kotlin names.
 */
import { t, Texts } from '../ui/Texts'

export const HALF_HOUR = 30 * 60_000
/** How much time fits across the screen. */
export const SPAN = 150 * 60_000

/** Math.floorMod: the remainder that is never negative. */
function floorMod(a: number, b: number): number {
  return ((a % b) + b) % b
}

export function floorHalfHour(ms: number): number {
  return ms - floorMod(ms, HALF_HOUR)
}

function two(n: number): string {
  return (n < 10 ? '0' : '') + n
}

/** "20:30", in the TV's own time zone. */
export function hm(ms: number): string {
  const d = new Date(ms)
  return two(d.getHours()) + ':' + two(d.getMinutes())
}

/** "20:30", "Tomorrow 20:30", "Friday 20:30", "Fri 12 Mar 20:30". */
export function dayTime(ms: number): string {
  const day = dayLabel(ms).trim()
  return day.length === 0 ? hm(ms) : day + ' ' + hm(ms)
}

/** The day a moment falls on, as a number that grows by one per calendar day in the TV's time zone. */
export function dayNumber(ms: number): number {
  const d = new Date(ms)
  // Counted from the calendar date, not from milliseconds: a day with a clock change is not 24 hours.
  return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000)
}

const weekdays: { [lang: string]: Intl.DateTimeFormat } = {}

const dates: { [lang: string]: { day: Intl.DateTimeFormat; month: Intl.DateTimeFormat } } = {}

/** "Fri 8 Jan", the day before the month in every language, as in the Android app. */
export function shortDate(ms: number): string {
  const lang = Texts.language
  const f = dates[lang] || (dates[lang] = { day: new Intl.DateTimeFormat(lang, { weekday: 'short' }), month: new Intl.DateTimeFormat(lang, { month: 'short' }) })
  const d = new Date(ms)
  return (f.day.format(d) + ' ' + d.getDate() + ' ' + f.month.format(d)).replace(/\./g, '')
}

/** "today", "tomorrow", "Fri 8 Jan". */
export function dayName(ms: number, now: number = Date.now()): string {
  const days = dayNumber(ms) - dayNumber(now)
  return days === 0 ? t('today') : days === 1 ? t('tomorrow').trim() : days === -1 ? t('yesterday').trim() : shortDate(ms)
}

/** "" for today, "Tomorrow ", the day's name within a week, otherwise its date: goes in front of a time. */
export function dayLabel(ms: number, now: number = Date.now()): string {
  const days = dayNumber(ms) - dayNumber(now)
  // The space is added here: Android drops a trailing space from a string in the resources.
  if (days === 0) return ''
  if (days === 1) return t('tomorrow').trim() + ' '
  if (days === -1) return t('yesterday').trim() + ' '
  const lang = Texts.language
  const format = weekdays[lang] || (weekdays[lang] = new Intl.DateTimeFormat(lang, { weekday: 'long' }))
  const name = Math.abs(days) > 6 ? shortDate(ms) : format.format(new Date(ms))
  return name.charAt(0).toUpperCase() + name.slice(1) + ' '
}
