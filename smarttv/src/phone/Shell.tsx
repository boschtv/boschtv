import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { activities } from '../kit/activity'
import { pressForPointer } from '../kit/focus/react'
import { useFlow, useLatest, useLaunched } from '../kit/hooks'
import { Key } from '../kit/keys'
import { downloads } from '../platform/downloads'
import { fillSubtitles } from './versions'
import { haptic } from '../platform/phone'
import { useContainer } from '../ui/Components'
import { t } from '../ui/Texts'
import { SeriesList } from '../data/SeriesList'
import { TitleQuery } from '../data/Catalog'
import { BrowseArgs } from '../ui/Home'
import { BrowsePage } from './Browse'
import { CalendarPage } from './EpisodeCalendar'
import { DetailPage } from './Detail'
import { DevicesSheet } from './Devices'
import { DownloadsPage, OfflineScreen, useOffline } from './Downloads'
import { HomeTab, ServicePage } from './Home'
import { ChannelsPage, GuidePage } from './LivePanels'
import { ClubsPage } from './Clubs'
import { LiveTab, SportsPage } from './Live'
import { MyListTab } from './MyList'
import { dragArea } from './gestures'
import { growIn, shrinkOut } from './grow'
import { NavContext, type Page, type PhoneNav, type Tab } from './nav'
import { Icon, PhoneIcon } from './parts'
import { ProfilesPage } from './Profiles'
import { ProgrammePage } from './Programme'
import { SearchTab } from './Search'
import { NotificationsPage } from './Notifications'
import { SportPage } from './Sport'
import { ClubPage, DartsPage, LeaguePage, SeasonPage, SportStatsPage } from './SportStats'
import { SettingsPage, SettingsPart } from './Settings'
import { AlertBanner } from './AlertBanner'
import { AlertSheet } from './AlertSheet'
import { EpisodeSheet } from './EpisodeSheet'
import { TitleMenu } from './TitleMenu'
import css from './Shell.module.css'

/**
 * The phone app once someone is logged in: the tabs, the bar at the bottom to switch them, and the pages
 * that open over them (a title, See all, profiles, settings).
 *
 * The phone's Back (the gesture, Android's back button, the browser's) goes through the browser's history:
 * every page or sheet that opens, and a player, adds one entry, and Back closes the newest ([usePhoneHistory]).
 */
export function Shell(): JSX.Element {
  const [tab, setTabState] = useState<Tab>('home')
  // Where the tab that is shown came in from: the side it is on in the bar. None for the first one.
  const [from, setFrom] = useState<'left' | 'right' | undefined>(undefined)
  // Tabs are made the first time they are opened and kept after that, with where they were scrolled to.
  const [seen, setSeen] = useState<ReadonlySet<Tab>>(() => new Set<Tab>(['home']))
  const [pages, setPages] = useState<readonly Page[]>([])
  const [top, setTop] = useState(0)
  const latest = useLatest({ tab })
  // The page Back closed: it slides out first.
  const [leaving, setLeaving] = useState<Page | null>(null)
  const history = usePhoneHistory()

  const nav = useMemo<PhoneNav>(() => {
    const closeAll = () => {
      if (history.page() === null) return
      history.remove((it) => it.page !== null)
      setPages([])
      setLeaving(null)
    }
    const open = (page: Page) => {
      history.add({
        page,
        close: () => {
          setLeaving(page)
          setPages((list) => list.filter((it) => it !== page))
        },
      })
      setPages((list) => list.concat([page]))
    }
    return {
      setTab(next) {
        closeAll()
        if (next === latest.current.tab) setTop((n) => n + 1)
        else setFrom(TABS.indexOf(next) > TABS.indexOf(latest.current.tab) ? 'right' : 'left')
        setSeen((s) => (s.has(next) ? s : new Set(s).add(next)))
        setTabState(next)
      },
      open,
      back() {
        // That page, also when a small player or an alert is open: its own button does not close those.
        const top = history.page()
        if (top === null) return
        history.remove((it) => it === top)
        top.close()
      },
      closeAll,
      openTitle: (key, from) => {
        // A film series is no title: its films, as on the TV (MainActivity's nav).
        const series = SeriesList.idOf(key)
        open(series === null ? { kind: 'detail', key, from } : { kind: 'browse', args: new BrowseArgs('', new TitleQuery(), null, series) })
      },
      overlay(onBack) {
        const layer: Layer = { page: null, close: onBack }
        history.add(layer)
        return () => history.remove((it) => it === layer)
      },
    }
  }, [latest, history])

  const c = useContainer()
  const subscriptions = useFlow(c.prefs.subscriptions)
  useEffect(() => downloads.use(c.subscription, subscriptions.map((it) => it.id)), [c, subscriptions])
  // Subtitles for what is kept: as something is added, and what did not come before when the app is opened again.
  useEffect(() => {
    let had = -1
    const look = () => {
      const n = downloads.list.value.items.filter((d) => d.info.subs !== undefined).length
      if (n > had && n > 0) void fillSubtitles(c)
      had = n
    }
    look()
    const off = downloads.list.subscribe(look)
    const back = () => {
      if (document.visibilityState === 'visible') void fillSubtitles(c)
    }
    document.addEventListener('visibilitychange', back)
    return () => {
      off()
      document.removeEventListener('visibilitychange', back)
    }
  }, [c])
  const offline = useOffline() && downloads.available
  // Only while there is something to go back from: the tabs scroll without waiting for the gestures.
  const root = useRef<HTMLDivElement | null>(null)
  const playing = useFlow(activities.stack).length > 0
  useEffect(() => {
    if (!playing) downloads.closed()
  }, [playing])
  const canGoBack = pages.length > 0 || playing
  // What another device was paused at shows on Home without opening the app again.
  const onHome = tab === 'home' && !canGoBack && !offline
  useLaunched((s) => {
    if (onHome) c.household.keepFresh(s)
  }, [c, onHome])
  useEffect(() => (canGoBack && root.current ? dragArea(root.current) : undefined), [canGoBack])

  return (
    <NavContext.Provider value={nav}>
      <div ref={root} className={css.shell}>
        {offline ? (
          <div className={css.page + ' ' + css.offline} data-page="offline">
            <OfflineScreen />
          </div>
        ) : null}
        {TABS.map((id) =>
          seen.has(id) ? (
            <div key={id} className={css.tab} hidden={id !== tab} data-tab={id} data-from={id === tab ? from : undefined}>
              <TabView id={id} toTop={id === tab ? top : 0} />
            </div>
          ) : null,
        )}
        <TabBar tab={tab} onTab={(id) => {
          haptic('select')
          nav.setTab(id)
        }} />
        {pages.map((page, i) => (
          <PageFrame key={keyOf(page)} page={page} z={10 + i} />
        )).concat(
          leaving === null || pages.indexOf(leaving) >= 0 ? [] : (
            <PageFrame key={keyOf(leaving)} page={leaving} z={11 + pages.length} onGone={() => setLeaving((it) => (it === leaving ? null : it))} />
          ),
        )}
        <TitleMenu />
        <EpisodeSheet />
        <AlertBanner />
        {playing ? null : <AlertSheet />}
        <DevicesSheet quiet={pages.length === 0 && leaving === null && !playing && !offline} />
      </div>
    </NavContext.Provider>
  )
}

