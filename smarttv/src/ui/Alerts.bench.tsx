/**
 * Benches of Alerts.tsx, Notifications.tsx, MatchStats.tsx and Moments.tsx with real data: the demo provider's
 * channels, and ESPN-shaped matches (the recorded answers of data/sport/fixtures). The sport data is the
 * bench's own, so nothing here calls ESPN. What a bench does is written to `window.__alerts`, for the browser test.
 *
 *     #bench/match-panel     the match panel (?replay=0: without the list of moments)
 *     #bench/moments         the Watch again panel
 *     #bench/notifications   the list of notifications, opened from a button
 *     #bench/alert-toast     keys 0 to 9 send an alert of each kind (9: an evening of darts; 8 and 0: as a small line); OK and Back as a screen sends them
 *     #bench/alert-panel     the bell of a match (?race=1: a race), its panel, and key 8: a goal as a small line
 *     #bench/reminder-card   a reminder that is due
 *     #bench/replay-card     a replay being fetched (key f: it failed)
 *     #bench/side-panel      the frame itself, with a few lines
 */
import { useEffect, useState, type ReactNode } from 'react'
import type { AppContainer } from '../App'
import type { LiveChannel } from '../data/LiveChannels'
import { Due } from '../data/Reminders'
import { DartsParser } from '../data/sport/DartsParser'
import quarters from '../data/sport/fixtures/quarters.txt?raw'
import { EspnParser } from '../data/sport/EspnParser'
import { fixture } from '../data/sport/Fixtures'
import { LiveSport } from '../data/sport/LiveSport'
import { MatchAlerts } from '../data/sport/MatchAlerts'
import { Driver, EventState, F1Session, Moment, MomentKind, SessionKind, Sport, SportEvent, Team, type MatchStats } from '../data/sport/Model'
import { Activity, startActivity } from '../kit/activity'
import type { FocusRequester } from '../kit/focus/engine'
import { useFocusRequester } from '../kit/focus/react'
import type { KeyEvent } from '../kit/keys'
import { Key } from '../kit/keys'
import { Replays } from '../player/Replays'
import type { Benches } from '../workbench'
import { fontSize } from '../kit/text'
import { AlertPanelHost } from './AlertPanel'
import { AlertBell, alertKey, AlertToast, AlertOnScreen, ReminderCard, ReplayCard, reminderKey } from './Alerts'
import { ChoiceRow, LocalContainer, MainButton } from './Components'
import { MatchPanel } from './MatchStats'
import { MomentsPanel } from './Moments'
import { NotificationsPanel, panelHeading, panelNote, SidePanel } from './Notifications'

declare global {
  interface Window {
    __alerts?: { log: string[]; [k: string]: unknown }
  }
}

const log = (line: string): void => {
  const a = window.__alerts ?? (window.__alerts = { log: [] })
  a.log.push(line)
}

const NOW = Date.now()
/** During the quarter-finals of the recorded darts page. */
const EVENING = Date.parse('2027-01-01T15:50:00Z')

// ESPN's own crest pictures, as the real data has them.
const crest = (id: string): string => 'https://a.espncdn.com/i/teamlogos/soccer/500/' + id + '.png'
const team = (id: string, name: string, short: string, score: number | null, color: string | null = null, second: string | null = null): Team =>
  new Team(id, name, name, short, [], crest(id), score, color, second)

/** Two live matches, the first with goals and cards that can be watched again (ESPN's wallclock as [Moment.at]). */
function matches(): SportEvent[] {
  const moments = [
    new Moment(MomentKind.GOAL, "23'", 'Bukayo Saka', true, NOW - 38 * 60_000),
    new Moment(MomentKind.YELLOW, "41'", 'Aurélien Tchouaméni', false, NOW - 20 * 60_000),
    new Moment(MomentKind.GOAL, "52'", 'Vinícius Júnior', false, NOW - 9 * 60_000, true),
    new Moment(MomentKind.RED, "58'", 'Declan Rice', true, NOW - 3 * 60_000),
  ]
  const a = new SportEvent('arsenal-real', Sport.SOCCER, 'uefa.champions', 'UEFA Champions League', NOW - 70 * 60_000, NOW + 40 * 60_000, EventState.LIVE, "61'",
    team('359', 'Arsenal', 'ARS', 1, 'e20520', '132257'), team('86', 'Real Madrid', 'RMA', 1, 'ffffff', 'fcbf00'), null, null, moments)
  const b = new SportEvent('az-heracles', Sport.SOCCER, 'ned.1', 'Eredivisie', NOW - 50 * 60_000, NOW + 60 * 60_000, EventState.LIVE, "44'",
    team('1', 'AZ Alkmaar', 'AZ', 2), team('2', 'Heracles Almelo', 'HER', 0), null, null,
    [new Moment(MomentKind.GOAL, "12'", 'Pavlidis', true, NOW - 31 * 60_000), new Moment(MomentKind.GOAL, "30'", 'Parrott', true, NOW - 14 * 60_000, true)])
  return [a, b]
}

