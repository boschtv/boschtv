import type { HouseholdSetup, SetupView } from '../../data/household/Setup'
import { t } from '../Texts'

export interface Choice { text: string; run: () => void }

/** One step of "may this device share its profiles?" in words, which the TV and the phone each draw in their own way. */
export interface SetupPage {
  title: string
  text?: string
  /** To compare with the code on the other device. */
  code?: string
  /** A field for the recovery code, with what was wrong with the last one. */
  ask?: { problem: string | null }
  /** The first one is the expected answer. With a field, that one is the button that sends it. */
  choices: Choice[]
  /** Under each other: there are names in the answers. Not for so many that they would not fit. */
  stacked?: boolean
  note?: string
}

export function setupPage(v: SetupView, s: HouseholdSetup): SetupPage | null {
  const notNow = { text: t('devices_not_now'), run: () => s.skip() }
  const separate = { text: t('devices_separate'), run: () => s.skip() }
  const code = { text: t('devices_use_code'), run: () => s.useCode() }
  switch (v.at) {
    case 'checking':
      return { title: t('devices_checking'), choices: [notNow] }
    case 'first':
      return { title: t('devices_first'), text: t('devices_about'), choices: [{ text: t('devices_yes'), run: () => s.yes() }, notNow], note: t('devices_later') }
    case 'used':
      return { title: t('devices_used'), text: t('devices_about'), choices: [{ text: t('devices_yes'), run: () => s.yes() }, separate], note: t('devices_later') }
    case 'busy':
      return { title: t('busy'), choices: [] }
    case 'waiting':
      return { title: t('devices_wait_title'), text: t('devices_wait_text'), code: v.code, choices: [code, separate] }
    case 'recovery':
      return {
        title: t('devices_code'),
        ask: { problem: v.problem === null ? null : t(v.problem === 'wrong' ? 'devices_code_wrong' : 'devices_offline') },
        choices: [{ text: t('language_continue'), run: () => {} }, { text: t('back'), run: () => s.again() }],
      }
    case 'loading':
      return { title: t('devices_loading'), choices: [] }
    case 'failed':
      return {
        title: t(v.why === 'refused' ? 'devices_refused' : v.why === 'expired' ? 'devices_expired' : 'devices_offline'),
        choices: [{ text: t('devices_try_again'), run: () => s.again() }, ...(v.why === 'offline' ? [] : [code]), notNow],
      }
    case 'who':
      return {
        title: t('devices_who', v.who.name),
        text: t('devices_who_text'),
        choices: [
          ...v.who.others.map((it) => ({ text: t('devices_same', it.name), run: () => s.answer(it.profile) })),
          { text: t('devices_someone_else'), run: () => s.answer(null) },
          notNow,
        ],
        stacked: v.who.others.length < 3,
        note: t('devices_who_later'),
      }
    case 'done':
      return null
  }
}