/** A page keeps its number while it is open and slides out, so it stays the same one. */
const pageKeys = new WeakMap<Page, number>()
let lastPage = 0
function keyOf(page: Page): number {
  let k = pageKeys.get(page)
  if (k === undefined) pageKeys.set(page, (k = ++lastPage))
  return k
}

/** A page over the tabs: it grows out of the tile that was tapped, or slides in. [onGone]: it closed, and is out. */
function PageFrame(p: { page: Page; z: number; onGone?: () => void }): JSX.Element {
  const el = useRef<HTMLDivElement | null>(null)
  const from = p.page.kind === 'detail' ? p.page.from : undefined
  const gone = useLatest(p.onGone)
  const leaves = p.onGone !== undefined
  useLayoutEffect(() => {
    if (el.current && from) return growIn(el.current, from)
  }, [from])
  useLayoutEffect(() => {
    if (leaves && el.current && from) return shrinkOut(el.current, from, () => gone.current?.())
  }, [leaves, from, gone])
  return (
    <div
      ref={el}
      className={css.page + (leaves ? ' ' + css.leaving : '')}
      style={{ zIndex: p.z }}
      data-page={leaves ? undefined : p.page.kind}
      aria-hidden={leaves || undefined}
      onAnimationEnd={leaves ? (e) => { if (e.target === e.currentTarget) p.onGone?.() } : undefined}
    >
      <PageView page={p.page} />
    </div>
  )
}

const TABS: readonly Tab[] = ['home', 'search', 'live', 'mylist']

/** [toTop]: grows when the tab that is shown is tapped again: back to its top. */
const TabView = memo(function TabView(p: { id: Tab; toTop: number }): JSX.Element {
  switch (p.id) {
    case 'home':
      return <HomeTab toTop={p.toTop} />
    case 'search':
      return <SearchTab toTop={p.toTop} />
    case 'live':
      return <LiveTab toTop={p.toTop} />
    case 'mylist':
      return <MyListTab toTop={p.toTop} />
  }
})

const PageView = memo(function PageView(p: { page: Page }): JSX.Element {
  const page = p.page
  switch (page.kind) {
    case 'detail':
      return <DetailPage titleKey={page.key} />
    case 'browse':
      return page.args.calendar ? <CalendarPage /> : <BrowsePage args={page.args} photo={page.photo} />
    case 'downloads':
      return <DownloadsPage />
    case 'service':
      return <ServicePage service={page.service} />
    case 'guide':
      return <GuidePage />
    case 'channels':
      return <ChannelsPage />
    case 'sports':
      return <SportsPage />
    case 'clubs':
      return <ClubsPage />
    case 'stats':
      return <SportStatsPage />
    case 'league':
      return <LeaguePage league={page.league} group={page.group} facts={page.facts} />
    case 'club':
      return <ClubPage club={page.club} facts={page.facts} />
    case 'season':
      return <SeasonPage board={page.board} part={page.part} />
    case 'darts':
      return <DartsPage tour={page.tour} players={page.players} />
    case 'notifications':
      return <NotificationsPage />
    case 'programme':
      return <ProgrammePage ch={page.ch} a={page.a} art={page.art} />
    case 'match':
      return <SportPage m={page.m} />
    case 'profiles':
      return <ProfilesPage />
    case 'settings':
      return page.part ? <SettingsPart part={page.part} /> : <SettingsPage />
  }
})