/** The numbers of the first match: the answer ESPN gave for Arsenal against Real Madrid. */
function stats(): MatchStats {
  const s = EspnParser.summary(fixture('summary-arsenal-real.json'))!
  return Object.assign(Object.create(Object.getPrototypeOf(s)), s, { moments: matches()[0].moments })
}

async function channels(c: AppContainer): Promise<LiveChannel[]> {
  const all = (await c.live.snapshot()).all
  const archive = all.filter((it) => it.archive)
  return archive.length > 0 ? archive : all
}

/** A container whose sport part answers from the bench: the bench does not call ESPN. */
function withSport(c: AppContainer, ms: LiveSport.Match[]): AppContainer {
  const fake = Object.create(c) as AppContainer
  Object.defineProperty(fake, 'sport', {
    value: { fresh: async (m: LiveSport.Match) => ms.find((it) => it.event.id === m.event.id) ?? m, stats: async () => stats(), faces: async () => new Map(), tables: async () => [] },
  })
  return fake
}

function liveMatches(chs: LiveChannel[]): LiveSport.Match[] {
  return matches().map((e, i) => new LiveSport.Match(e, [new LiveSport.Version(chs[i % chs.length], null, e.start, e.end)]))
}

/** Where the panels sit in the live player: on the right, in the middle of the height. */
function Right(p: { children: ReactNode }): JSX.Element {
  return <div style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, display: 'flex', justifyContent: 'flex-end', alignItems: 'center' }}>{p.children}</div>
}

function MatchBench(p: { m: LiveSport.Match; replay: boolean; c: AppContainer; all: LiveSport.Match[] }): JSX.Element {
  return (
    <LocalContainer.Provider value={withSport(p.c, p.all)}>
      <Right>
        <MatchPanel match={p.m} replay={p.replay ? (mo) => log('replay ' + mo.minute + ' ' + mo.player) : null} />
      </Right>
    </LocalContainer.Provider>
  )
}

function MomentsBench(p: { all: LiveSport.Match[]; chs: LiveChannel[]; empty: boolean }): JSX.Element {
  const [queued, setQueued] = useState<Set<string>>(new Set())
  const moments = p.empty ? [] : p.all.reduce<LiveSport.MatchMoment[]>((acc, m, i) => acc.concat(m.event.moments.map((it) => new LiveSport.MatchMoment(m, it, p.chs[i % p.chs.length]))), [])
  return (
    <Right>
      <MomentsPanel
        moments={moments}
        current={p.chs[1 % p.chs.length].family}
        queued={queued}
        breakLabel="At half time"
        onWatch={(list) => log('watch ' + list.map((mm) => mm.key).join(', '))}
        onLater={(mm) => {
          log('later ' + mm.key)
          setQueued((q) => {
            const n = new Set(q)
            if (n.has(mm.key)) n.delete(mm.key)
            else n.add(mm.key)
            return n
          })
        }}
      />
    </Right>
  )
}

/** The page under a panel: one button that opens it, and takes the remote back when it closes. */
function Behind(p: { label: string; panel: (close: () => void) => ReactNode }): JSX.Element {
  const [open, setOpen] = useState(false)
  const button = useFocusRequester()
  useEffect(() => {
    button.requestFocus()
  }, [button])
  const close = () => {
    setOpen(false)
    setTimeout(() => button.requestFocus(), 60)
  }
  return (
    <>
      <div style={{ position: 'absolute', left: 120, top: 120 }}>
        <MainButton text={p.label} onClick={() => setOpen(true)} focus={{ requester: button }} />
      </div>
      {open ? p.panel(close) : null}
    </>
  )
}

async function addNotices(c: AppContainer, chs: LiveChannel[]): Promise<void> {
  const ms = matches()
  const goal = ms[0].moments[0]
  await c.notices.add('⚽ Goal ARS · 23\' Bukayo Saka', 'ARS 1 – 0 RMA · ' + chs[0].name, chs[0].family, ms[0].id, MatchAlerts.momentKey(goal))
  await c.notices.add('Half time', 'ARS 1 – 1 RMA', chs[0].family)
  await c.notices.add('Kick-off · AZ Alkmaar - Heracles Almelo', 'Eredivisie · ' + chs[1 % chs.length].name, chs[1 % chs.length].family)
  await c.notices.add('Starts at 20:45', chs[2 % chs.length].name + ' · 20:45', null)
}

