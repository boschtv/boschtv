/** What the pages of Settings are made of (Settings.kt): group titles, lines that open a panel, and those panels. */
import type { ReactNode } from 'react'
import type { FocusRequester } from '../kit/focus/engine'
import { useFocusRequester } from '../kit/focus/react'
import type { Panels } from './Choices'
import { ChoiceRow } from './Components'
import { SidePanel, panelNote } from './Notifications'
import type { Sym } from './Sym'
import { t } from './Texts'
import css from './Settings.module.css'

/** What stands above a group of lines. */
export function Group(p: { text: string; first?: boolean; end?: string | null }): JSX.Element {
  return (
    <div className={css.group + (p.first ? ' ' + css.firstGroup : '')}>
      <span className={'text-titleMedium ' + css.groupText}>{p.text}</span>
      {p.end ? <span className={'text-note ' + css.groupEnd}>{p.end}</span> : null}
    </div>
  )
}

/** A line that opens a panel of its own. */
export function Opens(p: {
  panels: Panels
  text: string
  detail?: string | null
  value?: string | null
  first?: FocusRequester
  icon?: Sym
  panel: () => ReactNode
}): JSX.Element {
  const me = useFocusRequester()
  return (
    <ChoiceRow text={p.text} selected={false} onClick={() => p.panels.show(me, p.panel())} focus={{ requester: [p.first, me] }} icon={p.icon} detail={p.detail} value={p.value} opens />
  )
}

/** Asks before something that cannot be undone: what it does, then the way out first. */
export function SurePanel(p: { title: string; about: string; yes: string; onDone: () => void; onYes: () => void }): JSX.Element {
  const first = useFocusRequester()
  return (
    <SidePanel title={p.title} onDone={p.onDone} first={first}>
      {[
        panelNote(p.about),
        <ChoiceRow key="cancel" text={t('cancel')} selected={false} onClick={p.onDone} focus={{ requester: first }} />,
        <ChoiceRow key="yes" text={p.yes} selected={false} onClick={p.onYes} />,
      ]}
    </SidePanel>
  )
}

/** Only something to read. */
export function TextPanel(p: { title: string; onDone: () => void; text: string[] }): JSX.Element {
  const first = useFocusRequester()
  return (
    <SidePanel title={p.title} onDone={p.onDone} first={first}>
      {p.text.map((it) => panelNote(it) as ReactNode).concat([
        <div key="done" className={css.pad6}>
          <ChoiceRow text={t('done')} selected={false} onClick={p.onDone} focus={{ requester: first }} />
        </div>,
      ])}
    </SidePanel>
  )
}
