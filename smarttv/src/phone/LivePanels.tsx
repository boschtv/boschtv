import { useEffect, useState, type ReactNode } from 'react'
import { GuideGenre } from '../core/GuideGenre'
import type { Airing, ProgrammeEntity } from '../data/db/Entities'
import type { LiveChannel } from '../data/LiveChannels'
import { languageNames, languageOnly } from '../ui/LiveHome'
import { useFlow } from '../kit/hooks'
import { LiveSport } from '../data/sport/LiveSport'
import { EventState, Sport, SportKind } from '../data/sport/Model'
import { MomentList } from '../data/sport/MomentList'
import { Scores } from '../data/sport/Scores'
import { otherChannelDetail, type LiveActivity } from '../player/LiveActivity'
import { PictureSize } from '../player/LiveSession'
import { Playback } from '../player/Playback'
import type { TrackOption } from '../player/PlayerActivity'
import { useContainer } from '../ui/Components'
import { matchLine } from '../ui/Moments'
import { momentText } from '../ui/MatchStats'
import { signOf } from '../ui/SportArt'
import { t } from '../ui/Texts'
import { ChannelList, GuideGrid } from './Guide'
import { useNav } from './nav'
import { PageBar, Scroller, SheetLine, SheetView } from './parts'
import { Line, PanelFrame, Section, TrackTabs } from './PlayerPanels'
import { CamerasBody, MatchBody, RaceBody, TournamentBody } from './Sport'
import css from './LivePanels.module.css'

/*
 * Live TV's choices on a phone, as the film's (PlayerPanels.tsx): the guide, the channel list, subtitles and
 * sound, the picture and the channel's versions, each a panel of its own over the picture (full screen) or a
 * sheet (small). The guide and the channel list are also pages of their own, from the Live TV tab.
 */

/** A subject of live TV's choices. 'menu': the list of subjects (only small, where there is no row of buttons). */
export type LivePanelName = 'menu' | 'guide' | 'channels' | 'tracks' | 'picture' | 'versions' | 'sport' | 'cameras' | 'others' | 'moments'

/** The guide's programme as the Live TV page's airings are: what its page and the TV's tap rules take. */
export function airingOf(ch: LiveChannel, p: ProgrammeEntity): Airing {
  return {
    channelId: p.channelId,
    channelName: ch.name,
    logo: ch.logo,
    family: ch.family,
    start: p.start,
    stop: p.stop,
    title: p.title,
    description: p.description,
    subtitle: p.subtitle,
    categories: p.categories,
    genres: p.genres,
    episode: p.episode,
    image: p.image,
    year: p.year,
  }
}

/**
 * What a tap on a programme in the guide does, as on the TV (LiveHome's liveTap): a film opens its page; what is
 * on now plays; what was on plays from catch-up where the channel has it; the rest opens its page.
 */
export function guideTap(ch: LiveChannel, p: ProgrammeEntity, now: number = Date.now()): 'page' | 'watch' | 'replay' {
  if (GuideGenre.any(p.genres, GuideGenre.FILM)) return 'page'
  if (p.start <= now && p.stop > now) return 'watch'
  if (p.stop <= now && ch.archive) return 'replay'
  return 'page'
}

/** Small: the subjects, each opening its own sheet. */
export function LiveMenu(p: { activity: LiveActivity; show: (panel: LivePanelName) => void; onClose: () => void }): JSX.Element {
  const c = useContainer()
  const versions = useFlow(c.liveSession.state.versions)
  const sport = useSport(p.activity)
  return (
    <SheetView title={t('settings')} onClose={p.onClose} testId="phone-options-sheet">
      {sport.label !== null ? <SheetLine icon="Leaderboard" label={sport.label} on={null} onTap={() => p.show('sport')} testId="menu-sport" /> : null}
      {sport.cameras !== null ? <SheetLine icon="Videocam" label={t('cameras')} on={null} onTap={() => p.show('cameras')} testId="menu-cameras" /> : null}
      {sport.others.length > 0 || sport.commentary.length > 0 ? <SheetLine icon="SwapHoriz" label={t('others_button')} on={null} onTap={() => p.show('others')} testId="menu-others" /> : null}
      {sport.moments.length > 0 ? <SheetLine icon="History" label={t('moments')} on={null} onTap={() => p.show('moments')} testId="menu-moments" /> : null}
      <SheetLine icon="Calendar" label={t('tv_guide')} on={null} onTap={() => p.show('guide')} testId="menu-guide" />
      <SheetLine icon="List" label={t('all_channels')} on={null} onTap={() => p.show('channels')} testId="menu-channels" />
      <SheetLine icon="Subtitles" label={t('subs_audio')} on={null} onTap={() => p.show('tracks')} testId="menu-tracks" />
      <SheetLine icon="AspectRatio" label={t('picture')} on={null} onTap={() => p.show('picture')} testId="menu-picture" />
      {versions.length > 1 ? <SheetLine icon="Hd" label={t('version')} on={null} onTap={() => p.show('versions')} testId="menu-versions" /> : null}
    </SheetView>
  )
}

