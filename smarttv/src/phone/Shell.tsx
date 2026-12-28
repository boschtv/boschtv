import { useEffect, useMemo, useRef, useState } from 'react'
import { activities } from '../kit/activity'
import { pressForPointer } from '../kit/focus/react'
import { useFlow, useLatest } from '../kit/hooks'
import { Key } from '../kit/keys'
import { t } from '../ui/Texts'
import { BrowsePage, GenresPage } from './Browse'
import { DetailPage } from './Detail'
import { HomeTab, ServicePage } from './Home'
import { ChannelsPage, GuidePage } from './LivePanels'
import { ClubsPage } from './Clubs'
import { LiveTab, SportsPage } from './Live'
import { MyListTab } from './MyList'
import { NavContext, type Page, type PhoneNav, type Tab } from './nav'
import { Icon, PhoneIcon } from './parts'
import { ProfilesPage } from './Profiles'
import { ProgrammePage } from './Programme'
import { SearchTab } from './Search'
import { SportPage } from './Sport'
import { SettingsPage, SettingsPart } from './Settings'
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
  // Tabs are made the first time they are opened and kept after that, with where they were scrolled to.
  const [seen, setSeen] = useState<ReadonlySet<Tab>>(() => new Set<Tab>(['home']))
  const [pages, setPages] = useState<readonly Page[]>([])
  const [top, setTop] = useState(0)
  const latest = useLatest({ pages, tab })
  // Sheets over the page (Sheet), the last one on top: Back closes them before the page.
  const overlays = useRef<Array<() => void>>([])
  const history = usePhoneHistory(() => setPages((list) => list.slice(0, -1)), overlays)

  const nav = useMemo<PhoneNav>(() => {
    const closeAll = () => {
      const n = latest.current.pages.length
      if (n === 0) return
      history.drop(n)
      setPages([])
    }
    const open = (page: Page) => {
      history.push()
      setPages((list) => list.concat([page]))
    }
    return {
      tab,
      setTab(next) {
        closeAll()
        if (next === latest.current.tab) setTop((n) => n + 1)
        setSeen((s) => (s.has(next) ? s : new Set(s).add(next)))
        setTabState(next)
      },
      open,
      back() {
        if (latest.current.pages.length > 0) window.history.back()
      },
      closeAll,
      openTitle: (key) => open({ kind: 'detail', key }),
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
  }, [tab, latest, history])

  return (
    <NavContext.Provider value={nav}>
      <div className={css.shell}>
        {TABS.map((id) =>
          seen.has(id) ? (
            <div key={id} className={css.tab} hidden={id !== tab} data-tab={id}>
              <TabView id={id} toTop={id === tab ? top : 0} />
            </div>
          ) : null,
        )}
        <TabBar tab={tab} onTab={(id) => nav.setTab(id)} />
        {pages.map((page, i) => (
          <div key={i} className={css.page} style={{ zIndex: 10 + i }} data-page={page.kind}>
            <PageView page={page} />
          </div>
        ))}
      </div>
    </NavContext.Provider>
  )
}

const TABS: readonly Tab[] = ['home', 'search', 'live', 'mylist']

/** [toTop]: grows when the tab that is shown is tapped again: back to its top. */
function TabView(p: { id: Tab; toTop: number }): JSX.Element {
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
}

function PageView(p: { page: Page }): JSX.Element {
  const page = p.page
  switch (page.kind) {
    case 'detail':
      return <DetailPage titleKey={page.key} />
    case 'browse':
      return <BrowsePage args={page.args} />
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
}

function TabBar(p: { tab: Tab; onTab: (tab: Tab) => void }): JSX.Element {
  const item = (id: Tab, label: string, icon: JSX.Element) => (
    <button key={id} className={css.barItem + (p.tab === id ? ' ' + css.barItemOn : '')} onClick={() => p.onTab(id)} aria-current={p.tab === id ? 'page' : undefined}>
      {icon}
      <span className={css.barLabel}>{label}</span>
    </button>
  )
  return (
    <nav className={css.bar}>
      {item('home', t('tab_home'), <PhoneIcon name="home" size={26} />)}
      {item('search', t('search'), <Icon sym="Search" size={26} filled={p.tab === 'search'} />)}
      {item('live', t('tab_live'), <Icon sym="LiveTv" size={26} filled={p.tab === 'live'} />)}
      {item('mylist', t('tab_my_list'), <Icon sym="BookmarkAdded" size={26} filled={p.tab === 'mylist'} />)}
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
        // Back only closed a panel: the player keeps an entry for the next Back.
        setTimeout(() => {
          if (activities.stack.value.length > 0 && !playerEntry.current) {
            history.push()
            playerEntry.current = true
          }
        }, 0)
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
