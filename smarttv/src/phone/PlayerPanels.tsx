import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { backdrop as backdropOf } from '../data/Catalog'
import type { EpisodeEntity } from '../data/db/Entities'
import { ContentIds, type ProgressEntity } from '../data/db/UserDatabase'
import { newEpisodes } from '../data/NewEpisodes'
import { distinct, sorted } from '../kit/collections'
import { useFlow, useLaunched } from '../kit/hooks'
import type { ElsewhereWindow } from '../player/Elsewhere'
import { Playback } from '../player/Playback'
import type { PlayerActivity, TrackOption } from '../player/PlayerActivity'
import { useContainer } from '../ui/Components'
import { t } from '../ui/Texts'
import { Episode } from './Detail'
import { Chip, Loading, PhoneIcon, SheetLine, SheetSection, SheetView } from './parts'
import { weigh, weightLine } from './versions'
import css from './PlayerPanels.module.css'

/*
 * The player's choices on a phone, one subject at a time, as the big video services' phone apps have them.
 * Full screen each is a card beside the film (PanelFrame); held upright, where the
 * film is small, a sheet from the bottom. The lines are the TV's side panel's (TrackOption), made for a finger.
 */

/** A subject of the player's choices. 'menu': the list of subjects (only small, where there is no row of buttons). */
export type VodPanel = 'menu' | 'tracks' | 'speed' | 'versions' | 'episodes'

/**
 * Big: a card on the right with the film still in sight beside it; [wide], for what needs the room (the guide,
 * the episodes, a match), a panel over the whole film. A tap beside it closes it. Small: a sheet.
 */
export function PanelFrame(p: { big: boolean; title: string; wide?: boolean; onClose: () => void; testId?: string; children: ReactNode }): JSX.Element {
  if (!p.big) {
    return (
      <SheetView title={p.title} onClose={p.onClose} testId={p.testId}>
        {p.children}
      </SheetView>
    )
  }
  const beside = (e: { target: EventTarget; currentTarget: EventTarget }) => {
    if (e.target === e.currentTarget) p.onClose()
  }
  const inside = (
    <>
      <header className={css.head}>
        <h2 className={css.title}>{p.title}</h2>
        <button className={css.close} onClick={p.onClose} aria-label={t('back')} data-testid="panel-close">
          <PhoneIcon name="close" size={22} />
        </button>
      </header>
      <div className={css.body}>{p.children}</div>
    </>
  )
  return (
    <div className={p.wide ? css.panel : css.side} data-panel-open data-testid={p.testId} onClick={beside}>
      {p.wide ? inside : <div className={css.card}>{inside}</div>}
    </div>
  )
}

/**
 * Another device has the one stream the subscription allows (WatchingElsewhere, which full screen shows): held
 * upright, a sheet under the small player. Closing it is "Not now".
 */
export function ElsewhereSheet(p: { shown: ElsewhereWindow; onHere: () => void; onStop: () => void }): JSX.Element {
  const { kind, name, busy } = p.shown
  const ask = kind === 'ask'
  return (
    <SheetView title={t(ask ? 'elsewhere_watching' : 'elsewhere_now', name)} subtitle={ask ? t('elsewhere_here') : null} onClose={p.onStop} testId="phone-elsewhere">
      <div style={busy ? { opacity: 0.5 } : undefined}>
        <SheetLine label={t(ask ? 'devices_yes' : 'elsewhere_here_again')} onTap={p.onHere} testId="elsewhere-here" />
        <SheetLine label={t(ask ? 'devices_not_now' : 'stop_watching')} onTap={p.onStop} testId="elsewhere-stop" />
      </div>
    </SheetView>
  )
}

/** Big: subtitles or the sound, one at a time, behind two tabs at the top of the card. */
export function TrackTabs(p: { subtitles: ReactNode; sound: ReactNode }): JSX.Element {
  const [sound, setSound] = useState(false)
  const tab = (label: string, on: boolean, to: boolean, testId: string) => (
    <button className={css.tab + (on ? ' ' + css.tabOn : '')} role="tab" aria-selected={on} onClick={() => setSound(to)} data-testid={testId}>
      {label}
    </button>
  )
  return (
    <>
      <div className={css.tabs} role="tablist">
        <span className={css.tabThumb} style={{ transform: sound ? 'translateX(100%)' : undefined }} />
        {tab(t('subtitles'), !sound, false, 'tab-subtitles')}
        {tab(t('audio'), sound, true, 'tab-audio')}
      </div>
      {sound ? p.sound : p.subtitles}
    </>
  )
}

