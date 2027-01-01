/**
 * Benches of the Live TV page and the programme page, with the demo provider's channels and guide:
 *
 *   #bench/live-home                     the page as the Live TV tab shows it
 *   #bench/live-home?darts=pre           with an evening of darts today (darts=live: on now; &phone=1: the phone's page)
 *   #bench/live-home?player=1            OK really opens the live player (otherwise the call is only written down)
 *   #bench/live-home?previews=0          with Settings › previews off: no picture plays, stills only
 *   #bench/programme?channel=2003&at=now the page of a programme (at: now, next, past)
 *
 * Without player=1 the starters of Playback (live, liveReplay, title) only write what they were asked in
 * the corner and in `window.__liveCalls`, so a test can check the call without depending on the player.
 */
import { type ReactNode, useEffect, useState } from 'react'
import type { AppContainer } from '../App'
import type { Airing } from '../data/db/Entities'
import type { LiveChannel } from '../data/LiveChannels'
import { LiveSport } from '../data/sport/LiveSport'
import { EventState, Sport, SportEvent, SportKind } from '../data/sport/Model'
import { Bout, Session, Side, Stage, Tournament } from '../data/sport/Tournament'
import { useFocusRequester } from '../kit/focus/react'
import { Playback } from '../player/Playback'
import type { Benches } from '../workbench'
import { LiveTvScreen } from './LiveHome'
import { phoneFrame } from './phoneFrame'
import { ProgrammePage } from './ProgrammePage'

const FRAME = { position: 'absolute', left: 0, top: 0, width: '100%', height: '100%', background: 'var(--ink-bg)' } as const

type Calls = string[]
const w = window as unknown as { __liveCalls?: Calls; __liveDeep?: boolean }

const say = (what: string) => {
  ;(w.__liveCalls ??= []).push(what)
  const el = document.querySelector('[data-bench-log]')
  if (el) el.textContent = what
}

/** The starters write down what they were asked instead of opening a player. */
function spyOnPlayback(): void {
  Playback.live = (channelId: number | null = null, panel: string | null = null) => say('live ' + String(channelId) + (panel ? ' ' + panel : ''))
  Playback.liveReplay = (channelId: number, start: number) => say('replay ' + channelId + ' ' + start)
  Playback.title = (key: string) => say('title ' + key)
}

function Log(): JSX.Element {
  return <div data-bench-log="" style={{ position: 'absolute', right: 16, bottom: 8, color: '#C4C8E6', font: '20px monospace', zIndex: 10 }} />
}

function LiveBench(): JSX.Element {
  const focus = useFocusRequester()
  const [deep, setDeep] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => focus.requestFocus(), 100)
    return () => clearTimeout(t)
  }, [focus])
  w.__liveDeep = deep
  return (
    <div style={FRAME} data-deep={deep ? 'true' : 'false'} data-testid="live-bench">
      <LiveTvScreen focus={focus} active onDeep={setDeep} />
      <Log />
    </div>
  )
}

/** A programme of [channelId]: on now, the next one, or one that is over. */
async function pick(c: AppContainer, channelId: number, at: string): Promise<[LiveChannel, Airing] | null> {
  const snap = await c.live.snapshot()
  const ch = snap.of(channelId) ?? snap.all[0]
  if (!ch) return null
  const now = Date.now()
  const list = await c.db.channels().airings(now - 86_400_000, now + 86_400_000, 0, 0, 50_000)
  const mine = list.filter((it) => it.family === ch.family)
  const found =
    at === 'past' ? mine.filter((it) => it.stop <= now && it.start > now - 86_400_000).pop()
    : at === 'next' ? mine.find((it) => it.start > now)
    : mine.find((it) => it.start <= now && it.stop > now)
  return found ? [ch, found] : null
}

function ProgrammeBench(p: { ch: LiveChannel; a: Airing }): JSX.Element {
  const [open, setOpen] = useState(true)
  return (
    <div style={FRAME}>
      {open ? (
        <ProgrammePage
          ch={p.ch}
          airing={p.a}
          onDone={() => {
            say('done')
            setOpen(false)
          }}
          onWatch={(och) => say('watch ' + och.main.id)}
          onReplay={(och, oa) => say('replay ' + och.main.id + ' ' + oa.start)}
        />
      ) : null}
      <Log />
    </div>
  )
}

/**
 * The demo provider's guide (/xmltv.php), loaded once: the app loads it in the background after the
 * catalog, which a bench does not wait for. Not the free guide: that one comes from the internet.
 */
async function withGuide(c: AppContainer): Promise<void> {
  if ((await c.db.channels().onNow(Date.now())).length > 0) return
  await c.epg.fillAll(false)
  c.live.invalidate()
}

/** An evening of the World Darts Championship today, with the picture the Dutch guide has of it. */
async function dartsTonight(c: AppContainer, live: boolean): Promise<void> {
  const chs = (await c.live.snapshot()).all
  const start = Date.now() + (live ? -1 : 1) * 3_600_000
  const end = start + 4 * 3_600_000
  const state = live ? EventState.LIVE : EventState.PRE
  const bout = new Bout('b', Stage.ROUND, 3, start, state, new Side('Michael Smith', 'M. Smith', null, null, null, null, live ? 2 : null), new Side('Stephen Bunting', 'S. Bunting', null, null, null, null, live ? 1 : null))
  const t = new Tournament('pdc', 'World Darts Championship', SportKind.DARTS, null, [], [new Session(start, end, [bout])])
  const image = 'https://staticqbr-prod-nl.gnp.cloud.ziggogo.tv/image-service/ImagesEPG/EventImages/p34646865_b_v8_ac.jpg?supportsTransparency=false'
  const m = new LiveSport.Match(new SportEvent('pdc', Sport.TOURNAMENT, 'pdc', t.name, start, end, state, '', null, null, null, t), chs.slice(0, 2).map((ch) => new LiveSport.Version(ch, 'nl', start, end, false, false, end, image)))
  c.sport.today = async () => [m]
}

/** The phone's own Live TV page (`?phone=1`, in the phone's build). */
async function onPhone(c: AppContainer): Promise<ReactNode> {
  if (__PLATFORM__ !== 'phone') return null
  const { LiveTab } = await import('../phone/Live')
  return phoneFrame(c, <LiveTab toTop={0} />)
}

export const benches: Benches = {
  'live-home': async (params, c) => {
    // For looking into the data from a test or the console.
    ;(window as unknown as { __liveContainer?: AppContainer }).__liveContainer = c
    await withGuide(c)
    if (params.get('darts') !== null) await dartsTonight(c, params.get('darts') === 'live')
    if (params.get('player') !== '1') spyOnPlayback()
    const previews = params.get('previews')
    if (previews === '0' || previews === '1') await c.prefs.setPreviews(previews === '1', c.prefs.previews.value[1])
    w.__liveCalls = []
    if (params.get('phone') === '1') return onPhone(c)
    return <LiveBench />
  },
  programme: async (params, c) => {
    await withGuide(c)
    spyOnPlayback()
    w.__liveCalls = []
    const found = await pick(c, Number(params.get('channel') ?? '2003'), params.get('at') ?? 'now')
    if (!found) return <div style={{ color: 'white' }}>No programme found</div>
    return <ProgrammeBench ch={found[0]} a={found[1]} />
  },
}