async function switchOn(c: AppContainer, chs: LiveChannel[]): Promise<void> {
  const ms = matches()
  await c.alerts.toggle(MatchAlerts.key(ms[0]), ms[0].end, ms[0], 'Arsenal - Real Madrid · ' + chs[0].name + ' · 21:00')
  await c.alerts.toggle(MatchAlerts.key(ms[1]), ms[1].end, ms[1], 'AZ - Heracles · ' + chs[1 % chs.length].name + ' · 20:00')
  // A reminder, as "Remind me" on a programme's page makes it.
  await c.liveLibrary.toggleReminder({ family: chs[2 % chs.length].family, start: NOW + 3_600_000, title: 'Studio Sport', channelName: chs[2 % chs.length].name } as never)
}

/** The workbench opens its own (empty) activity once a bench has returned: ours has to come after it, to be in front. */
const later = (fn: () => void): void => {
  setTimeout(fn, 100)
}

/** The page the alert cards lie over: keys as a screen passes them on, 0 to 9 send an alert of each kind. */
class ToastActivity extends Activity<{ c: AppContainer; chs: LiveChannel[]; top: boolean; bell?: SportEvent }> {
  override onCreate(): void {
    this.setContent(() => <ToastScreen c={this.intent.c} top={this.intent.top} bell={this.intent.bell} />)
  }

  override dispatchKeyEvent(e: KeyEvent): boolean {
    if (e.action === 'down' && e.key.length === 1 && e.key >= '0' && e.key <= '9') {
      // With ?soon=1 every key sends the reminder before the start.
      this.send(location.hash.includes('soon=1') ? 11 : Number(e.key) || 10)
      return true
    }
    if (e.key === Key.PROG_RED) return true
    if (alertKey(e)) {
      log('alertKey ' + e.key + ' ' + e.action)
      return true
    }
    if (reminderKey(this.intent.c, e, (ch) => log('watch ' + ch.name))) return true
    return super.dispatchKeyEvent(e)
  }

  private send(n: number): void {
    const c = this.intent.c
    const chs = this.intent.chs
    const ev = matches()[0]
    const ch = chs[0]
    const goal = ev.moments[0]
    const red = ev.moments[3]
    const f1 = race()
    const Change = MatchAlerts.Change
    const alerts: MatchAlerts.Alert[] = [
      new MatchAlerts.Alert(ev.copy({ clock: "1'", home: team('359', 'Arsenal', 'ARS', 0, 'e20520', '132257'), away: team('86', 'Real Madrid', 'RMA', 0, 'ffffff', 'fcbf00') }), Change.KickOff, ch, true),
      new MatchAlerts.Alert(ev, new Change.Scored(goal), ch, true),
      new MatchAlerts.Alert(ev, new Change.SentOff(red), ch, true),
      new MatchAlerts.Alert(ev, Change.HalfTime, ch, true),
      new MatchAlerts.Alert(ev, Change.FullTime, ch, true),
      new MatchAlerts.Alert(f1, new Change.Finished(new Driver(1, 'Max Verstappen', 'VER', null)), ch, true),
      // The guide names only the league: the channel is a guess, so nothing to open.
      new MatchAlerts.Alert(ev, new Change.Scored(goal), ch, false),
      new MatchAlerts.Alert(ev, new Change.Scored(goal), ch, true, 'LINE', false),
      new MatchAlerts.Alert(darts(), Change.KickOff, ch, true),
      new MatchAlerts.Alert(f1, new Change.Finished(new Driver(1, 'Max Verstappen', 'VER', null)), ch, true, 'LINE'),
      new MatchAlerts.Alert(ev.copy({ state: EventState.PRE, clock: '', home: team('359', 'Arsenal', 'ARS', null, 'e20520', '132257'), away: team('86', 'Real Madrid', 'RMA', null, 'ffffff', 'fcbf00') }), Change.Soon, ch, true),
    ]
    ;(c.alerts as unknown as { _alerts: { emit(a: MatchAlerts.Alert): void } })._alerts.emit(alerts[n - 1])
  }
}

const darts = (): SportEvent => DartsParser.worlds(2027, quarters, EVENING, EVENING - 5 * 60_000)!.event(EVENING)!

const race = (): SportEvent =>
  new SportEvent('f1', Sport.F1, 'f1', 'Formula 1', NOW, NOW, EventState.DONE, '', null, null, new F1Session('Abu Dhabi Grand Prix', SessionKind.RACE, NOW, 'Race', null, []))

