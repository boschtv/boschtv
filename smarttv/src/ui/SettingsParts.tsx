/** What the pages of Settings are made of (Settings.kt): group titles, lines that open a panel, and those panels. */
import type { ReactNode } from 'react'
import type { FocusRequester } from '../kit/focus/engine'
import { useFocusRequester } from '../kit/focus/react'
import type { Panels } from './Choices'
import { ChoiceRow } from './Components'
import { SidePanel, panelNote } from './Notifications'
import { QuestionWindow, type Question } from './Popup'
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

/**
 * A line that asks first: what it does and what stays, with the way out under the remote. Answered, the remote is on
 * the line again, or on [after] when the line goes away with what it was for.
 */
export function Asks(p: { panels: Panels; text: string; detail?: string | null; question: Question; after?: FocusRequester }): JSX.Element {
  const answers = p.question.answers.map((a) => ({
    ...a,
    onYes: () => {
      p.panels.close(p.after)
      a.onYes()
    },
  }))
  return (
    <Opens
      panels={p.panels}
      text={p.text}
      detail={p.detail}
      panel={() => <QuestionWindow {...p.question} onDone={() => p.panels.close()} answers={answers} />}
    />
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
