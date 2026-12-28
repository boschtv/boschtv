import { useEffect } from 'react'
import { Cancel } from '../kit/focus/engine'
import { FocusGroup, useFocusRequester } from '../kit/focus/react'
import { MainButton } from '../ui/components/Basics'
import { t } from '../ui/Texts'
import type { ElsewhereWindow } from './Elsewhere'
import css from './PlayerActivity.module.css'

/**
 * In front of a stopped film or channel, with the look of "Still watching?": another device has the one stream
 * the subscription allows. Either the question whether to watch here instead, or what became of the stream.
 */
export function WatchingElsewhere(p: { shown: ElsewhereWindow; title: string; onHere: () => void; onStop: () => void }): JSX.Element {
  const { kind, name, busy } = p.shown
  const focus = useFocusRequester()
  useEffect(() => {
    const timer = setTimeout(() => focus.requestFocus(), 120)
    return () => clearTimeout(timer)
  }, [focus, kind])
  const ask = kind === 'ask'
  return (
    <FocusGroup className={css.still_watching} focus={{ exit: () => Cancel }} data-testid="watching-elsewhere" data-kind={kind}>
      <div className={css.stillColumn}>
        <span className="text-displayMedium">{ask ? t('elsewhere_watching', name) : t('elsewhere_now', name)}</span>
        <span className={'text-titleLarge ' + css.stillLine}>{ask ? t('elsewhere_here') : p.title}</span>
        <div className={css.stillButtons} style={busy ? { opacity: 0.5 } : undefined}>
          <MainButton text={t(ask ? 'devices_yes' : 'elsewhere_here_again')} onClick={p.onHere} focus={{ requester: focus }} icon="PlayArrow" />
          <div className={css.buttonGap} />
          <MainButton text={t(ask ? 'devices_not_now' : 'stop_watching')} onClick={p.onStop} primary={false} />
        </div>
      </div>
    </FocusGroup>
  )
}
