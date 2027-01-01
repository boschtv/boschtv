/** When something was, as Settings writes it (Settings.kt, Devices.kt): for the TV and the phone. */
import { hm } from '../player/TimelineClock'
import { Texts, t } from './Texts'

const month = (d: Date, style: 'long' | 'short'): string => d.toLocaleDateString(Texts.language, { month: style })

/** "16:02", "Yesterday 16:02", "28 Dec 16:02". */
export function moment(ms: number): string {
  const d = new Date(ms)
  const yesterday = new Date()
  const today = yesterday.toDateString()
  yesterday.setDate(yesterday.getDate() - 1)
  if (d.toDateString() === today) return hm(ms)
  if (d.toDateString() === yesterday.toDateString()) return t('yesterday_at', hm(ms))
  return d.getDate() + ' ' + month(d, 'short') + ' ' + hm(ms)
}

/** "1 January 2027". Android fixes the order of the parts; only the month's name follows the language. */
export function longDate(ms: number): string {
  const d = new Date(ms)
  return d.getDate() + ' ' + month(d, 'long') + ' ' + d.getFullYear()
}
