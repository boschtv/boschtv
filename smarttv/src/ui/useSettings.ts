/** What Settings is about (Settings.kt), without its looks: the TV and the phone each draw it in their own way. */
import { SyncFailed, SyncRunning } from '../data/Sync'
import { LANGS } from '../gen/strings'
import { useFlow } from '../kit/hooks'
import { useContainer } from './Components'
import { Sym } from './Sym'
import { LANGUAGE_NAMES, plural, t, type StringKey } from './Texts'
import { longDate, moment } from './dates'

export type Section = 'CONTENT' | 'PLAYBACK' | 'STATS' | 'SUBSCRIPTION' | 'DEVICES' | 'APP'

/** The subjects of the settings page, in the order of the list; the phone shows the same ones. */
export const SECTIONS: ReadonlyArray<{ id: Section; title: StringKey; icon: Sym }> = [
  { id: 'CONTENT', title: 'what_to_see', icon: Sym.Eye },
  { id: 'PLAYBACK', title: 'playback', icon: Sym.PlayArrow },
  { id: 'STATS', title: 'your_stats', icon: Sym.Chart },
  { id: 'SUBSCRIPTION', title: 'subscription', icon: Sym.Card },
  { id: 'DEVICES', title: 'devices_title', icon: Sym.Devices },
  { id: 'APP', title: 'app', icon: Sym.Info },
]

/** "line.example.com" */
export const hostOf = (address: string): string => address.replace(/^http:\/\//, '').replace(/^https:\/\//, '')

/** "User demo · until 3 March 2027 · 1 screen at once" */
export function useSubscriptionLine(): string {
  const c = useContainer()
  const source = useFlow(c.prefs.source)
  const account = useFlow(c.prefs.account)
  const until = account.expiresAt === null ? null : account.trial ? t('trial_suffix', longDate(account.expiresAt)) : longDate(account.expiresAt)
  return [t('sub_user', source.username), until === null ? null : t('sub_until', until), plural('screens_at_once', account.maxConnections)].filter((it) => it !== null).join(' \u00b7 ')
}

/** How the library stands: "Today 16:02" or how far an update is, and what it is doing or why it failed. */
export function useLibraryLine(): { value: string; detail: string } {
  const c = useContainer()
  const lastSync = useFlow(c.prefs.lastSync)
  const sync = useFlow(c.sync.state)
  return {
    value: sync instanceof SyncRunning ? Math.trunc(sync.progress * 100) + '%' : lastSync > 0 ? t('last_at', moment(lastSync)) : t('not_updated'),
    detail: sync instanceof SyncRunning ? sync.message : sync instanceof SyncFailed ? t('failed_msg', sync.message) : t('auto_updates'),
  }
}

/** The app's own languages: the device's first. */
export const APP_LANGUAGES: ReadonlyArray<(typeof LANGS)[number] | null> = [null, ...LANGS]
export const appLanguage = (code: (typeof LANGS)[number] | null): string => (code === null ? t('app_language_device') : LANGUAGE_NAMES[code])