function ToastScreen(p: { c: AppContainer; top: boolean; bell?: SportEvent }): JSX.Element {
  return (
    <LocalContainer.Provider value={p.c}>
      <div className="text-bodyLarge" style={{ position: 'absolute', left: 120, top: 120, color: '#C4C8E6', ...fontSize(14) }}>
        Keys 0-9 send an alert. OK opens it, Back puts it away.
        <div data-testid="behind" />
      </div>
      {p.bell ? (
        <div style={{ position: 'absolute', left: 120, top: 200 }}>
          <AlertBell key_={MatchAlerts.key(p.bell)} until={NOW + 7_200_000} event={p.bell} labelled name={p.bell.title + ' · Ziggo Sport · 21:00'} />
        </div>
      ) : null}
      {p.bell ? <AlertPanelHost /> : null}
      <AlertToast top={p.top} />
      <ReminderCard top={p.top} />
      <ReplayCard top={p.top} />
    </LocalContainer.Provider>
  )
}

export const benches: Benches = {
  'match-panel': async (params, c) => {
    const chs = await channels(c)
    const all = liveMatches(chs)
    return <MatchBench m={all[0]} replay={params.get('replay') !== '0'} c={c} all={all} />
  },

  moments: async (params, c) => {
    const chs = await channels(c)
    return <MomentsBench all={liveMatches(chs)} chs={chs} empty={params.get('empty') === '1'} />
  },

  notifications: async (params, c) => {
    const chs = await channels(c)
    if (params.get('empty') !== '1') {
      await switchOn(c, chs)
      await addNotices(c, chs)
    }
    return (
      <LocalContainer.Provider value={c}>
        <Behind
          label="Notifications"
          panel={(close) => (
            <NotificationsPanel
              onDone={close}
              onOpen={(n, ch) => {
                log('open ' + n.title + ' | ' + ch.name)
                window.__alerts!.opened = { title: n.title, channel: ch.name, moment: n.moment }
              }}
            />
          )}
        />
      </LocalContainer.Provider>
    )
  },

  'alert-toast': async (params, c) => {
    const chs = await channels(c)
    AlertOnScreen.shown.value = null
    // The players' photos come from Wikipedia: only with ?photos=1, so that the test needs no network.
    const shown = params.get('photos') === '1' ? c : withSport(c, liveMatches(chs))
    later(() => startActivity(ToastActivity, { c: shown, chs, top: params.get('top') === '1' }))
    return null
  },

  'alert-panel': async (params, c) => {
    const chs = await channels(c)
    later(() => startActivity(ToastActivity, { c, chs, top: false, bell: params.get('race') === '1' ? race() : matches()[0] }))
    return null
  },

  'reminder-card': async (params, c) => {
    const chs = await channels(c)
    later(() => startActivity(ToastActivity, { c, chs, top: params.get('top') === '1' }))
    ;(c.reminders as unknown as { _due: { value: Due | null } })._due.value = new Due(
      { profileId: 1, family: chs[0].family, start: NOW + 60_000, title: 'Studio Sport Eredivisie', channelName: chs[0].name } as never,
      chs[0],
    )
    return null
  },

  'replay-card': async (params, c) => {
    const chs = await channels(c)
    later(() => startActivity(ToastActivity, { c, chs, top: params.get('top') === '1' }))
    const flow = (Replays as unknown as { flow: { value: Replays.Fetching | null } }).flow
    flow.value = new Replays.Fetching(params.get('failed') === '1' ? 'No replay for that goal' : "Arsenal - Real Madrid · ⚽ 23' Bukayo Saka", params.get('failed') === '1')
    return null
  },

  'side-panel': async () => {
    return (
      <Behind
        label="Open the panel"
        panel={(close) => (
          <FirstLine close={close} />
        )}
      />
    )
  },
}

function FirstLine(p: { close: () => void }): JSX.Element {
  const first = useFocusRequester() as FocusRequester
  const [on, setOn] = useState(true)
  return (
    <SidePanel title="A side panel" subtitle="Lines to choose from" onDone={p.close} first={first}>
      {[
        panelHeading('A group'),
        panelNote('A line of explanation.'),
        <ChoiceRow key="a" text="First line" selected={false} onClick={() => log('first')} focus={{ requester: first }} icon="PlayArrow" />,
        <ChoiceRow key="b" text="A switch" selected={on} toggle={on} onClick={() => setOn(!on)} icon="Notifications" iconOn={on} detail="With a detail line" />,
        <ChoiceRow key="c" text="Opens a list" selected={false} onClick={() => log('opens')} icon="Info" opens />,
      ]}
    </SidePanel>
  )
}
