/**
 * What is around the lines of a match panel: the header, the tabs and the list. On a TV that is the panel at the right
 * of the screen (ui/MatchStats.kt and the others write it out); the phone's page of a match shows the same lines under
 * each other, and hands its own [PhoneKit] down for it.
 */
import { createContext, useContext, type ComponentType, type CSSProperties, type ReactNode } from 'react'
import type { FocusRequester } from '../kit/focus/engine'
import { Focusable, FocusGroup } from '../kit/focus/react'
import type { KeyEvent } from '../kit/keys'
import { LazyColumn } from '../kit/lazy/LazyList'
import type { LazyListState } from '../kit/lazy/LazyListState'
import { ChoiceRow, floatingPanel, floatingPanelFocus } from './components/Basics'
import { PanelFoot, PanelTabs } from './MatchParts'
import { t } from './Texts'

export interface PanelItem {
  key: string
  size: number
  node: ReactNode
}

export interface ShellProps {
  className: string
  listClass: string | undefined
  testId: string
  header: ReactNode
  tabs: ReadonlyArray<readonly [string, string]>
  tab: string
  onTab: (tab: string) => void
  /** Asked for on the tab that is open. */
  focus: FocusRequester
  onTabs: (on: boolean) => void
  onPreviewKey: (k: KeyEvent) => boolean
  list: LazyListState
  /** The list starts anew with every tab. */
  listKey?: string
  /** The switch that shows the results, where there is one. */
  results?: ResultsSwitch | null
  items: PanelItem[]
  foot: string | null
}

export interface ResultsSwitch {
  text: string
  on: boolean
  toggle: () => void
  /** How high its line is, and what gives it its room. */
  size: number
  className: string | undefined
}

export interface PhoneKit {
  Shell: ComponentType<ShellProps>
  Chip: ComponentType<{ label: string; on: boolean; onTap: () => void }>
  /** A goal or a card, to watch again with [onTap]. */
  Moment: ComponentType<{ label: string; detail: string | undefined; onTap: (() => void) | null }>
}

/** Null on a TV. */
export const PhoneKitContext = createContext<PhoneKit | null>(null)
export const usePhoneKit = (): PhoneKit | null => useContext(PhoneKitContext)

export function PanelShell(p: ShellProps): JSX.Element {
  const phone = usePhoneKit()
  return phone !== null ? <phone.Shell {...p} /> : <TvShell {...p} />
}

function TvShell(p: ShellProps): JSX.Element {
  const { results } = p
  const items = results ? [{ key: 'results', size: results.size, node: <Results r={results} /> }, ...p.items] : p.items
  const tabs = p.tabs.length > 1 || p.listKey !== undefined
  return (
    <FocusGroup className={floatingPanel + ' ' + p.className} focus={{ ...floatingPanelFocus, onPreviewKey: p.onPreviewKey }} data-testid={p.testId}>
      {p.header}
      {tabs ? <PanelTabs tabs={p.tabs} selected={p.tab} focus={p.focus} onSelect={p.onTab} onFocus={p.onTabs} /> : null}
      <LazyColumn
        key={p.listKey}
        state={p.list}
        count={items.length}
        itemKey={(i) => items[i]!.key}
        itemSize={(i) => items[i]!.size}
        contentPadding={{ top: tabs ? 0 : 10, bottom: 10 }}
        className={p.listClass}
      >
        {(i) => items[i]!.node}
      </LazyColumn>
      {p.foot !== null ? <PanelFoot text={p.foot} /> : null}
    </FocusGroup>
  )
}

const Results = ({ r }: { r: ResultsSwitch }): JSX.Element => (
  <div className={r.className}>
    <ChoiceRow text={r.text} selected={false} onClick={r.toggle} icon="Trophy" toggle={r.on} detail={r.on ? undefined : t('results_hidden')} />
  </div>
)

/** Something in a panel that opens more: for the remote on a TV, a button under a finger on a phone. */
export function Tap(p: { className: string; style?: CSSProperties; onTap: () => void; children: ReactNode }): JSX.Element {
  return usePhoneKit() !== null ? (
    <button type="button" className={p.className} style={p.style} onClick={p.onTap}>{p.children}</button>
  ) : (
    <Focusable className={p.className} style={p.style} onClick={p.onTap}>{p.children}</Focusable>
  )
}