/** A line to choose: big, a large row with a check; small, the sheet's own line. */
export function Line(p: { big: boolean; label: string; detail?: string | null; on: boolean | null; onTap: () => void; testId?: string }): JSX.Element {
  if (!p.big) return <SheetLine label={p.label} detail={p.detail} on={p.on} onTap={p.onTap} testId={p.testId} />
  return (
    <button className={css.line + (p.on ? ' ' + css.lineOn : '')} onClick={p.onTap} aria-pressed={p.on ?? undefined} data-testid={p.testId}>
      <span className={css.lineText}>
        <span className={css.lineLabel}>{p.label}</span>
        {p.detail ? <span className={css.lineDetail}>{p.detail}</span> : null}
      </span>
      {p.on ? <span className={css.lineCheck}><CheckMark /></span> : null}
      {p.on === null ? <PhoneIcon name="chevron" size={22} /> : null}
    </button>
  )
}

function CheckMark(): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" width={22} height={22} aria-hidden="true">
      <path fill="currentColor" d="M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z" />
    </svg>
  )
}

export function Section(p: { big: boolean; title: string }): JSX.Element {
  return p.big ? <h3 className={css.section}>{p.title}</h3> : <SheetSection title={p.title} />
}

/** Small: the subjects, each opening its own sheet. */
export function VodMenu(p: { activity: PlayerActivity; show: (panel: VodPanel) => void; onClose: () => void }): JSX.Element {
  const { ui } = p.activity
  const versions = useFlow(ui.allVersions)
  const episodes = useFlow(ui.episodes)
  const speed = useFlow(ui.speed)
  const speeds = useSpeeds(p.activity)
  return (
    <SheetView title={t('settings')} onClose={p.onClose} testId="phone-options-sheet">
      <SheetLine icon="Subtitles" label={t('subs_audio')} on={null} onTap={() => p.show('tracks')} testId="menu-tracks" />
      {speeds.length > 1 ? <SheetLine icon="Timer" label={t('speed')} detail={speedName(speed)} on={null} onTap={() => p.show('speed')} testId="menu-speed" /> : null}
      {versions.length > 1 ? <SheetLine icon="Hd" label={t('version')} detail={versions.find((v) => v.selected)?.label ?? null} on={null} onTap={() => p.show('versions')} testId="menu-versions" /> : null}
      {episodes ? <SheetLine icon="List" label={t('episodes')} on={null} onTap={() => p.show('episodes')} testId="menu-episodes" /> : null}
    </SheetView>
  )
}

/**
 * Subtitles and audio. Big: a tab each, and a choice keeps the panel open (the other may be next). Small: one list, and a choice closes it.
 */
