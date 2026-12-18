/**
 * Texts worked out from numbers (ui/Components.kt). In a file without React in it: the data layer uses
 * them too, and that never imports a screen. ui/Components hands them on under the Kotlin names.
 */
import { t } from './Texts'

/** "1 h 32 min", "45 min"; "" when the length is not known. */
export function duration(secs: number): string {
  if (secs <= 0) return ''
  if (secs >= 3600) return t('duration_hm', Math.floor(secs / 3600), Math.floor((secs % 3600) / 60))
  return t('duration_m', Math.floor(secs / 60))
}
