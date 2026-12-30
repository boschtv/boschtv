import type { DevicesWindow } from '../../data/household/Windows'
import { Cancel } from '../../kit/focus/engine'
import { FocusGroup } from '../../kit/focus/react'
import { DrawableIcon } from '../Sym'
import { SetupSteps } from './SetupSteps'
import css from './Household.module.css'

/** [DevicesWindow] over the home screen, as the one about a new version. */
export function DevicesPrompt(p: { window: DevicesWindow }): JSX.Element {
  return (
    <FocusGroup className={css.scrim} focus={{ exit: () => Cancel }}>
      <div className={css.card} data-testid="devices-window">
        <DrawableIcon name="ic_logo" size={48} />
        <SetupSteps setup={p.window.setup} heading="text-titleLarge" window />
      </div>
    </FocusGroup>
  )
}
