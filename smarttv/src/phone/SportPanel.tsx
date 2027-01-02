/**
 * A match panel of the TV (ui/PanelShell) on the phone: the same header in the sides' colours, the same numbers, charts
 * and line-ups, under each other on the page. The lines are drawn at the size they have on a TV, where a dp is two
 * pixels; here it is one, and what is drawn for the full width of the TV's panel shrinks to the phone's.
 */
import { createContext, useContext, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { PhoneKitContext, type PhoneKit, type ShellProps } from '../ui/PanelShell'
import { t } from '../ui/Texts'
import { Chip, SheetLine } from './parts'
import css from './SportPanel.module.css'

/** How wide the TV's panel is, in dp; how wide its lines get here; and the phone they fit at their own size, smaller below it. */
const PANEL = 460
const MOST = 560
const PHONE = 375

/** Where the match can be watched: between its header and its numbers. */
const Watch = createContext<ReactNode>(null)

function Shell(p: ShellProps): JSX.Element {
  const watch = useContext(Watch)
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(390)
  useLayoutEffect(() => {
    const el = box.current!
    const measure = () => setWidth(el.clientWidth || 390)
    measure()
    const seen = new ResizeObserver(measure)
    seen.observe(el)
    return () => seen.disconnect()
  }, [])
  const { results } = p
  const size = Math.min(1, width / PHONE)
  return (
    <div ref={box} className={css.panel} style={{ '--panel-size': size, '--panel-half': size / 2, '--panel-own': 2 / size, '--panel-fit': Math.min(MOST, width) / PANEL / size } as CSSProperties} data-testid={p.testId}>
      <div className={css.header}>{p.header}</div>
      <div className={css.room}>
        {watch}
        {results ? <SheetLine icon="Trophy" label={results.text} detail={results.on ? undefined : t('results_hidden')} on={results.on} onTap={results.toggle} testId="sport-results" /> : null}
        {p.tabs.length > 1 ? (
          <div className={css.tabs}>
            {p.tabs.map(([tab, name]) => (
              <Chip key={tab} label={name} on={tab === p.tab} onTap={() => p.onTab(tab)} />
            ))}
          </div>
        ) : null}
      </div>
      <div className={css.lines}>
        {p.items.map((it) => (
          <div key={it.key}>{it.node}</div>
        ))}
      </div>
      {p.foot !== null ? <p className={css.foot}>{p.foot}</p> : null}
    </div>
  )
}

/** A chip and a line to tap stand between lines that are drawn for a TV, at their own size. */
const KIT: PhoneKit = {
  Shell,
  Chip: (p) => <span className={css.own}><Chip label={p.label} on={p.on} onTap={p.onTap} /></span>,
  Moment: (p) => (
    <div className={css.own + ' ' + css.moment}>
      {p.onTap !== null ? <SheetLine icon="Replay" label={p.label} detail={p.detail} onTap={p.onTap} /> : <div className={css.past}>{[p.label, p.detail].filter((x) => x).join(' · ')}</div>}
    </div>
  ),
}

/** Puts the TV's panel in [children] on the page; [watch] is where to watch it. */
export function OnPhone(p: { watch?: ReactNode; children: ReactNode }): JSX.Element {
  return (
    <PhoneKitContext.Provider value={KIT}>
      <Watch.Provider value={p.watch ?? null}>{p.children}</Watch.Provider>
    </PhoneKitContext.Provider>
  )
}
