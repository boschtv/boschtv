import type { Asking } from '../../data/household/Household'
import type { DevicesWindow } from '../../data/household/Windows'
import { useLifecycleEventEffect } from '../../kit/activity'
import { Cancel } from '../../kit/focus/engine'
import { FocusGroup, useFocusRequester } from '../../kit/focus/react'
import { useLaunched } from '../../kit/hooks'
import { Pill, useContainer } from '../Components'
import { DrawableIcon } from '../Sym'
import { t } from '../Texts'
import { SetupSteps } from './SetupSteps'
import css from './Household.module.css'

/** [DevicesWindow] over the home screen, as the one about a new version. */
export function DevicesPrompt(p: { window: DevicesWindow }): JSX.Element {
  const w = p.window
  return (
    <FocusGroup className={css.scrim} focus={{ exit: () => Cancel }}>
      <div className={css.card} data-testid="devices-window">
        <DrawableIcon name="ic_logo" size={48} />
        {w.kind === 'setup' ? <SetupSteps setup={w.setup} heading="text-titleLarge" window /> : <Join key={w.who.join} who={w.who} failed={w.failed} />}
      </div>
    </FocusGroup>
  )
}

function Join(p: { who: Asking; failed: boolean }): JSX.Element {
  const windows = useContainer().devicesWindows
  const calm = useFocusRequester()
  useLaunched(async (s) => {
    await s.delay(80)
    calm.requestFocus()
  }, [])
  useLifecycleEventEffect('ON_RESUME', () => calm.requestFocus())
  return (
    <>
      <span className={'text-titleLarge lines ' + css.text}>{t('devices_asks', p.who.name)}</span>
      <span className={'text-bodyMedium lines ' + css.soft}>{t('devices_asks_same')}</span>
      <span className={'text-displayMedium ' + css.code}>{p.who.code}</span>
      {p.failed ? <span className={'text-bodyMedium lines ' + css.accentSoft}>{t('devices_offline')}</span> : null}
      <div className={css.choices}>
        <Pill text={t('devices_allow')} onClick={() => windows.answer(p.who, true)} selected primary height={40} />
        <Pill text={t('devices_refuse')} onClick={() => windows.answer(p.who, false)} selected height={40} />
        {/* The remote starts here: it may open just when somebody presses OK, and that must not let anybody in. */}
        <Pill text={t('devices_not_now')} onClick={() => windows.close()} selected focus={{ requester: calm }} height={40} />
      </div>
    </>
  )
}
