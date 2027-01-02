import { useMemo, useState, type ReactNode } from 'react'
import { Cameras, type CameraOn, type CameraSet, type RaceTeam } from '../core/Cameras'
import { RaceTeam as RaceTeams } from '../core/Cameras'
import type { LiveChannel } from '../data/LiveChannels'
import { Circuits } from '../data/sport/Circuits'
import type { LiveSport } from '../data/sport/LiveSport'
import { EventState, SportKind, type Moment, type SportEvent } from '../data/sport/Model'
import { RaceBoard } from '../data/sport/RaceBoard'
import { SportTile } from '../data/sport/SportTile'
import { type Bout, type Side, Stage } from '../data/sport/Tournament'
import { distinctBy, sortedBy } from '../kit/collections'
import { useLaunched, useProduce } from '../kit/hooks'
import { orNull } from '../kit/scope'
import { substringAfterLast, substringBefore } from '../kit/strings'
import { Playback } from '../player/Playback'
import { dayTime, hm } from '../player/TimelineClock'
import { cameraIcon, cameraTitle, CircuitLine, DriverDot, DriverPhoto, faded, sessionLine, teamColour, voiceTitle } from '../ui/Cameras'
import { useContainer } from '../ui/Components'
import { languageName, sportAiring } from '../ui/LiveHome'
import { DartsPanel } from '../ui/DartsPanel'
import { FightPanel } from '../ui/FightPanel'
import { MatchPanel } from '../ui/MatchStats'
import { behind } from '../ui/RacePanel'
import { stageName, startText } from '../ui/TournamentPanel'
import { plural, t } from '../ui/Texts'
import { useNav } from './nav'
import { Chip, clubsTone, PageBar, PageTone, Scroller, SheetLine, SheetSection, toneOf } from './parts'
import { OnPhone } from './SportPanel'
import css from './Sport.module.css'

/*
 * Everything about a match, a race or a tournament on a phone: what the TV's side panels show (ui/MatchStats,
 * LineUps, RacePanel, Cameras, WeekendPanel, TournamentPanel), from the same data and by the same rules, laid
 * out for a finger. Each is the content alone: a page from the Live TV tab, a panel or a sheet over the player.
 */

const LIVE = (): JSX.Element => <span className={css.live}>{t('live_badge')}</span>

/** A match's, a race's or a tournament's page, from its tile. */
export function SportPage(p: { m: LiveSport.Match }): JSX.Element {
  const { m } = p
  const nav = useNav()
  const e = m.event
  // What is over comes back from catch-up; what is not on yet opens its page.
  const pick = (v: LiveSport.Version) => {
    if (m.over && v.channel.archive) Playback.liveReplay(v.channel.main.id, v.start)
    else if (m.later(v)) nav.open({ kind: 'programme', ch: v.channel, a: sportAiring(v, m), art: null })
    else Playback.live(v.channel.main.id)
  }
  return (
    <Scroller>
      <PageTone colour={e.teams ? clubsTone(e.home, e.away) : toneOf(SportTile.look(SportTile.kindOfEvent(e))[0])} />
      <PageBar title={e.f1 !== null || e.tournament !== null ? '' : e.leagueName} />
      <div className={css.page} data-testid="sport-page">
        {e.tournament !== null ? (
          <TournamentBody m={m} onPick={pick} />
        ) : e.f1 !== null ? (
          <WeekendBody m={m} onPick={pick} />
        ) : (
          <MatchBody match={m} replay={null} watch={<Versions m={m} onPick={pick} />} />
        )}
      </div>
    </Scroller>
  )
}

/** The channels it is on, the viewer's own language first; what is over, from its start. */
function Versions(p: { m: LiveSport.Match; onPick: (v: LiveSport.Version) => void }): JSX.Element {
  const { m } = p
  const list = m.over ? (m.again !== null ? [m.again] : []) : m.versions
  return (
    <>
      {list.map((v) => (
        <SheetLine
          key={v.channel.family}
          icon={m.over ? 'Replay' : 'PlayArrow'}
          label={m.over ? t('watch_from_start') : v.name}
          detail={[m.over ? v.name : null, languageName(v.language)?.replace(/^[()]+|[()]+$/g, '') ?? null, `${hm(v.start)} – ${hm(v.stop)}`].filter((x) => x !== null).join(' · ')}
          onTap={() => p.onPick(v)}
          testId="sport-watch"
        />
      ))}
    </>
  )
}

