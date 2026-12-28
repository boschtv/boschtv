/**
 * ui/LineUps.kt: the line-ups of a match on a pitch, and the two things a panel with pages needs: one step
 * back inside it, and scrolling past its last line.
 */
import { Fragment, useState, type ReactNode } from 'react'
import { luminance } from './HeroArt'
import type { LineUp, MatchStats, Player, SportEvent } from '../data/sport/Model'
import { useConst, useLaunched } from '../kit/hooks'
import { FocusGroup, useFocusRequester } from '../kit/focus/react'
import { focusEngine } from '../kit/focus/engine'
import { EmojiText } from '../kit/Emoji'
import { Key, type KeyEvent } from '../kit/keys'
import { LazyColumn } from '../kit/lazy/LazyList'
import { LazyListState } from '../kit/lazy/LazyListState'
import { Lines } from '../kit/Lines'
import { DP } from '../kit/stage'
import { substringAfter } from '../kit/strings'
import { floatingPanel, floatingPanelFocus, PanelSection, Pill } from './components/Basics'
import { useScoreShown } from './LiveHome'
import { t } from './Texts'
import css from './LineUps.module.css'

/** One step back inside a panel, before Back closes it: a page of the panel sets [step] while it is open. */
export class PanelBack {
  step: (() => void) | null = null

  /** Whether there was a page to go back from. */
  back(): boolean {
    const step = this.step
    if (step === null) return false
    this.step = null
    step()
    return true
  }
}

/** Down past the last line that can be chosen (Up past the first) scrolls the list, so all of it can be read. */
export function scrollsPast(list: LazyListState): (k: KeyEvent) => boolean {
  return (k) => {
    if (k.action !== 'down') return false
    const dir = k.key === Key.DPAD_DOWN ? 1 : k.key === Key.DPAD_UP ? -1 : 0
    if (dir === 0) return false
    if (!focusEngine.moveFocus(dir > 0 ? 'down' : 'up')) list.animateScrollToItem(0, (list.scroll + dir * 320) / DP)
    return true
  }
}

/**
 * The line-ups, one side at a time on its own pitch: large enough to read from the couch, and the match stays in
 * view beside it. Left and Right change sides. Below the pitch who came on for whom, and who is still on the bench.
 */
export function LineUpPanel(p: { e: SportEvent; stats: MatchStats }): JSX.Element | null {
  const { e, stats } = p
  const [home, setHome] = useState(stats.homeLineUp !== null)
  // A ball or a card beside a name gives something away too.
  const shown = useScoreShown(e)
  const list = useConst(() => new LazyListState())
  const first = useFocusRequester()
  useLaunched(async (s) => {
    await s.delay(80)
    first.requestFocus()
  }, [])
  const side = home ? stats.homeLineUp : stats.awayLineUp
  if (side === null) return null
  const items: Array<{ key: string; size: number; node: ReactNode }> = []
  const add = (key: string, size: number, node: ReactNode) => items.push({ key, size, node })
  const teams = [
    [true, e.home],
    [false, e.away],
  ] as const
  add(
    'sides',
    38,
    <div className={css.sides}>
      {/* Going over a club shows it: no OK needed. */}
      {teams
        .filter(([isHome]) => (isHome ? stats.homeLineUp : stats.awayLineUp) !== null)
        .map(([isHome, team]) => (
          <Pill
            key={String(isHome)}
            text={team?.shortName ?? team?.name ?? ''}
            onClick={() => setHome(isHome)}
            selected={isHome === home}
            className={css.pill}
            focus={{
              requester: isHome === home ? first : null,
              onFocusChanged: (it) => {
                if (it.isFocused) setHome(isHome)
              },
            }}
          />
        ))}
      <span className={css.weight} />
      {side.formation !== null ? <span className={'text-titleMedium ' + css.formation}>{side.formation}</span> : null}
    </div>,
  )
  add('pitch', 364, <Pitch side={side} shown={shown} />)
  const on = side.bench.filter((it) => it.on !== null)
  if (on.length > 0) {
    add('subs', 20, <PanelSection text={t('lineup_subs')} />)
    on.forEach((pl, i) => add('on' + i, 20, <Change p={pl} shown={shown} />))
  }
  const bench = side.bench.filter((it) => it.on === null)
  if (bench.length > 0) {
    add('benchTitle', 20, <PanelSection text={t('lineup_bench')} />)
    add('bench', 60, <div className={'text-bodyMedium lines ' + css.bench}>{bench.map((it) => [it.number, surname(it)].filter((x) => x !== null).join(' ')).join('  ·  ')}</div>)
  }
  add('source', 30, <div className={'text-labelMedium lines ' + css.source}>{t('stats_source')}</div>)
  return (
    <FocusGroup className={floatingPanel + ' ' + css.panel} focus={{ ...floatingPanelFocus, onPreviewKey: scrollsPast(list) }} data-testid="lineup-panel">
      <LazyColumn
        state={list}
        count={items.length}
        itemKey={(i) => items[i].key}
        itemSize={(i) => items[i].size}
        spacing={6}
        contentPadding={{ start: 24, end: 24, top: 22, bottom: 22 }}
        className={css.list}
      >
        {(i) => items[i].node}
      </LazyColumn>
    </FocusGroup>
  )
}

