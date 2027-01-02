/**
 * ui/Moments.kt: goals and cards of today's matches on the viewer's channels with catch-up, per match.
 * Nothing is fetched until a moment is picked: then it plays now, or is kept for the break.
 */
import { useEffect, useState, type ReactNode } from 'react'
import type { LiveSport } from '../data/sport/LiveSport'
import { SportKind, type League, type SportEvent } from '../data/sport/Model'
import { MomentList } from '../data/sport/MomentList'
import { Scores } from '../data/sport/Scores'
import type { FocusRequester } from '../kit/focus/engine'
import { FocusGroup, Focusable, useFocusRequester } from '../kit/focus/react'
import { useConst, useFlow, useLaunched } from '../kit/hooks'
import { Image } from '../kit/Image'
import { LazyColumn } from '../kit/lazy/LazyList'
import { DP } from '../kit/stage'
import { ChoiceRow, PanelSection, floatingPanel, floatingPanelFocus } from './components/Basics'
import { momentText } from './MatchStats'
import { signOf } from './SportArt'
import { SymIcon } from './Sym'
import { t } from './Texts'
import css from './Moments.module.css'

/** "AZ  2 – 1  Ajax"; with the score hidden "AZ  –  Ajax". */
export function matchLine(e: SportEvent, scores: boolean): string {
  return scores
    ? `${e.home?.shortName ?? ''}  ${e.home?.score ?? 0} – ${e.away?.score ?? 0}  ${e.away?.shortName ?? ''}`
    : `${e.home?.shortName ?? ''}  –  ${e.away?.shortName ?? ''}`
}

const placeOf = (mm: LiveSport.MatchMoment) => [mm.channel.name, mm.match.event.clock].filter((x) => x.trim() !== '').join(' · ')

/**
 * Goals and cards of today's matches on the viewer's channels with catch-up. The match on this channel is open, with
 * everything that was missed of it as one choice on top; the others are one line each, and OK opens one. Nothing is
 * fetched until something is picked: then it plays now, or is kept for the break ([breakLabel]: "At half time").
 * [queued]: the keys of the moments kept for the break.
 */