/* ---------- a match ---------- */

/** The match with its numbers, line-ups and charts; up to date while it is open. [replay]: a goal again. */
export function MatchBody(p: { match: LiveSport.Match; replay: ((moment: Moment) => void) | null; watch?: ReactNode }): JSX.Element {
  return (
    <div data-testid="match-stats">
      <OnPhone watch={p.watch}>
        <MatchPanel match={p.match} replay={p.replay} />
      </OnPhone>
    </div>
  )
}

/* ---------- a race ---------- */

/** A Grand Prix weekend: its channels, the cameras while it is on, the sessions to watch again and those to come, and the standings. */
function WeekendBody(p: { m: LiveSport.Match; onPick: (v: LiveSport.Version) => void }): JSX.Element {
  const c = useContainer()
  const { m } = p
  const [page, setPage] = useState<'weekend' | 'cameras' | 'standings'>('weekend')
  const board = useProduce<RaceBoard | null>(null, () => c.sport.race(), [])
  const cameras = useProduce<CameraSet<LiveChannel> | null>(
    null,
    async () => {
      // Only while it is on: before the start the cameras show nothing, or the last race.
      if (!m.onAir()) return null
      const set = await orNull(() => c.live.cameras(m.best.channel, true, null, m.versions.map((it) => it.channel)))
      return set !== null && (set.drivers.length > 0 || set.extras.length > 0) ? set : null
    },
    [],
  )
  const standings = board !== null && (board.weekend.length > 0 || board.standings !== null)
  const e = m.event
  const ahead = sortedBy((board?.weekend ?? []).filter((it) => it.state === EventState.PRE && it.start > e.start), (it) => it.start)
  const again = m.earlier.filter((it) => it.again !== null)
  return (
    <div data-testid="weekend">
      <RaceHead e={e} />
      {/* The results have a page of their own: who still wants to watch qualifying does not see here who was fastest. */}
      {standings || cameras !== null ? (
        <div className={css.chips}>
          <Chip label={t('race_weekend')} on={page === 'weekend'} onTap={() => setPage('weekend')} />
          {cameras !== null ? <Chip label={t('cameras')} on={page === 'cameras'} onTap={() => setPage('cameras')} /> : null}
          {standings ? <Chip label={t('race_standings')} on={page === 'standings'} onTap={() => setPage('standings')} /> : null}
        </div>
      ) : null}
      {page === 'cameras' && cameras !== null ? (
        <CamerasBody set={cameras} board={board} current={null} onPick={(ch) => Playback.live(ch.main.id)} />
      ) : page === 'standings' && board !== null ? (
        <RaceBody first={board} drivers={cameras?.drivers ?? []} head={false} />
      ) : (
        <>
          <Versions m={m} onPick={p.onPick} />
          {again.length > 0 ? <SheetSection title={t('watch_again')} /> : null}
          {again.map((s) => (
            <SheetLine
              key={s.event.id}
              icon="Replay"
              label={s.event.f1?.name ?? s.event.title}
              detail={`${dayTime(s.event.start)} · ${s.again!.name}`}
              onTap={() => Playback.liveReplay(s.again!.channel.main.id, s.again!.start)}
            />
          ))}
          {ahead.length > 0 ? <SheetSection title={t('tournament_ahead')} /> : null}
          {ahead.map((s) => (
            <div key={s.id} className={css.line}>
              <span className={css.grow}>{s.f1?.name ?? s.title}</span>
              <span className={css.muted}>{dayTime(s.start)}</span>
            </div>
          ))}
        </>
      )}
    </div>
  )
}