function TabBar(p: { tab: Tab; onTab: (tab: Tab) => void }): JSX.Element {
  const item = (id: Tab, label: string, icon: JSX.Element) => (
    <button key={id} className={css.barItem + (p.tab === id ? ' ' + css.barItemOn : '')} onClick={() => p.onTab(id)} aria-current={p.tab === id ? 'page' : undefined}>
      <span className={css.barIcon}>{icon}</span>
      <span className={css.barLabel}>{label}</span>
    </button>
  )
  return (
    <nav className={css.bar}>
      <div className={css.barGlass}>
      {/* The light behind the tab that is on: it slides to the next one. */}
      <span className={css.barOn} style={{ transform: `translateX(${TABS.indexOf(p.tab) * 100}%)` }} data-testid="bar-on">
        <span key={p.tab} className={css.barOnGlass} />
      </span>
      {item('home', t('tab_home'), <PhoneIcon name="home" size={24} />)}
      {item('search', t('search'), <Icon sym="Search" size={24} filled={p.tab === 'search'} />)}
      {item('live', t('tab_live'), <Icon sym="LiveTv" size={24} filled={p.tab === 'live'} />)}
      {item('mylist', t('tab_my_list'), <Icon sym="BookmarkAdded" size={24} filled={p.tab === 'mylist'} />)}
      </div>
    </nav>
  )
}

/** Something Back closes: a page, a sheet or a player. */
interface Layer {
  /** The page it is, for one that is a page. */
  readonly page: Page | null
  readonly close: () => void
}

/** What is open, the newest last, and the browser's history kept as long as that. */
interface PhoneHistory {
  add(layer: Layer): void
  /** These closed by themselves, without the phone's Back. */
  remove(which: (layer: Layer) => boolean): void
  /** The page on top, or null. */
  page(): Layer | null
}

/** How long a step back may take before it is asked for again. */
const STEP_MS = 600

/**
 * The phone's Back through the browser's history: an entry for everything that is open, numbered. Where the browser is
 * tells what Back closed, whatever it made of the steps: Safari takes two that are asked for at once as one, so the
 * steps themselves cannot be counted. While a player plays, Back is the remote's Back for it (it closes a panel, or the
 * player); a player that stays open stays on the list.
 */
function usePhoneHistory(): PhoneHistory {
  const playing = useFlow(activities.stack).length > 0
  const [history, popped, player] = useMemo(() => {
    const layers: Layer[] = []
    /** The entry the browser is at, or goes to. */
    let at = 0
    let going: number | undefined
    const sync = () => {
      // One step at a time: what opens or closes meanwhile follows when it is there.
      if (going !== undefined) return
      while (at < layers.length) window.history.pushState({ phone: ++at }, '')
      if (at > layers.length) {
        const steps = at - layers.length
        at = layers.length
        going = window.setTimeout(() => {
          going = undefined
          at = where()
          sync()
        }, STEP_MS)
        window.history.go(-steps)
      }
    }
    const where = () => Number((window.history.state as { phone?: unknown } | null)?.phone) || 0
    const popped = () => {
      const now = where()
      const closed = at - now
      window.clearTimeout(going)
      going = undefined
      at = now
      for (let i = 0; i < closed; i++) layers.pop()?.close()
      sync()
    }
    const player: Layer = {
      page: null,
      close: () => {
        pressForPointer(Key.BACK)
        // Back only closed a panel: the player is there for the next Back, which may come right after.
        if (activities.stack.value.length > 0) layers.push(player)
      },
    }
    const history: PhoneHistory = {
      add(layer) {
        if (layers.indexOf(layer) < 0) layers.push(layer)
        sync()
      },
      remove(which) {
        for (let i = layers.length - 1; i >= 0; i--) if (which(layers[i]!)) layers.splice(i, 1)
        sync()
      },
      page: () => layers.filter((it) => it.page !== null).pop() ?? null,
    }
    // Opened again at an entry of before: this is the first one now.
    window.history.replaceState({ phone: 0 }, '')
    return [history, popped, player] as const
  }, [])

  useEffect(() => {
    window.addEventListener('popstate', popped)
    return () => window.removeEventListener('popstate', popped)
  }, [popped])

  useEffect(() => {
    if (playing) history.add(player)
    // It closed by itself: its own button, the end of a film.
    else history.remove((it) => it === player)
  }, [playing, history, player])

  return history
}
