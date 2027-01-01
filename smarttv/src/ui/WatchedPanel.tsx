/**
 * ui/WatchedPanel.kt: a series somebody already knows: all of it ticked off at once, or season by season. It is no
 * longer suggested then, and comes up in "Continue watching" when a new episode is in.
 */
import { useRef, useState } from 'react'
import type { Library } from '../data/Library'
import type { ProgressEntity } from '../data/db/UserDatabase'
import type { WatchedSeasons } from '../data/WatchedSeasons'
import type { FocusRequester } from '../kit/focus/engine'
import { useFocusRequester } from '../kit/focus/react'
import { useFlow, useLaunched } from '../kit/hooks'
import { orNull, reportError } from '../kit/scope'
import { ChoiceRow } from './components/Basics'
import { panelNote, SidePanel } from './Notifications'
import { plural, t } from './Texts'

/** What ticking off reads and changes in the profile's library. */
export type WatchedLibrary = Pick<Library, 'watchedSeasons' | 'progressOf' | 'version'>

/** One line: a season, or all of them. */
export interface WatchedLine {
  key: string
  text: string
  detail: string
  on: boolean
  toggle: () => void
}

/** The lines for series [key], on the TV and on the phone. Null while they load; [failed]: there are no episodes to tick off. */
export function useWatchedLines(library: WatchedLibrary, key: string): { lines: WatchedLine[] | null; failed: boolean } {
  const version = useFlow(library.version)
  const [series, setSeries] = useState<WatchedSeasons | null>(null)
  const [rows, setRows] = useState<ProgressEntity[] | null>(null)
  const [failed, setFailed] = useState(false)
  // One at a time: the next press goes by what this one made of it.
  const busy = useRef(false)
  useLaunched(
    async (s) => {
      const found = await s.guard(orNull(() => library.watchedSeasons(key)))
      setSeries(found)
      setFailed(found === null)
    },
    [key],
  )
  useLaunched(async (s) => setRows(await s.guard(library.progressOf(key))), [key, version])
  if (series === null || rows === null) return { lines: null, failed }
  const set = async (season: number | null, on: boolean) => {
    if (busy.current) return
    busy.current = true
    try {
      await series.set(season, on)
      setRows(await library.progressOf(key))
    } finally {
      busy.current = false
    }
  }
  // All of it first, unless there is only one season.
  const seasons: (number | null)[] = series.seasons.length > 1 ? [null, ...series.seasons] : series.seasons.slice()
  const lines = seasons.map((season) => {
    const total = series.of(season).length
    const seen = series.seen(season, rows)
    return {
      key: season === null ? 'all' : String(season),
      text: season === null ? t('all_seasons') : t('season_n', season),
      detail: seen > 0 && seen < total ? t('n_of_n_watched', seen, total) : plural('n_episodes', total),
      on: seen === total,
      // Goes on when the panel is closed meanwhile.
      toggle: () => void set(season, seen < total).catch(reportError),
    }
  })
  return { lines, failed }
}

export function WatchedPanel(p: { library: WatchedLibrary; titleKey: string; name: string; onDone: () => void }): JSX.Element {
  const { lines, failed } = useWatchedLines(p.library, p.titleKey)
  const first = useFocusRequester()
  const last = useFocusRequester()
  const round = lines !== null && lines.length > 1
  const rows = (lines ?? []).map((l, i, all) => {
    const requesters: FocusRequester[] = []
    if (i === 0) requesters.push(first)
    if (i > 0 && i === all.length - 1) requesters.push(last)
    return <ChoiceRow key={l.key} text={l.text} selected={false} onClick={l.toggle} focus={{ requester: requesters }} detail={l.detail} toggle={l.on} testId={'watched-' + l.key} />
  })
  if (failed) rows.push(panelNote(t('episodes_failed')))
  if (lines !== null) rows.push(panelNote(t('mark_watched_note')))
  return (
    <SidePanel title={t('mark_watched')} onDone={p.onDone} subtitle={p.name} first={first} ready={lines !== null} icon="Check" top={round ? first : null} last={round ? last : null}>
      {rows}
    </SidePanel>
  )
}
