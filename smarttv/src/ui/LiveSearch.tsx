/**
 * ui/LiveSearch.kt: what a search finds on live TV (channels, what is on now, later, and from catch-up),
 * and the search panel of the live player.
 */
import { useRef, useState, type ReactNode } from 'react'
import type { Airing } from '../data/db/Entities'
import type { LiveChannel } from '../data/LiveChannels'
import { Hit, Hits, LiveSearch } from '../data/LiveSearch'
import { Cancel, type FocusProps } from '../kit/focus/engine'
import { FocusGroup, useFocusRequester, useFocusRestorer } from '../kit/focus/react'
import { useConst, useLaunched, useProduce } from '../kit/hooks'
import { Image } from '../kit/Image'
import { LazyColumn } from '../kit/lazy/LazyList'
import { LazyListState } from '../kit/lazy/LazyListState'
import { orNull } from '../kit/scope'
import { LiveBadge } from '../player/LiveActivity'
import { dayTime, hm } from '../player/Timeline'
import { Tile, useContainer } from './Components'
import { nextLine, useFinished } from './Finished'
import { SearchKeyboard } from './Search'
import { t, type StringKey } from './Texts'
import css from './LiveSearch.module.css'

/** A section name (a string key), a channel or a programme: what [liveRows] puts in a row. */
export type LiveRowItem = StringKey | LiveChannel | Hit

/** What a search found on live TV, for as long as [text] stays the same; null while it looks. */
export function useLiveHits(text: string): Hits | null {
  const c = useContainer()
  return useProduce<Hits | null>(
    null,
    async (s, set) => {
      set(null)
      if (LiveSearch.words(text).reduce((n, it) => n + it.length, 0) < 2) return
      await s.delay(200)
      set(await s.guard(orNull(() => c.liveSearch.find(text))))
    },
    [text],
  )
}

/**
 * The live part of a search's results, as rows: channels, then on now, later and (from catch-up) watch again.
 * [max] rows per part: a few beside films and series, all of them on their own. In Kotlin this adds items to
 * the list it is called in; here it returns them: a key, and what to draw.
 */
export function liveHits(hits: Hits, max: number, onChannel: (ch: LiveChannel) => void, onAiring: (ch: LiveChannel, a: Airing) => void): Array<{ key: string; content: () => ReactNode }> {
  return liveRows(hits, max).map(([key, row]) => ({ key, content: () => <LiveRow row={row} onChannel={onChannel} onAiring={onAiring} /> }))
}

/** The rows to show, each with a key: a part's name, then its channels or programmes. */
export function liveRows(hits: Hits, max: number): Array<[string, LiveRowItem]> {
  const out: Array<[string, LiveRowItem]> = []
  if (hits.channels.length > 0) {
    out.push(['h:ch', 'channels'])
    hits.channels.slice(0, max).forEach((it) => out.push(['ch:' + it.family, it]))
  }
  const parts: Array<[StringKey, string, Hit[]]> = [
    ['on_now', 'now', hits.onNow],
    ['later', 'later', hits.later],
    ['watch_again', 'again', hits.again],
  ]
  for (const [label, key, list] of parts) {
    if (list.length === 0) continue
    out.push(['h:' + key, label])
    list.slice(0, max).forEach((it) => out.push([key + ':' + it.channel.family + ':' + it.airing.start, it]))
  }
  return out
}

export function LiveRow(p: { row: LiveRowItem; onChannel: (ch: LiveChannel) => void; onAiring: (ch: LiveChannel, a: Airing) => void }): JSX.Element | null {
  const row = p.row
  if (typeof row === 'string') return <SectionLabel text={t(row)} />
  if (row instanceof Hit) return <AiringHitRow h={row} onClick={() => p.onAiring(row.channel, row.airing)} />
  return <ChannelHitRow ch={row} onClick={() => p.onChannel(row)} />
}

function SectionLabel(p: { text: string }): JSX.Element {
  return <div className={'text-titleLarge ' + css.sectionLabel}>{p.text}</div>
}

/** A channel: its number, logo and name, and what is on it now. */
export function ChannelHitRow(p: { ch: LiveChannel; onClick: () => void; className?: string }): JSX.Element {
  const c = useContainer()
  const ch = p.ch
  const now = useProduce<string | null>(
    null,
    async (s) => {
      await s.delay(250)
      return (await s.guard(orNull(() => c.liveSession.schedule(ch, 1))))?.[0]?.title ?? null
    },
    [ch.family],
  )
  return (
    <Tile
      onClick={p.onClick}
      className={css.channelRow + (p.className ? ' ' + p.className : '')}
      scale={1.02}
      color="var(--ink-surface)"
      focusedColor="var(--ink-text)"
      ring={false}
      focusedContent="var(--ink-bg)"
    >
      <div className={css.line}>
        <span className={'text-titleMedium ' + css.number}>{ch.number}</span>
        <div className={css.logo}>{ch.logo && ch.logo.trim() !== '' ? <Image src={ch.logo} scale="fit" /> : null}</div>
        <span className={'text-titleMedium ' + css.channelName}>{ch.name}</span>
        <span className={'text-bodyLarge ' + css.channelNow}>{now ?? ''}</span>
      </div>
    </Tile>
  )
}