function RaceHead(p: { e: SportEvent }): JSX.Element {
  const f1 = p.e.f1
  const circuit = f1 !== null ? Circuits.of(f1.circuit, f1.grandPrix) : null
  return (
    <div className={css.head}>
      <div className={css.grow}>
        <div className={css.league}>
          {p.e.state === EventState.LIVE ? <LIVE /> : null}
          <span>{sessionLine(p.e)}</span>
        </div>
        <h2 className={css.title}>{f1?.grandPrix ?? p.e.title}</h2>
        {f1?.circuit ? <span className={css.muted}>{f1.circuit}</span> : null}
      </div>
      {circuit !== null ? <CircuitLine circuit={circuit} width={54} height={38} line={1.25} /> : null}
    </div>
  )
}

const surname = (name: string): string => substringAfterLast(name, ' ')

/** The podium and the order behind it, what stood out, the weekend's sessions and both championships. */
export function RaceBody(p: { first: RaceBoard; drivers: ReadonlyArray<CameraOn<LiveChannel>>; head?: boolean; /** False: both championships are on a page of their own. */ standings?: boolean }): JSX.Element {
  const c = useContainer()
  const [board, setBoard] = useState(p.first)
  useLaunched(async (s) => {
    for (;;) {
      await s.delay(30_000)
      const fresh = await s.guard(c.sport.race())
      if (fresh.weekend.length > 0) setBoard(fresh)
    }
  }, [])
  // Once a race is over: every gap to the winner, or to the car ahead.
  const [interval, setInterval] = useState(false)
  const teams = new Map<string, RaceTeam | null>()
  p.drivers.forEach((d) => {
    const spot = board.spot(d.camera.driver)
    if (spot !== null) teams.set(spot.name, d.camera.team)
  })
  // The results give the surname alone; the photo is found by the full name.
  const full = (name: string): string => board.spot(name)?.name ?? name
  const colour = (name: string): string => teamColour(teams.get(full(name)) ?? board.team(name))
  const e = board.shown
  const order = e?.f1?.order ?? []
  const timed = order[1] !== undefined && board.interval(order[1].name) !== null
  const said = (name: string): string | null => (interval ? board.interval(name) : null) ?? behind(board.finish(name))
  const { fastest, climber } = board
  const rest = order.slice(order.length >= 3 ? 3 : 0)
  const drivers = board.standings?.drivers ?? []
  const constructors = board.standings?.constructors ?? []
  return (
    <div data-testid="race-stats">
      {p.head !== false && e !== null ? <RaceHead e={e} /> : null}
      {order.length >= 3 ? (
        <div className={css.podium}>
          {/* Second, first, third: as they stand on the steps. */}
          {[1, 0, 2].map((i) => (
            <div key={i} className={css.step}>
              <DriverPhoto url={RaceBoard.photo(full(order[i]!.name), 3)} className={css.photo} />
              <div className={css.block} style={{ height: [64, 48, 36][i], background: `linear-gradient(180deg, ${faded(colour(order[i]!.name), 0.5)}, ${faded(colour(order[i]!.name), 0.08)})` }}>{i + 1}</div>
              <strong>{surname(order[i]!.name)}</strong>
              <span className={css.muted}>{said(order[i]!.name) ?? ''}</span>
            </div>
          ))}
        </div>
      ) : null}
      {fastest !== null || climber !== null ? (
        <div className={css.highlights}>
          {fastest !== null ? <Highlight what={t('race_fastest')} who={full(fastest.name)} said={fastest.lap ?? ''} team={colour(fastest.name)} /> : null}
          {climber !== null ? <Highlight what={t('race_climber')} who={full(climber[0].name)} said={'+' + climber[1]} team={colour(climber[0].name)} /> : null}
        </div>
      ) : null}
      {rest.length > 0 ? <SheetSection title={t(e?.state === EventState.LIVE ? 'race_order' : 'race_result')} /> : null}
      {timed ? (
        <div className={css.chips}>
          <Chip label={t('race_to_leader')} on={!interval} onTap={() => setInterval(false)} />
          <Chip label={t('race_interval')} on={interval} onTap={() => setInterval(true)} />
        </div>
      ) : null}
      {rest.map((d) => (
        <Place key={d.name} place={d.position} name={full(d.name)} team={colour(d.name)} driver said={said(d.name)} />
      ))}
      {board.weekend.length > 1 ? <SheetSection title={t('race_weekend')} /> : null}
      {board.weekend.length > 1
        ? sortedBy(board.weekend, (it) => it.start).map((s) => {
            const winner = s.state === EventState.DONE ? (s.f1?.order[0] ?? null) : null
            return (
              <div key={s.id} className={css.line}>
                <span className={css.grow}>{s.f1?.name ?? s.title}</span>
                <span className={winner !== null ? undefined : css.muted}>{winner !== null ? winner.shortName : s.state === EventState.LIVE ? t('live_badge') : dayTime(s.start)}</span>
              </div>
            )
          })
        : null}
      {p.standings !== false ? (
        <>
          {drivers.length > 0 ? <SheetSection title={t('championship_drivers')} /> : null}
          <DriverTable board={board} colour={colour} />
          {constructors.length > 0 ? <SheetSection title={t('championship_teams')} /> : null}
          <TeamTable board={board} />
        </>
      ) : null}
      <p className={css.source}>{t('stats_source') + (board.fastest !== null ? ' · f1api.dev' : '')}</p>
    </div>
  )
}