export function MomentsPanel(p: {
  moments: LiveSport.MatchMoment[]
  current: string | null
  queued: Set<string>
  breakLabel: string
  onWatch: (moments: LiveSport.MatchMoment[]) => void
  onLater: (moment: LiveSport.MatchMoment) => void
}): JSX.Element {
  const first = useFocusRequester()
  const firstRow = useFocusRequester()
  /** The moment with its choices out, and the other match that is open: one of each at a time. */
  const [open, setOpen] = useState<string | null>(null)
  const [openMatch, setOpenMatch] = useState<string | null>(null)
  /** The moment whose row takes the focus back once its choice is made. */
  const [refocus, setRefocus] = useState<string | null>(null)
  const any = p.moments.length > 0
  const hide = useFlow(Scores.hide)
  const asked = useFlow(Scores.shown)
  useLaunched(async (s) => {
    await s.delay(80)
    ;(any ? firstRow : first).requestFocus()
  }, [any])
  const { here, others } = MomentList.laid(p.moments, p.current)
  const items: Array<{ key: string; size: number; node: ReactNode }> = []
  const add = (key: string, size: number, node: ReactNode) => items.push({ key, size, node })

  /** What there is to see of one match: all that was missed, then every moment, the latest on top. */
  const ofMatch = (g: LiveSport.MatchMoment[], indent: number, isFirst: boolean) => {
    const e = g[0].match.event
    const missed = MomentList.missed(g)
    const all = 'a' + e.id
    const side = { marginLeft: indent * DP + 'px' }
    // Hidden until asked for: what happened in it is the spoiler.
    if (!Scores.visible(e, hide, asked)) {
      add(
        'r' + e.id,
        42,
        <div style={side}>
          <ChoiceRow
            text={t('scores_show')}
            selected={false}
            onClick={() => {
              setRefocus(missed.length === 0 ? g[g.length - 1].key : all)
              Scores.toggle(e)
            }}
            focus={isFirst ? { requester: firstRow } : undefined}
            icon="Trophy"
            detail={t('results_hidden')}
          />
        </div>,
      )
      return
    }
    if (missed.length > 0)
      add(all, 34, <MissedRow count={missed.length} indent={indent} firstRow={isFirst ? firstRow : null} refocus={refocus === all} onRefocused={() => setRefocus(null)} onWatch={() => p.onWatch(missed)} />)
    g.slice()
      .reverse()
      .forEach((mm, i) =>
        add(
          mm.key,
          42,
          <MomentRow
            mm={mm}
            indent={indent}
            firstRow={isFirst && i === 0 && missed.length === 0 ? firstRow : null}
            open={open === mm.key}
            queued={p.queued.has(mm.key)}
            breakLabel={p.breakLabel}
            refocus={refocus === mm.key}
            onToggle={() => setOpen(open === mm.key ? null : mm.key)}
            onRefocused={() => setRefocus(null)}
            onWatch={() => {
              setOpen(null)
              p.onWatch([mm])
            }}
            onLater={() => {
              setOpen(null)
              setRefocus(mm.key)
              p.onLater(mm)
            }}
          />,
        ),
      )
  }

  add('title', 30, <div className={'text-headlineSmall ' + css.title}>{t('moments')}</div>)
  add('detail', 26, <div className={'text-bodyMedium lines ' + css.detail}>{t('moments_detail')}</div>)
  if (p.moments.length === 0) add('none', 22, <div className={'text-bodyLarge lines ' + css.none}>{t('no_moments')}</div>)
  if (here.length > 0) {
    const e = here[0].match.event
    add(
      'h' + e.id,
      40,
      <div className={css.matchHead}>
        <Crest logo={e.home?.logo ?? null} />
        <div className={'text-titleMedium ' + css.score}>{matchLine(e, Scores.visible(e, hide, asked))}</div>
        <Crest logo={e.away?.logo ?? null} />
      </div>,
    )
    add('s' + e.id, 26, <div className={'text-labelMedium ' + css.channel}>{placeOf(here[0])}</div>)
    ofMatch(here, 0, true)
    if (others.length > 0) add('others', 32, <PanelSection text={t('moments_others')} />)
  }
  others.forEach((g, i) => {
    const e = g[0].match.event
    const seen = Scores.visible(e, hide, asked)
    add(
      'm' + e.id,
      42,
      <ChoiceRow
        text={matchLine(e, seen)}
        selected={false}
        onClick={() => {
          setOpenMatch(openMatch === e.id ? null : e.id)
          setOpen(null)
        }}
        focus={i === 0 && here.length === 0 ? { requester: firstRow } : undefined}
        detail={placeOf(g[0])}
        leading={<Crest logo={e.home?.logo ?? null} />}
        value={seen ? String(g.length) : null}
      />,
    )
    if (openMatch === e.id) ofMatch(g, 24, false)
  })
  return (
    <FocusGroup className={floatingPanel + ' ' + css.panel} focus={floatingPanelFocus} data-testid="moments-panel">
      <Focusable className={css.frame} focus={{ requester: first, canFocus: !any }} />
      <LazyColumn
        count={items.length}
        itemKey={(i) => items[i].key}
        itemSize={(i) => items[i].size}
        spacing={6}
        contentPadding={{ start: 22, end: 22, top: 22, bottom: 22 }}
        className={css.lines}
      >
        {(i) => items[i].node}
      </LazyColumn>
    </FocusGroup>
  )
}

/** Back on this row ([refocus]) once what was asked of it is done. */
function useRefocus(refocus: boolean, row: FocusRequester, done: () => void): void {
  useEffect(() => {
    if (!refocus) return
    const timer = setTimeout(() => {
      row.requestFocus()
      done()
    }, 40)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refocus])
}

