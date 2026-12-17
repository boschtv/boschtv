/**
 * A test screen for the kit, shown until the real screens are in: three rows of tiles to move over with
 * the arrows, OK to click, hold OK for a long press, Back to count. It is what the platform packages
 * and the old-browser lab run to check that keys, focus, the `dp` unit and the build work there.
 */
import { useEffect, useState } from 'react'
import { BuildConfig } from '../BuildConfig'
import { useBackHandler } from './focus/back'
import { FocusGroup, Focusable, useFocusRequester } from './focus/react'
import css from './Sandbox.module.css'

const ROWS = 3
const TILES = 6

export function Sandbox(): JSX.Element {
  const [log, setLog] = useState('Use the arrows')
  const first = useFocusRequester()
  useEffect(() => {
    first.requestFocus()
  }, [first])
  useBackHandler(true, () => setLog('Back'))

  const rows = []
  for (let r = 0; r < ROWS; r++) {
    const tiles = []
    for (let t = 0; t < TILES; t++) {
      const name = `${r + 1}.${t + 1}`
      tiles.push(
        <Focusable
          key={t}
          className={css.tile}
          data-testid={`tile-${name}`}
          focus={r === 0 && t === 0 ? { requester: first } : undefined}
          onClick={() => setLog(`Click ${name}`)}
          onLongClick={() => setLog(`Long press ${name}`)}
        >
          {name}
        </Focusable>,
      )
    }
    rows.push(
      <FocusGroup key={r} className={css.row}>
        {tiles}
      </FocusGroup>,
    )
  }

  return (
    <div className={css.screen}>
      <div className={css.title}>BoschTV kit test</div>
      <div className={css.hint}>
        {BuildConfig.PLATFORM} · {BuildConfig.VERSION_NAME}
      </div>
      {rows}
      <div className={css.log} data-testid="log">
        {log}
      </div>
    </div>
  )
}