/** The championship of the drivers; [colour]: that of a driver's team. */
export function DriverTable(p: { board: RaceBoard; colour?: (name: string) => string }): JSX.Element {
  const { board } = p
  const list = board.standings?.drivers ?? []
  return (
    <>
      {list.map((d) => {
        const wins = board.wins(d.name)
        return <Place key={d.name} place={d.rank} name={d.name} team={p.colour?.(d.name) ?? teamColour(board.team(d.name))} driver said={wins > 0 ? plural('n_wins', wins) : null} points={d.points} top={list[0]!.points} />
      })}
    </>
  )
}

/** The championship of the teams. */
export function TeamTable(p: { board: RaceBoard }): JSX.Element {
  const list = p.board.standings?.constructors ?? []
  return (
    <>
      {list.map((d) => (
        <Place key={d.name} place={d.rank} name={d.name} team={teamColour(RaceTeams.of(d.name))} points={d.points} top={list[0]!.points} />
      ))}
    </>
  )
}

function Highlight(p: { what: string; who: string; said: string; team: string }): JSX.Element {
  return (
    <div className={css.highlight}>
      <span className={css.muted}>{p.what}</span>
      <span className={css.who}>
        <DriverDot name={p.who} team={p.team} className={css.dot} />
        <strong className={css.grow}>{surname(p.who)}</strong>
        <span>{p.said}</span>
      </span>
    </div>
  )
}

/** A line of a table: the place, who, what is said of them, and the points with a bar against the leader's. */
function Place(p: { place: number; name: string; team: string; driver?: boolean; said?: string | null; points?: number; top?: number }): JSX.Element {
  return (
    <div className={css.line}>
      <span className={css.rank}>{p.place}</span>
      {p.driver ? <DriverDot name={p.name} team={p.team} className={css.dot} /> : <span className={css.teamDot} style={{ background: p.team }} />}
      <span className={css.grow}>{p.name}</span>
      {p.said ? <span className={css.muted}>{p.said}</span> : null}
      {p.points !== undefined ? (
        <>
          <span className={css.track}>
            <span style={{ width: (p.top ? Math.min(p.points / p.top, 1) : 0) * 100 + '%', background: p.team }} />
          </span>
          <strong className={css.points}>{p.points}</strong>
        </>
      ) : null}
    </div>
  )
}