/** Every goal and red card of a match after each other. */
function MissedRow(p: { count: number; indent: number; firstRow: FocusRequester | null; refocus: boolean; onRefocused: () => void; onWatch: () => void }): JSX.Element {
  const row = useFocusRequester()
  useRefocus(p.refocus, row, p.onRefocused)
  return (
    <div style={{ marginLeft: p.indent * DP + 'px' }}>
      <ChoiceRow text={t('moments_missed')} selected={false} onClick={p.onWatch} focus={{ requester: p.firstRow !== null ? [p.firstRow, row] : row }} icon="PlayArrow" value={String(p.count)} />
    </div>
  )
}

/** One moment, and under it (when OK was pressed on it) the two choices: watch now, or at the break. */
function MomentRow(p: {
  mm: LiveSport.MatchMoment
  indent: number
  firstRow: FocusRequester | null
  open: boolean
  queued: boolean
  breakLabel: string
  refocus: boolean
  onToggle: () => void
  onRefocused: () => void
  onWatch: () => void
  onLater: () => void
}): JSX.Element {
  const e = p.mm.match.event
  const team = p.mm.moment.home ? e.home : e.away
  const row = useFocusRequester()
  const now = useFocusRequester()
  useRefocus(p.refocus, row, p.onRefocused)
  useEffect(() => {
    if (!p.open) return
    const timer = setTimeout(() => now.requestFocus(), 40)
    return () => clearTimeout(timer)
  }, [p.open, now])
  const indent = { marginLeft: 24 * DP + 'px' }
  return (
    <div className={css.moment} style={{ marginLeft: p.indent * DP + 'px' }}>
      <ChoiceRow
        text={momentText(p.mm.moment)}
        selected={false}
        onClick={p.onToggle}
        focus={{ requester: p.firstRow !== null ? [p.firstRow, row] : row }}
        detail={team?.shortName ?? team?.name}
        leading={<Crest logo={team?.logo ?? null} />}
        value={p.queued ? t('saved_for_break') : null}
      />
      {p.open ? (
        <>
          <div style={indent}>
            <ChoiceRow text={t('watch_now')} selected={false} onClick={p.onWatch} focus={{ requester: now }} icon="PlayArrow" />
          </div>
          <div style={indent}>
            <ChoiceRow text={p.queued ? t('not_at_break') : p.breakLabel} selected={false} onClick={p.onLater} icon="History" />
          </div>
        </>
      ) : null}
    </div>
  )
}

/**
 * A competition's own logo, or the sign of its sport without one. On a line that is selected, which is light, the logo
 * made for a light background. Both are loaded, so going over a line does not wait for a picture.
 * [card]: on a card that keeps its dark colour with the remote on it, so always the one for dark.
 */
export function LeagueLogo(p: { league: League | null; kind?: SportKind; size?: number; card?: boolean }): JSX.Element {
  const size = p.size ?? 20
  const [failed, setFailed] = useState(false)
  const dark = p.league?.logo(true) ?? null
  const light = p.card === true ? dark : p.league?.logo(false) ?? null
  if (dark === null || light === null || failed) return <SymIcon sym={signOf(p.kind ?? p.league?.kind ?? SportKind.OTHER)} size={size * 0.8} />
  const box = { width: size * DP + 'px', height: size * DP + 'px' }
  return (
    <span className={css.league + (light !== dark ? ' ' + css.two : '')} style={box} data-testid="league-logo">
      <span className={css.onDark} style={box}><Image src={dark} scale="fit" className={css.leaguePicture} onError={() => setFailed(true)} /></span>
      {light !== dark ? <span className={css.onLight} style={box}><Image src={light} scale="fit" className={css.leaguePicture} /></span> : null}
    </span>
  )
}

export function Crest(p: { logo: string | null }): JSX.Element {
  return p.logo !== null ? <Image src={p.logo} scale="fit" className={css.crest} /> : <div className={css.crest} />
}