/**
 * The guide over live TV: a channel's logo switches to it; a programme on now too, one that was on plays from
 * catch-up where the channel keeps it. Small, a tall sheet.
 */
export function LiveGuidePanel(p: { activity: LiveActivity; big: boolean; onClose: () => void }): JSX.Element {
  const c = useContainer()
  const session = c.liveSession
  const current = useFlow(session.state.current)
  const tune = (ch: LiveChannel) => {
    session.tune(ch, true)
    p.onClose()
  }
  return (
    <PanelFrame big={p.big} title={t('tv_guide')} wide onClose={p.onClose} testId="phone-guide">
      <div className={p.big ? css.fill : css.tall}>
        <GuideGrid
          playing={current?.family ?? null}
          onChannel={tune}
          onProgramme={(ch, prog) => {
            const now = Date.now()
            if (prog.stop <= now && ch.archive) {
              session.replay(ch, prog)
              p.onClose()
            } else if (prog.start <= now) tune(ch)
          }}
        />
      </div>
    </PanelFrame>
  )
}

/** Every channel, with what is on, over live TV: a tap switches to it. */
export function LiveChannelsPanel(p: { activity: LiveActivity; big: boolean; onClose: () => void }): JSX.Element {
  const c = useContainer()
  const session = c.liveSession
  const current = useFlow(session.state.current)
  return (
    <PanelFrame big={p.big} title={t('all_channels')} wide onClose={p.onClose} testId="phone-channels">
      <ChannelList
        playing={current?.family ?? null}
        onChannel={(ch) => {
          session.tune(ch, true)
          p.onClose()
        }}
      />
    </PanelFrame>
  )
}