/** The cameras of a race: other commentary, the map and the times, and the drivers in the order they drive in. */
export function CamerasBody(p: { set: CameraSet<LiveChannel>; board: RaceBoard | null; current: string | null; onPick: (ch: LiveChannel) => void }): JSX.Element {
  const { set, board, current } = p
  // Settled when it opens: a line that moves under the finger is tapped by mistake.
  const families = set.drivers.map((it) => it.channel.family).join()
  const grid = useMemo(
    () => (board !== null ? board.grid(set.drivers) : set.drivers.map((it): [CameraOn<LiveChannel>, null] => [it, null])),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [families, board !== null],
  )
  const running = board !== null && board.running
  return (
    <div data-testid="cameras">
      {set.feeds.length > 1 ? <SheetSection title={t('camera_feeds')} /> : null}
      {set.feeds.map((ch) => {
        const voice = Cameras.voice(ch.name)
        return (
          <SheetLine
            key={ch.family}
            icon="LiveTv"
            label={voice !== null ? voiceTitle(voice) : set.feeds.length > 1 ? ch.name : t('camera_broadcast')}
            detail={voice !== null ? substringBefore(ch.name, ' · ') : set.feeds.length > 1 ? null : ch.name}
            on={ch.family === current ? true : null}
            onTap={() => p.onPick(ch)}
          />
        )
      })}
      {set.extras.map((x) => (
        <SheetLine key={x.channel.family} icon={cameraIcon(x.camera.kind)} label={cameraTitle(x.camera)} on={x.channel.family === current ? true : null} onTap={() => p.onPick(x.channel)} />
      ))}
      {grid.length > 0 ? <SheetSection title={t('camera_drivers')} /> : null}
      <div className={css.grid}>
        {grid.map(([d, spot]) => {
          const team = teamColour(d.camera.team)
          return (
            <button key={d.channel.family} className={css.driver + (d.channel.family === current ? ' ' + css.driverOn : '')} onClick={() => p.onPick(d.channel)}>
              <span className={css.glow} style={{ background: `linear-gradient(90deg, ${faded(team, 0)}, ${team})` }} />
              <DriverPhoto url={spot?.photo ?? null} className={css.driverPhoto} />
              <span className={css.muted}>{(running ? spot?.position : spot?.rank) ?? ''}</span>
              <strong>{d.camera.code}</strong>
              <span className={css.driverName}>{d.camera.driver}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

/* ---------- a tournament, a fight night ---------- */

/** A day of a Grand Slam has some sixty matches: the ones after these say little. */
const MOST = 32

/**
 * The channels it is on ([onPick]; the player leaves them out), what is played now and next, the averages and the
 * rounds. What is over stays hidden until it is asked for, as you may still want to watch it.
 */
export function TournamentBody(p: { m: LiveSport.Match; onPick?: (v: LiveSport.Version) => void }): JSX.Element | null {
  const c = useContainer()
  const [match, setMatch] = useState(p.m)
  const [shown, setShown] = useState(false)
  useLaunched(
    async (s) => {
      let cur = p.m
      for (;;) {
        await s.delay(60_000)
        cur = await s.guard(c.sport.fresh(cur))
        setMatch(cur)
      }
    },
    [p.m.event.id],
  )
  const e = match.event
  const tour = e.tournament
  if (tour === null) return null
  const now = Date.now()
  const session = tour.sessions.find((it) => it.start === e.start) ?? tour.session(now)
  const watch = p.onPick ? <Versions m={match} onPick={p.onPick} /> : null
  if (tour.kind === SportKind.DARTS || tour.kind === SportKind.FIGHTING)
    return (
      <div data-testid="tournament">
        <OnPhone watch={watch}>
          {tour.kind === SportKind.DARTS ? <DartsPanel match={match} tour={tour} session={session} channels={false} /> : <FightPanel match={match} tour={tour} session={session} channels={false} />}
        </OnPhone>
      </div>
    )
  const played = session?.bouts ?? []
  const main = played[played.length - 1]
  const place = (b: Bout) => (b.state === EventState.LIVE ? 0 : b.state === EventState.PRE ? 1 : 2)
  const bouts = sortedBy(played, place).slice(0, MOST)
  const mixed = distinctBy(bouts, (it) => it.stage.ordinal + '/' + it.round).length > 1
  const ahead: Bout[] = []
  tour.sessions.filter((it) => it.start > (session?.start ?? now)).forEach((it) => ahead.push(...it.bouts.filter((b) => b.sides.length === 2)))
  const averages = shown ? tour.averages.slice(0, 10) : []
  return (
    <div data-testid="tournament">
      <div className={css.league}>
        {e.state === EventState.LIVE ? <LIVE /> : null}
        <span>{[main !== undefined ? stageName(main) : null, dayTime(e.start)].filter((x) => x !== null).join(' · ')}</span>
      </div>
      <h2 className={css.title}>{tour.name}</h2>
      {tour.place !== null ? <span className={css.muted}>{tour.place}</span> : null}
      {watch}
      {tour.known ? <SheetLine icon="Trophy" label={t('results_show')} detail={shown ? undefined : t('results_hidden')} on={shown} onTap={() => setShown(!shown)} testId="sport-results" /> : null}
      {bouts.length > 0 ? <SheetSection title={t('tournament_session')} /> : null}
      {bouts.map((b) => {
        const about = [b.group ?? (mixed && b.stage !== Stage.CARD ? stageName(b) : null), b.court].filter((x) => x !== null)
        const time = b.state === EventState.LIVE ? null : b.state === EventState.DONE ? t('race_done') : b.start !== session?.start ? hm(b.start) : null
        return <BoutCard key={b.id} b={b} shown={shown} about={about.join(' · ')} time={time} />
      })}
      {ahead.length > 0 ? <SheetSection title={t('tournament_ahead')} /> : null}
      {ahead.slice(0, 8).map((b) => (
        <div key={b.id} className={css.line}>
          <span className={css.grow}>{b.sides.map((it) => it.last).join(' – ')}</span>
          <span className={css.muted}>{startText(tour, b)}</span>
        </div>
      ))}
      {averages.length > 0 ? <SheetSection title={t('tournament_averages')} /> : null}
      {averages.map((a, i) => (
        <div key={a.name} className={css.line}>
          <span className={css.rank}>{i + 1}</span>
          <span className={css.grow}>{a.name}</span>
          <strong className={css.points}>{a.average.toFixed(1)}</strong>
        </div>
      ))}
      {/* The latest round first: who is still in it. */}
      {shown
        ? tour.rounds.slice().reverse().map(([[stage, round], all]) => {
            const done = all.filter((b) => b.state === EventState.DONE && !played.some((it) => it.id === b.id) && b.sides.length === 2)
            if (done.length === 0) return null
            return (
              <div key={stage.ordinal + '/' + round}>
                <SheetSection title={stageName(stage, round)} />
                {done.slice(0, MOST).map((b) => (
                  <BoutCard key={b.id} b={b} shown about={[b.group, b.court].filter((x) => x !== null).join(' · ')} time={null} />
                ))}
              </div>
            )
          })
        : null}
      {tour.known ? <p className={css.source}>{t('tournament_source', tour.credit ?? 'ESPN')}</p> : null}
    </div>
  )
}

/** One match: both players under each other with their sets, and the legs or games of each set. */
function BoutCard(p: { b: Bout; shown: boolean; about: string; time: string | null }): JSX.Element {
  const { b } = p
  const result = p.shown && b.state !== EventState.PRE
  return (
    <div className={css.bout}>
      {b.state === EventState.LIVE || p.about !== '' || p.time !== null ? (
        <div className={css.about}>
          {b.state === EventState.LIVE ? <LIVE /> : null}
          <span className={css.grow}>{p.about}</span>
          <span>{p.time ?? ''}</span>
        </div>
      ) : null}
      <SideLine s={b.one} other={b.two} result={result} />
      <SideLine s={b.two} other={b.one} result={result} />
    </div>
  )
}

function SideLine(p: { s: Side | null; other: Side | null; result: boolean }): JSX.Element {
  const { s, other, result } = p
  const lost = s === null || (result && other?.winner === true)
  return (
    <div className={css.side + (lost ? ' ' + css.muted : '')}>
      {s !== null && s.flag !== null ? <img className={css.flag} src={s.flag} alt={s.country ?? ''} /> : null}
      <span className={css.grow} style={{ fontWeight: result && s?.winner ? 700 : undefined }}>{s?.name ?? '–'}</span>
      {s !== null && s.record !== null ? <span className={css.muted}>{s.record}</span> : null}
      {result && s !== null ? (
        <>
          {s.average !== null ? <span className={css.muted}>{s.average.toFixed(1)}</span> : null}
          {s.parts.map((n, i) => (
            <span key={i} className={css.part} style={{ opacity: n > (other?.parts[i] ?? 0) ? 1 : 0.55 }}>{n}{(s.tiebreaks[i] ?? null) !== null ? <sup className={css.tiebreak}>{s.tiebreaks[i]}</sup> : null}</span>
          ))}
          {s.score !== null ? <strong className={css.part}>{s.score}</strong> : null}
        </>
      ) : null}
    </div>
  )
}