/** A programme: when, what (the match, the show) and its second line, and on which channel. */
export function AiringHitRow(p: { h: Hit; onClick: () => void; className?: string }): JSX.Element {
  const h = p.h
  const a = h.airing
  const now = Date.now()
  const onNow = a.start <= now && a.stop > now
  const finished = useFinished(h.channel.family, a.start, a.stop)
  const over = onNow ? finished : null
  const logo = h.channel.logo ?? a.logo
  const second = [a.subtitle && a.subtitle.trim() !== '' ? a.subtitle : a.episode, h.channel.name, over != null ? nextLine(over) : null].filter((x): x is string => x != null).join(' · ')
  return (
    <Tile
      onClick={p.onClick}
      className={css.airingRow + (p.className ? ' ' + p.className : '')}
      scale={1.02}
      color="var(--ink-surface)"
      focusedColor="var(--ink-text)"
      ring={false}
      focusedContent="var(--ink-bg)"
    >
      <div className={css.line}>
        <div className={css.logo}>{logo && logo.trim() !== '' ? <Image src={logo} scale="fit" /> : null}</div>
        <div className={css.when}>
          {onNow && over == null ? <LiveBadge className={css.badge} /> : null}
          <span className={'text-titleSmall ' + css.oneLine}>{over != null ? t('race_done') : onNow ? hm(a.start) + ' – ' + hm(a.stop) : dayTime(a.start)}</span>
        </div>
        <div className={css.what}>
          <div className={'text-titleMedium ' + css.oneLine}>{a.title}</div>
          <div className={'text-bodyMedium ' + css.oneLine}>{second}</div>
        </div>
      </div>
    </Tile>
  )
}

/**
 * Search inside the live player: keys on the left, channels and programmes on the right. A channel plays
 * at once; a programme opens its page (watch, from the start, remind me).
 */
export function LiveSearchPanel(p: { onChannel: (ch: LiveChannel) => void; onAiring: (ch: LiveChannel, a: Airing) => void; covered?: boolean }): JSX.Element {
  const covered = p.covered ?? false
  const [text, setText] = useState('')
  const firstKey = useFocusRequester()
  const results = useFocusRequester()
  const inResults = useRef(false)
  useLaunched(async (s) => {
    await s.delay(120)
    firstKey.requestFocus()
  }, [])
  // A programme's page lay over the search and is closed: back to the result it was opened from.
  const wasCovered = useRef(covered)
  useLaunched(async (s) => {
    if (covered || !wasCovered.current) {
      wasCovered.current = covered
      return
    }
    wasCovered.current = false
    await s.delay(60)
    if (inResults.current) results.requestFocus()
    else firstKey.requestFocus()
  }, [covered])
  const hits = useLiveHits(text)
  const restorer = useFocusRestorer(null)

  // Focus stays in here: the page underneath must not be reached by going past an edge. While a programme's
  // page lies over the search, the search lets go: that page has to be able to take the focus.
  const groupFocus: FocusProps = covered ? { enter: () => Cancel } : { exit: () => Cancel }
  const items: Array<{ key: string; size: number; content: () => ReactNode }> = []
  if (LiveSearch.words(text).reduce((n, it) => n + it.length, 0) < 2) {
    items.push({ key: 'explain', size: 24, content: () => <div className={'text-titleMedium lines ' + css.muted}>{t('search_live_explain')}</div> })
  } else if (hits === null) {
    // nothing yet
  } else if (hits.isEmpty) {
    items.push({ key: 'none', size: 28, content: () => <div className={'text-titleLarge lines ' + css.muted}>{t('nothing_found_for', text)}</div> })
  } else {
    for (const it of liveHits(hits, 40, p.onChannel, p.onAiring)) items.push({ ...it, size: it.key.startsWith('h:') ? 36 : 62 })
  }
  const list = useConst(() => new LazyListState())
  return (
    <FocusGroup className={css.panel} focus={groupFocus}>
      <SearchKeyboard text={text} onText={setText} firstKey={firstKey} hint={t('search_live_hint')} className={css.keyboard} />
      <LazyColumn
        className={css.results}
        state={list}
        count={items.length}
        itemKey={(i) => items[i].key}
        itemSize={(i) => items[i].size}
        spacing={8}
        contentPadding={{ start: 28, end: 48, top: 8, bottom: 48 }}
        focus={{
          ...restorer.focus,
          requester: [results, restorer.requester],
          onFocusChanged: (s) => {
            if (!covered) inResults.current = s.hasFocus
          },
        }}
      >
        {(i) => items[i].content()}
      </LazyColumn>
    </FocusGroup>
  )
}