/** Subtitles and sound of the channel: big side by side (a choice keeps it open), small one list. */
export function LiveTracksPanel(p: { big: boolean; onClose: () => void }): JSX.Element {
  const c = useContainer()
  const text = useFlow(c.liveSession.state.text)
  const audio = useFlow(c.liveSession.state.audio)
  const big = p.big
  const lines = (list: readonly TrackOption[], testId: string): ReactNode =>
    list.map((o, i) => (
      <Line
        key={i + '/' + o.label}
        big={big}
        label={o.label}
        detail={o.line}
        on={o.selected}
        testId={testId}
        onTap={() => {
          o.select()
          if (!big) p.onClose()
        }}
      />
    ))
  const subtitles = (
    <>
      {big ? null : <Section big={big} title={t('subtitles')} />}
      {text.length > 0 ? lines(text, 'option-subtitles') : <Line big={big} label={t('no_subtitles')} on={false} onTap={() => {}} />}
    </>
  )
  const sound = (
    <>
      {big ? null : <Section big={big} title={t('audio')} />}
      {lines(audio, 'option-audio')}
    </>
  )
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

/** The picture's size: as the channel sends it, or filled, stretched, zoomed. */
export function PicturePanel(p: { big: boolean; onClose: () => void }): JSX.Element {
  const c = useContainer()
  const size = useFlow(c.liveSession.state.size)
  return (
    <PanelFrame big={p.big} title={t('picture')} onClose={p.onClose} testId="phone-picture">
      <div className={p.big ? css.list : undefined}>
        {PictureSize.entries.map((it) => (
          <Line
            key={it.name}
            big={p.big}
            label={t(it.label)}
            detail={it.detail ? t(it.detail) : null}
            on={it === size}
            onTap={() => {
              c.liveSession.setSize(it)
              p.onClose()
            }}
          />
        ))}
      </div>
    </PanelFrame>
  )
}

/** The channel's versions (other copies, often on another server, or in other qualities). */
export function LiveVersionsPanel(p: { big: boolean; onClose: () => void }): JSX.Element {
  const c = useContainer()
  const session = c.liveSession
  const versions = useFlow(session.state.versions)
  const version = useFlow(session.state.version)
  const audio = useFlow(session.state.audio)
  const [choices, setChoices] = useState<string[]>([])
  useEffect(() => {
    let on = true
    void c.live.spoken().then((l) => { if (on) setChoices(l) })
    return () => { on = false }
  }, [c])
  return (
    <PanelFrame big={p.big} title={t('version')} onClose={p.onClose} testId="phone-versions">
      <div className={p.big ? css.list : undefined}>
        {versions.map((v, i) => (
          <Line
            key={i + '/' + v.label}
            big={p.big}
            label={v.label}
            detail={languageNames(v) || null}
            on={v.copy.id === version?.copy.id}
            testId="option-version"
            onTap={() => {
              session.chooseVersion(v)
              p.onClose()
            }}
          />
        ))}
        {audio.length < 2 && version !== null ? <Section big={p.big} title={t('version_language')} /> : null}
        {audio.length < 2 && version !== null
          ? choices.map((l) => <Line key={l} big={p.big} label={languageOnly(l)} on={version.fact.spoken === l} testId="option-spoken" onTap={() => session.setSpoken(l)} />)
          : null}
      </div>
    </PanelFrame>
  )
}

/** The TV guide as a page of the Live TV tab: nothing plays until a channel or programme is tapped. */
export function GuidePage(): JSX.Element {
  const nav = useNav()
  const c = useContainer()
  const current = useFlow(c.liveSession.state.current)
  return (
    <div className={css.page}>
      <PageBar title={t('tv_guide')} />
      <div className={css.pageFill}>
        <GuideGrid
          playing={current?.family ?? null}
          onChannel={(ch) => Playback.live(ch.main.id)}
          onProgramme={(ch, prog) => {
            const tap = guideTap(ch, prog)
            if (tap === 'watch') Playback.live(ch.main.id)
            else if (tap === 'replay') Playback.liveReplay(ch.main.id, prog.start)
            else nav.open({ kind: 'programme', ch, a: airingOf(ch, prog) })
          }}
        />
      </div>
    </div>
  )
}

/** Every channel as a page of the Live TV tab, with what is on: a tap plays it. */
export function ChannelsPage(): JSX.Element {
  const c = useContainer()
  const current = useFlow(c.liveSession.state.current)
  return (
    <Scroller>
      <PageBar title={t('all_channels')} />
      <ChannelList playing={current?.family ?? null} onChannel={(ch) => Playback.live(ch.main.id)} />
    </Scroller>
  )
}

const NO_MOMENTS: LiveSport.MatchMoment[] = []

/** The sport on the channel that plays, as the TV's player knows it: what there is to open, and what it is called. */
export function useSport(a: LiveActivity) {
  const match = useFlow(a.ui.match)
  const race = useFlow(a.ui.race)
  const tournament = useFlow(a.ui.tournament)
  const cameras = useFlow(a.ui.cameras)
  const all = useFlow(a.ui.moments)
  // Only with a football match on this channel; the other matches are in the list then.
  const moments = match !== null && match.event.sport === Sport.SOCCER && match.event.state !== EventState.PRE ? all : NO_MOMENTS
  const event = useFlow(a.ui.event)
  useFlow(a.session.state.current)
  useFlow(a.session.state.versions)
  useFlow(a.session.state.version)
  const others = a.others()
  const commentary = a.commentary()
  const label = match !== null ? t('match_stats') : race !== null ? t('race_standings') : tournament !== null ? t('tournament_panel') : null
  return { match, race, tournament, cameras, moments, event, others, commentary, label }
}

/** The match, the race or the tournament on this channel. */
export function LiveSportPanel(p: { activity: LiveActivity; big: boolean; onClose: () => void }): JSX.Element | null {
  const c = useContainer()
  const current = useFlow(c.liveSession.state.current)
  const { match, race, tournament, cameras, label } = useSport(p.activity)
  if (label === null) return null
  return (
    <PanelFrame big={p.big} title={label} wide onClose={p.onClose} testId="phone-sport">
      <div className={css.sport}>
        {match !== null ? (
          <MatchBody
            match={match}
            // A goal or a card again, as a short clip; live again when it ends.
            replay={
              current?.archive === true
                ? (mo) => {
                    p.onClose()
                    p.activity.watchClips([new LiveSport.MatchMoment(match, mo, current)])
                  }
                : null
            }
          />
        ) : race !== null ? (
          <RaceBody first={race} drivers={cameras?.drivers ?? []} />
        ) : tournament !== null ? (
          <TournamentBody m={tournament} />
        ) : null}
      </div>
    </PanelFrame>
  )
}

export function LiveCamerasPanel(p: { activity: LiveActivity; big: boolean; onClose: () => void }): JSX.Element | null {
  const c = useContainer()
  const current = useFlow(c.liveSession.state.current)
  const { race, cameras } = useSport(p.activity)
  if (cameras === null) return null
  return (
    <PanelFrame big={p.big} title={t('cameras')} onClose={p.onClose} testId="phone-cameras">
      <div className={css.sport}>
        <CamerasBody
          set={cameras}
          board={race}
          current={current?.family ?? null}
          onPick={(ch) => {
            p.activity.camera(ch)
            p.onClose()
          }}
        />
      </div>
    </PanelFrame>
  )
}

/** Where else the match can be seen: another country, another commentary. Also what a refused channel opens with. */
export function LiveOthersPanel(p: { activity: LiveActivity; big: boolean; onClose: () => void }): JSX.Element {
  const a = p.activity
  const { event, others, commentary } = useSport(a)
  const current = useFlow(a.session.state.current)
  const refused = useFlow(a.session.state.refused)
  const maybe = others.filter((it) => it.guess)
  const line = (v: LiveSport.Version) => (
    <Line
      key={v.channel.family}
      big={p.big}
      label={v.name}
      detail={otherChannelDetail(v)}
      on={false}
      testId="option-other"
      onTap={() => {
        p.onClose()
        a.session.tune(v.channel, true)
      }}
    />
  )
  const title = others.length === 0 ? (commentary.length > 0 ? t('others_button') : (current?.name ?? '')) : t(event?.event.sport === Sport.F1 ? 'other_channels' : 'others_title')
  return (
    <PanelFrame big={p.big} title={title} onClose={p.onClose} testId="phone-others">
      <div className={p.big ? css.list : undefined}>
        {refused ? <p className={css.refused}>{t('channel_refused')}</p> : null}
        {commentary.map((v) => (
          <Line
            key={'v' + v.copy.id}
            big={p.big}
            label={current?.name ?? ''}
            detail={languageNames(v) + ' · ' + v.label}
            on={false}
            testId="option-commentary"
            onTap={() => {
              p.onClose()
              a.session.chooseVersion(v)
            }}
          />
        ))}
        {others.filter((it) => !it.guess).map(line)}
        {maybe.length > 0 ? <Section big={p.big} title={t('channel_unsure')} /> : null}
        {maybe.map(line)}
        {refused ? (
          <div className={others.length + commentary.length > 0 ? css.again : undefined}>
            <SheetLine icon="Replay" label={t('download_again')} on={false} testId="option-again" onTap={() => a.again()} />
          </div>
        ) : null}
      </div>
    </PanelFrame>
  )
}

/** Goals and cards of the matches on now, to see again as a short clip. */
export function LiveMomentsPanel(p: { activity: LiveActivity; big: boolean; onClose: () => void }): JSX.Element {
  const c = useContainer()
  const moments = useFlow(p.activity.ui.moments)
  const current = useFlow(c.liveSession.state.current)
  const hide = useFlow(Scores.hide)
  const asked = useFlow(Scores.shown)
  const [openMatch, setOpenMatch] = useState<string | null>(null)
  const { here, others } = MomentList.laid(moments, current?.family ?? null)
  const watch = (list: LiveSport.MatchMoment[]) => {
    p.onClose()
    p.activity.watchClips(list)
  }
  const ofMatch = (g: LiveSport.MatchMoment[]) => {
    const e = g[0]!.match.event
    // Hidden until asked for: what happened in it is the spoiler.
    if (!Scores.visible(e, hide, asked)) return <SheetLine icon="Trophy" label={t('scores_show')} detail={t('results_hidden')} onTap={() => Scores.toggle(e)} />
    const missed = MomentList.missed(g)
    return (
      <>
        {missed.length > 0 ? <SheetLine icon="PlayArrow" label={t('moments_missed')} detail={missed.length > 1 ? t('n_moments', missed.length) : null} onTap={() => watch(missed)} testId="moments-missed" /> : null}
        {g.slice().reverse().map((mm) => (
          <SheetLine key={mm.key} icon="Replay" label={momentText(mm.moment)} detail={(mm.moment.home ? e.home : e.away)?.shortName ?? null} onTap={() => watch([mm])} />
        ))}
      </>
    )
  }
  return (
    <PanelFrame big={p.big} title={t('moments')} onClose={p.onClose} testId="phone-moments">
      <div className={css.sport}>
        {here.length > 0 ? (
          <>
            <Section big={p.big} title={matchLine(here[0]!.match.event, Scores.visible(here[0]!.match.event, hide, asked))} />
            {ofMatch(here)}
            {others.length > 0 ? <Section big={p.big} title={t('moments_others')} /> : null}
          </>
        ) : null}
        {others.map((g) => {
          const e = g[0]!.match.event
          return (
            <div key={e.id}>
              <SheetLine
                icon={openMatch === e.id ? 'ExpandMore' : signOf(SportKind.FOOTBALL)}
                label={matchLine(e, Scores.visible(e, hide, asked))}
                detail={[g[0]!.channel.name, e.clock].filter((x) => x.trim() !== '').join(' · ')}
                onTap={() => setOpenMatch(openMatch === e.id ? null : e.id)}
              />
              {openMatch === e.id ? <div className={css.nested}>{ofMatch(g)}</div> : null}
            </div>
          )
        })}
      </div>
    </PanelFrame>
  )
}
