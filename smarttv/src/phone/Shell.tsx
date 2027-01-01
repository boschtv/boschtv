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
import { BrowsePage, GenresPage } from './Browse'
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
import { SportPage } from './Sport'
import { SettingsPage, SettingsPart } from './Settings'
import { AlertSheet } from './AlertSheet'
import { EpisodeSheet } from './EpisodeSheet'
import { TitleMenu } from './TitleMenu'
import css from './Shell.module.css'

/**
 * The phone app once someone is logged in: the tabs, the bar at the bottom to switch them, and the pages
 * that open over them (a title, See all, profiles, settings).
 *
 * The phone's Back (the gesture, Android's back button, the browser's) goes through the browser's history:
 * every page that opens, and a player, adds one entry, and Back takes it off again ([useBack]).
 */
export function Shell(): JSX.Element {
  const [tab, setTabState] = useState<Tab>('home')
  // Where the tab that is shown came in from: the side it is on in the bar. None for the first one.
  const [from, setFrom] = useState<'left' | 'right' | undefined>(undefined)
  // Tabs are made the first time they are opened and kept after that, with where they were scrolled to.
  const [seen, setSeen] = useState<ReadonlySet<Tab>>(() => new Set<Tab>(['home']))
  const [pages, setPages] = useState<readonly Page[]>([])
  const [top, setTop] = useState(0)
  const latest = useLatest({ pages, tab })
  // Sheets over the page (Sheet), the last one on top: Back closes them before the page.
  const overlays = useRef<Array<() => void>>([])
  // The page Back closed: it slides out first.
  const [leaving, setLeaving] = useState<Page | null>(null)
  const history = usePhoneHistory(() => {
    const list = latest.current.pages
    setLeaving(list[list.length - 1] ?? null)
    setPages(list.slice(0, -1))
  }, overlays)

  const nav = useMemo<PhoneNav>(() => {
    const closeAll = () => {
      const n = latest.current.pages.length
      if (n === 0) return
      history.drop(n)
      setPages([])
      setLeaving(null)
    }
    const open = (page: Page) => {
      history.push()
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
        if (latest.current.pages.length > 0) window.history.back()
      },
      closeAll,
      openTitle: (key, from) => {
        // A film series is no title: its films, as on the TV (MainActivity's nav).
        const series = SeriesList.idOf(key)
        open(series === null ? { kind: 'detail', key, from } : { kind: 'browse', args: new BrowseArgs('', new TitleQuery(), false, null, series) })
      },
      overlay(onBack) {
        history.push()
        const entry = () => onBack()
        overlays.current.push(entry)
        return () => {
          const i = overlays.current.indexOf(entry)
          if (i < 0) return // Back closed it: its entry is gone already
          overlays.current.splice(i, 1)
          history.drop(1)
        }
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
    case 'genres':
      return <GenresPage />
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

/** The browser history entries of the phone's pages and of a player, and what Back does with them. */
interface PhoneHistory {
  /** One more page: one more entry. */
  push(): void
  /** Takes [n] of the pages' entries off without that counting as Back (all pages closed at once). */
  drop(n: number): void
}

/**
 * Back through the browser's history. [onPageBack]: Back closed the page on top. While a player plays, Back
 * is the remote's Back for it (it closes a panel, or the player); a player that stays open gets its entry
 * again, and one that closes by itself takes its entry off.
 */
function usePhoneHistory(onPageBack: () => void, overlays: { current: Array<() => void> }): PhoneHistory {
  const onBack = useLatest(onPageBack)
  const skip = useRef(0)
  const playerEntry = useRef(false)
  const playing = useFlow(activities.stack).length > 0

  const history = useMemo<PhoneHistory>(() => ({
    push() {
      window.history.pushState({ phone: true }, '')
    },
    drop(n) {
      skip.current++
      window.history.go(-n)
    },
  }), [])

  useEffect(() => {
    const popped = () => {
      if (skip.current > 0) {
        skip.current--
        return
      }
      const sheet = overlays.current.pop()
      if (sheet) {
        sheet()
        return
      }
      if (activities.stack.value.length > 0) {
        playerEntry.current = false
        pressForPointer(Key.BACK)
        // Back only closed a panel: the player keeps an entry for the next Back, which may come right after.
        if (activities.stack.value.length > 0) {
          history.push()
          playerEntry.current = true
        }
        return
      }
      onBack.current()
    }
    window.addEventListener('popstate', popped)
    return () => window.removeEventListener('popstate', popped)
  }, [history, onBack, overlays])

  useEffect(() => {
    if (playing && !playerEntry.current) {
      history.push()
      playerEntry.current = true
    } else if (!playing && playerEntry.current) {
      // The player closed by itself (its own button, the end of a film): its entry goes too.
      playerEntry.current = false
      history.drop(1)
    }
  }, [playing, history])

  return history
}
