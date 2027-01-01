import { haptic } from '../platform/phone'
import { useContainer } from '../ui/Components'
import { t } from '../ui/Texts'
import { useWatchedLines } from '../ui/WatchedPanel'
import { Loading, SheetLine } from './parts'
import css from './Detail.module.css'

/** In a sheet: a series ticked off without playing it, all of it or season by season (the TV's ui/WatchedPanel.tsx). */
export function WatchedLines(p: { titleKey: string }): JSX.Element {
  const c = useContainer()
  const { lines, failed } = useWatchedLines(c.library, p.titleKey)
  if (failed) return <p className={css.none}>{t('episodes_failed')}</p>
  if (lines === null) return <Loading />
  return (
    <>
      {lines.map((l) => (
        <SheetLine
          key={l.key}
          label={l.text}
          detail={l.detail}
          on={l.on}
          testId={'watched-' + l.key}
          onTap={() => {
            haptic('tick')
            l.toggle()
          }}
        />
      ))}
      <p className={css.none}>{t('mark_watched_note')}</p>
    </>
  )
}