/** "V. van Dijk" without the V: what is on the shirt, and what fits under it. */
const surname = (p: Player): string => substringAfter(p.shortName, '. ')

/** Children with an equal gap around each (Arrangement.SpaceEvenly; old browsers have no space-evenly). */
function evenly(children: ReactNode[]): ReactNode[] {
  const out: ReactNode[] = [<span key="s" className={css.weight} />]
  children.forEach((c, i) =>
    out.push(
      <Fragment key={i}>
        {c}
        <span className={css.weight} />
      </Fragment>,
    ),
  )
  return out
}

/** The side plays up the screen: its goalkeeper at the bottom, its left on the left. */
function Pitch(p: { side: LineUp; shown: boolean }): JSX.Element {
  const hex = p.side.color?.replace(/^#/, '') ?? ''
  const shirt = /^[0-9a-fA-F]{6}$/.test(hex) ? '#' + hex : '#ffffff'
  return (
    <div className={css.pitch}>
      <span className={css.box} />
      <span className={css.goalBox} />
      {/* The other half begins at the top edge. */}
      <span className={css.circle} />
      <div className={css.rows}>
        {evenly(
          p.side.rows
            .slice()
            .reverse()
            .map((row) => (
              <div className={css.row}>
                {evenly(row.map((pl) => <OnPitch p={pl} shirt={shirt} shown={p.shown} />))}
              </div>
            )),
        )}
      </div>
    </div>
  )
}

function OnPitch(props: { p: Player; shirt: string; shown: boolean }): JSX.Element {
  const p = props.p
  const n = parseInt(props.shirt.slice(1), 16)
  const light = luminance((n >> 16) & 255, (n >> 8) & 255, n & 255) > 0.4
  return (
    <div className={css.player}>
      <div className={css.shirtBox}>
        {/* A ring: a dark shirt would be lost on the grass. */}
        <div className={css.shirt} style={{ background: props.shirt }}>
          <span className={'text-titleSmall ' + css.number} style={{ color: light ? '#10102A' : '#ffffff' }}>
            {p.number ?? ''}
          </span>
        </div>
        {props.shown && p.goals > 0 ? (
          <span className={'text-labelMedium ' + css.goals}>
            <EmojiText>{p.goals > 1 ? '⚽' + p.goals : '⚽'}</EmojiText>
          </span>
        ) : null}
        {props.shown && (p.yellow || p.red) ? <span className={css.card} style={{ background: p.red ? '#E5484D' : '#F2C230' }} /> : null}
      </div>
      <Lines max={1} className={'text-labelMedium ' + css.name}>{surname(p)}</Lines>
      {p.off !== null ? <span className={'text-labelSmall ' + css.off}>{'↓ ' + p.off}</span> : null}
    </div>
  )
}

/** "59'  Slory  for Gürbüz". */
function Change(props: { p: Player; shown: boolean }): JSX.Element {
  const p = props.p
  return (
    <div className={css.change}>
      <span className={'text-bodyMedium ' + css.minute}>{p.on ?? ''}</span>
      <span className={'text-bodyMedium ' + css.who}>
        <EmojiText>{[p.number, p.name].filter((x) => x !== null).join('  ') + (props.shown && p.goals > 0 ? '  ⚽' : '')}</EmojiText>
      </span>
      {p.forName !== null ? <span className={'text-bodyMedium ' + css.forName}>{t('lineup_for', p.forName)}</span> : null}
    </div>
  )
}