export function TracksPanel(p: { activity: PlayerActivity; big: boolean; onClose: () => void }): JSX.Element {
  const c = useContainer()
  const { ui } = p.activity
  const big = p.big
  const text = useFlow(ui.text)
  const own = useFlow(ui.audio)
  // A sound only another version has is a line here too, as on the TV.
  const otherAudio = useFlow(ui.otherAudio)
  const audio = own.concat(otherAudio)
  const useRegular = useFlow(ui.useRegular)
  const otherSubs = useFlow(ui.otherSubs)
  const searchOnline = useFlow(ui.searchOnline)
  const results = useFlow(ui.onlineResults)
  const searching = useFlow(ui.onlineSearching)
  const onlineOn = useFlow(ui.onlineOn)
  const shiftSubs = useFlow(ui.shiftSubs)
  const subOffset = useFlow(ui.subOffset)
  const [allText, setAllText] = useState(false)
  const [allAudio, setAllAudio] = useState(false)
  const pick = (o: TrackOption) => () => {
    o.select()
    if (!big) p.onClose()
  }
  const lines = (all: readonly TrackOption[], open: boolean, onOpen: () => void, testId: string): ReactNode => {
    const shown = all.filter((it) => open || !it.folded || it.selected)
    const hidden = all.length - shown.length
    return (
      <>
        {shown.map((o, i) => (
          <Line key={i + '/' + o.label} big={big} label={o.label} detail={o.detail} on={o.selected} onTap={pick(o)} testId={testId} />
        ))}
        {hidden > 0 ? <Line big={big} label={t('more_languages', hidden)} on={null} onTap={onOpen} /> : null}
      </>
    )
  }
  const subtitles = (
    <>
      {big ? null : <Section big={big} title={t('subtitles')} />}
      {text.length === 0 ? <Line big={big} label={t('off')} on={otherSubs.length === 0} onTap={p.onClose} testId="option-subtitles" /> : null}
      {/* The file has none, and this build cannot look for them: say so. */}
      {text.length === 0 && !c.onlineSubs.available ? <p className={css.note}>{t('os_not_in_build')}</p> : null}
      {lines(text, allText, () => setAllText(true), 'option-subtitles')}
      {useRegular !== null ? <Line big={big} label={useRegular.label} on={false} onTap={pick(useRegular)} /> : null}
      {otherSubs.length > 0 ? (
        <>
          <Section big={big} title={t('in_other_versions')} />
          {lines(otherSubs, true, () => {}, 'option-other')}
        </>
      ) : null}
      {searchOnline !== null ? (
        results === null ? (
          <Line big={big} label={t('search_online')} on={null} onTap={searchOnline} testId="option-search-online" />
        ) : (
          <>
            <Section big={big} title={t('opensubtitles')} />
            {searching ? <Line big={big} label={t('searching_online')} on={false} onTap={() => {}} /> : null}
            {!searching && results.every((it) => it.files.length === 0) ? <Line big={big} label={t('online_none_found')} on={false} onTap={() => {}} /> : null}
            {!searching ? results.flatMap((tab) => tab.files.map((o, i) => (
              <Line key={tab.language + '/' + i} big={big} label={o.label} detail={[results.length > 1 ? tab.language : null, o.detail].filter((it) => it).join(' · ')} on={false} onTap={pick(o)} />
            ))) : null}
          </>
        )
      ) : null}
      {/* Downloaded subtitles a little early or late: moved half a second at a time, as on the TV. */}
      {onlineOn && shiftSubs !== null ? (
        <>
          <Section big={big} title={t('subtitle_timing')} />
          <div className={css.timing}>
            <button className={css.step} onClick={() => shiftSubs(-1)} aria-label="-">
              −
            </button>
            <span className={css.offset}>{(subOffset > 0 ? '+' : '') + (subOffset / 1000).toFixed(1) + ' s'}</span>
            <button className={css.step} onClick={() => shiftSubs(1)} aria-label="+">
              +
            </button>
          </div>
        </>
      ) : null}
    </>
  )
  const sound = audio.length > 0 ? (
    <>
      {big ? null : <Section big={big} title={t('audio')} />}
      {lines(audio, allAudio, () => setAllAudio(true), 'option-audio')}
    </>
  ) : null
  return (
    <PanelFrame big={big} title={t('subs_audio')} onClose={p.onClose} testId="phone-tracks">
      {big ? (
        <TrackTabs subtitles={subtitles} sound={sound} />
      ) : (
        <>
          {subtitles}
          {sound}
        </>
      )}
    </PanelFrame>
  )
}

/** The speeds this player can play at, of the TV app's list. */
function useSpeeds(activity: PlayerActivity): number[] {
  return Playback.SPEEDS.filter((s) => activity.touch.speeds().indexOf(s) >= 0)
}

function speedName(s: number): string {
  return s === 1 ? t('speed_normal') : Playback.speedLabel(s)
}

/** How fast it plays. */
export function SpeedPanel(p: { activity: PlayerActivity; big: boolean; onClose: () => void }): JSX.Element {
  const speed = useFlow(p.activity.ui.speed)
  const speeds = useSpeeds(p.activity)
  const choose = (s: number) => () => {
    p.activity.touch.setSpeed(s)
    p.onClose()
  }
  return (
    <PanelFrame big={p.big} title={t('speed')} onClose={p.onClose} testId="phone-speed">
      {speeds.map((s) => (
        <Line key={s} big={p.big} label={speedName(s)} on={s === speed} onTap={choose(s)} testId="option-speed" />
      ))}
    </PanelFrame>
  )
}

/** All of the title's versions, also those with another sound: switched to on the spot, and back. */
export function VersionsPanel(p: { activity: PlayerActivity; big: boolean; onClose: () => void }): JSX.Element {
  const versions = useFlow(p.activity.ui.allVersions)
  const secs = useFlow(p.activity.ui.duration) / 1000
  // How much data each one takes. The list comes again when the provider has said more about its files.
  const files = p.activity.touch.files()
  const line = (i: number, detail: string | null): string | null => {
    const f = files[i]
    return [f ? weightLine(weigh(f.address, f.file, secs)) : null, detail].filter((x) => x !== null).join(' · ') || null
  }
  return (
    <PanelFrame big={p.big} title={t('version')} onClose={p.onClose} testId="phone-versions">
      <div className={p.big ? css.list : undefined}>
        {versions.map((o, i) => (
          <Line
            key={i + '/' + o.label}
            big={p.big}
            label={o.label}
            detail={line(i, o.detail)}
            on={o.selected}
            testId="option-version"
            onTap={() => {
              o.select()
              p.onClose()
            }}
          />
        ))}
      </div>
    </PanelFrame>
  )
}

/**
 * The series' episodes by season, as on its page, the one playing marked; a tap plays that one (from where it
 * was left), in place of this one.
 */
export function EpisodesPanel(p: { activity: PlayerActivity; big: boolean; onClose: () => void }): JSX.Element {
  const c = useContainer()
  const key = p.activity.touch.key()
  const playing = p.activity.touch.episode()
  const libraryVersion = useFlow(c.library.version)
  const [episodes, setEpisodes] = useState<EpisodeEntity[] | null>(null)
  const [progress, setProgress] = useState<Map<string, ProgressEntity>>(new Map())
  const [season, setSeason] = useState(playing?.season ?? -1)
  const [image, setImage] = useState<string | null>(null)
  useLaunched(async (s) => {
    const list = await s.guard(c.catalog.episodes(key))
    setEpisodes(list)
    const title = await s.guard(c.catalog.title(key))
    setImage(title ? backdropOf(title) : null)
  }, [key])
  useLaunched(async (s) => {
    setProgress(new Map((await s.guard(c.library.progressOf(key))).map((it) => [it.contentId, it] as [string, ProgressEntity])))
  }, [key, libraryVersion])
  const seasons = useMemo(() => sorted(distinct((episodes ?? []).map((it) => it.season))), [episodes])
  useEffect(() => {
    if (episodes !== null && !seasons.includes(season) && seasons.length > 0) setSeason(seasons[0])
  }, [episodes, seasons, season])
  const fresh = useMemo(() => newEpisodes(episodes ?? []), [episodes])
  return (
    <PanelFrame big={p.big} title={t('episodes')} wide onClose={p.onClose} testId="phone-episodes">
      {episodes === null ? (
        <Loading />
      ) : (
        <div className={p.big ? css.episodes : css.episodesSmall}>
          {seasons.length > 1 ? (
            <div className={css.seasons}>
              {seasons.map((n) => (
                <Chip key={n} label={t('season_n', n)} on={n === season} onTap={() => setSeason(n)} />
              ))}
            </div>
          ) : null}
          <ul className={css.episodeList}>
            {episodes
              .filter((e) => e.season === season)
              .map((e) => (
                <Episode
                  key={e.id}
                  e={e}
                  progress={progress.get(ContentIds.of(e))}
                  fallback={image}
                  isNew={fresh.has(e.id) && !progress.has(ContentIds.of(e))}
                  on={playing?.id === e.id}
                  onTap={() => {
                    p.onClose()
                    if (playing?.id !== e.id) Playback.title(key, e.id)
                  }}
                />
              ))}
          </ul>
        </div>
      )}
    </PanelFrame>
  )
}
