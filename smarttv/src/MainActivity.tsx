/**
 * MainActivity.kt: the browsing app (tabs, pages, what opens over them).
 *
 * The update window (`UpdatePrompt`) and the dot on Settings are there where the TV has a way to take a new
 * version (system/Updater.ts). Left out, because only Android has them (PORTING.md): the Assistant's spoken search (`link(intent)` turning
 * ACTION_SEARCH into boschtv://search). `window.setBackgroundDrawable(null)` has no counterpart.
 */
import { createContext, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { App } from './App'
import { Genre, type Service } from './core/Taxonomy'
import { TitleQuery, type Card } from './data/Catalog'
import { KIND_MOVIE, KIND_SERIES, type Airing } from './data/db/Entities'
import type { ProfileEntity } from './data/db/UserDatabase'
import type { LiveChannel } from './data/LiveChannels'
import { Look } from './data/Prefs'
import { SeriesList } from './data/SeriesList'
import { SyncState } from './data/Sync'
import { Watching } from './data/Watching'
import { UpdaterAvailable, UpdaterDownloading, UpdaterInstalling, UpdaterRefused, type UpdaterState } from './system/Updater'
import { KEnum } from './core/Kt'
import { activities, Activity, useActivity, useLifecycleEventEffect } from './kit/activity'
import { AnimatedVisibility } from './kit/anim'
import { useBackHandler } from './kit/focus/back'
import { Cancel, focusEngine, type FocusProps, type FocusRequester } from './kit/focus/engine'
import { Focusable, FocusGroup, useFocusRequester } from './kit/focus/react'
import { MutableStateFlow } from './kit/flow'
import { useConst, useFlow, useLatest, useLaunched, useProduce } from './kit/hooks'
import { Image } from './kit/Image'
import { Lines } from './kit/Lines'
import type { KeyEvent } from './kit/keys'
import { Playback } from './player/Playback'
import { Replays } from './player/Replays'
import { alertKey, AlertToast, openNotice, ReminderCard, reminderKey, ReplayCard } from './ui/Alerts'
import { BrowseScreen } from './ui/Browse'
import { EpisodeCalendarScreen } from './ui/EpisodeCalendar'
import { CardMenuHost } from './ui/CardMenu'
import { AlertPanel, AlertPanelHost } from './ui/AlertPanel'
import { EpisodePanelHost } from './ui/EpisodePanel'
import { DevicesPrompt } from './ui/household/DevicesPrompt'
import { useDevicesWindow } from './ui/household/useDevicesWindow'
import { HoldPacer, NavItem, Pill, ServiceCard, Tile, useContainer } from './ui/Components'
import { DetailScreen } from './ui/Detail'
import { BrowseArgs, HomeScreen, Nav, serviceLogoOf } from './ui/Home'
import { LiveTvScreen } from './ui/LiveHome'
import { CatalogProgress, LoginScreen } from './ui/Login'
import { NotificationsPanel } from './ui/Notifications'
import { Avatar, ProfilesScreen } from './ui/Profiles'
import { ProgrammePage } from './ui/ProgrammePage'
import { SearchScreen } from './ui/Search'
import { SettingsScreen } from './ui/Settings'
import { DrawableIcon, SymIcon } from './ui/Sym'
import { t } from './ui/Texts'
import css from './MainActivity.module.css'

/** What the app is opened with. [data]: a link such as boschtv://search?q=Dune; nothing sends one yet. */
export interface MainIntent {
  data?: string | null
}

/** How the rows look (Settings): glow on or off, wide selected tile on or off. Components.kt's `LocalLook`. */
export const LocalLook = createContext<Look>(new Look())

export class MainActivity extends Activity<MainIntent> {
  static readonly launchMode = 'singleTask' as const

  /** `deepLink by mutableStateOf<Uri?>`: the link not handled yet. */
  readonly deepLink = new MutableStateFlow<string | null>(null)

  override onCreate(): void {
    this.deepLink.value = link(this.intent)
    App.container.refreshIfStale()
    this.setContent(() => <MainContent activity={this} />)
  }

  /** A replay fetched from here: the Live TV page's preview gives up its stream meanwhile. */
  private readonly replayHolder: Replays.Holder = {
    hold: () => App.container.liveSession.hold(),
    release: () => App.container.liveSession.release(),
    forget: () => App.container.liveSession.forgetHold(),
  }

  override onStart(): void {
    super.onStart()
    Watching.opened()
    Replays.holder = this.replayHolder
  }

  override onStop(): void {
    super.onStop()
    if (Replays.holder === this.replayHolder) Replays.holder = null
  }

  override onNewIntent(intent: MainIntent): void {
    super.onNewIntent(intent)
    this.deepLink.value = link(intent)
  }
}

/** The link the app was opened with. (Android also turns a spoken search into one: not on a TV web app.) */
function link(intent: MainIntent | null | undefined): string | null {
  return intent?.data ?? null
}

/** A boschtv:// link taken apart: `boschtv://search?q=Dune` is host "search" with q = "Dune". */
export function parseLink(uri: string): { host: string; query: (name: string) => string | null } | null {
  const m = /^([a-zA-Z][a-zA-Z0-9+.-]*):\/\/([^/?#]*)[^?#]*(?:\?([^#]*))?/.exec(uri)
  if (!m) return null
  const params = new Map<string, string>()
  for (const part of (m[3] ?? '').split('&')) {
    if (part === '') continue
    const i = part.indexOf('=')
    const k = decode(i < 0 ? part : part.slice(0, i))
    if (!params.has(k)) params.set(k, i < 0 ? '' : decode(part.slice(i + 1)))
  }
  return { host: m[2].toLowerCase(), query: (name) => params.get(name) ?? null }
}

function decode(s: string): string {
  try {
    return decodeURIComponent(s.replace(/\+/g, ' '))
  } catch (e) {
    return s
  }
}

function MainContent(p: { activity: MainActivity }): JSX.Element {
  const deepLink = useFlow(p.activity.deepLink)
  const look = useConst(() => new Look())
  // The one background under every screen.
  return (
    <div className={css.root}>
      <LocalLook.Provider value={look}>
        <Root deepLink={deepLink} onDeepLinkHandled={() => (p.activity.deepLink.value = null)} />
      </LocalLook.Provider>
    </div>
  )
}

type TabName = 'SEARCH' | 'HOME' | 'MOVIES' | 'SERIES' | 'GENRES' | 'MYLIST' | 'LIVE' | 'SETTINGS'

export class Tab extends KEnum<TabName> {
  static readonly entries: Tab[] = []
  private constructor(name: TabName, readonly label: Parameters<typeof t>[0]) {
    super(name, Tab.entries.length)
    Tab.entries.push(this)
  }
  static readonly SEARCH = new Tab('SEARCH', 'search')
  static readonly HOME = new Tab('HOME', 'tab_home')
  static readonly MOVIES = new Tab('MOVIES', 'tab_movies')
  static readonly SERIES = new Tab('SERIES', 'tab_series')
  static readonly GENRES = new Tab('GENRES', 'tab_genres')
  static readonly MYLIST = new Tab('MYLIST', 'tab_my_list')
  static readonly LIVE = new Tab('LIVE', 'tab_live')
  static readonly SETTINGS = new Tab('SETTINGS', 'settings')
}

/** Screens stacked on top of the current tab. */
export const LAYER_FADE_IN = 260
export const LAYER_FADE_OUT = 180
export const TAB_FADE = 180

/** Kotlin's `sealed interface Layer`. Compared by identity, as Kotlin's `===` does. */
export type Layer = Layer.Detail | Layer.Browse | Layer.Programme
export namespace Layer {
  /** [atEpisode]: opened under the player from "Continue watching", so Back lands on the episode being watched. */
  export class Detail {
    readonly kind = 'detail' as const
    constructor(readonly key: string, readonly atEpisode: boolean = false) {}
  }
  export class Browse {
    readonly kind = 'browse' as const
    constructor(readonly args: BrowseArgs) {}
  }
  export class Programme {
    readonly kind = 'programme' as const
    constructor(readonly ch: LiveChannel, readonly airing: Airing) {}
  }
}

const BG = <div className={css.fill + ' ' + css.bg} />

function Root(p: { deepLink: string | null; onDeepLinkHandled: () => void }): JSX.Element {
  const c = useContainer()
  const src = useFlow(c.prefs.source)
  const adding = useFlow(c.adding)
  // A subscription without a catalog yet (just added): show the catalog being built instead of empty pages.
  const syncing = useFlow(c.sync.state)
  const version = useFlow(c.sync.version)
  const [empty, setEmpty] = useState(false)
  useLaunched(
    async (s) => {
      setEmpty(await s.guard(c.catalog.isEmpty()))
    },
    [version],
  )
  const profiles = useFlow(c.profiles.all)
  const active = useFlow(c.profiles.active)
  // The app opens for whoever watched last; someone else switches with the picture in the top bar.
  const [switching, setSwitching] = useState(false)

  if (!src.isConfigured) return <LoginScreen />
  if (adding) return <LoginScreen add />
  if (syncing instanceof SyncState.Running && empty) return <CatalogProgress running={syncing} />
  const me = active
  if (me == null) return BG
  if (profiles == null) return BG
  return (
    <div className={css.fill}>
      {/* Another profile (or one turned into a child's profile): start fresh on its home page, with its own rows. */}
      <Main key={me.id + '/' + me.kids} deepLink={p.deepLink} onDeepLinkHandled={p.onDeepLinkHandled} profile={me} covered={switching} onProfiles={() => setSwitching(true)} />
      {switching ? <ProfilesScreen onClose={() => setSwitching(false)} onPicked={() => setSwitching(false)} /> : null}
    </div>
  )
}

/** The tab the app opens on: read before the first drawing (Kotlin's runBlocking), see [MainActivity]. */
let startOnLive: boolean | null = null

function Main(p: { deepLink: string | null; onDeepLinkHandled: () => void; profile: ProfileEntity; covered: boolean; onProfiles: () => void }): JSX.Element {
  const { profile, covered } = p
  const c = useContainer()
  const kids = profile.kids
  // The app opens where it was left: on Home, or on Live TV for those who mostly watch live.
  const [tab, setTab] = useState<Tab>(startOnLive ? Tab.LIVE : Tab.HOME)
  useLaunched(
    async (s) => {
      // The stored choice is read once (Kotlin blocks for it); a later Main starts from what was read.
      if (startOnLive == null) {
        startOnLive = await s.guard(c.prefs.startOnLive())
        if (startOnLive && tab === Tab.HOME) {
          setTab(Tab.LIVE)
          return
        }
      }
      startOnLive = tab === Tab.LIVE
      await c.prefs.saveStartOnLive(tab === Tab.LIVE)
    },
    [tab],
  )
  const [layers, setLayers] = useState<Layer[]>([])
  const layersRef = useLatest(layers)
  /** Words to search for that came from outside the app (the Assistant), filled into the search screen. */
  const [searchFor, setSearchFor] = useState<string | null>(null)
  // boschtv://play?key=… (a tile on the Google TV home screen) resumes straight into the player;
  // boschtv://live and boschtv://search open those screens, e.g. from a launcher shortcut.
  useLaunched(() => {
    const l = p.deepLink != null ? parseLink(p.deepLink) : null
    if (p.deepLink == null) return
    switch (l?.host) {
      case 'play': {
        const key = l.query('key')
        if (key != null) Playback.title(key)
        break
      }
      case 'live':
        setLayers([])
        setTab(Tab.LIVE)
        break
      case 'search':
        setSearchFor(l.query('q'))
        setLayers([])
        setTab(Tab.SEARCH)
        break
    }
    p.onDeepLinkHandled()
  }, [p.deepLink])
  // The streaming service the whole app is limited to; null is everything. Chosen from the logo.
  const [scope, setScope] = useState<Service | null>(null)
  const [picker, setPicker] = useState(false)
  // Every notification in one panel (the bell in the menu bar): what is on, and what came in.
  const [notices, setNotices] = useState(false)
  // A newer version offered by the updater: asked once per version per launch.
  const update = useFlow(c.updater.state)
  // The update window only opens right after the app is opened, before anything has been started;
  // later it would interrupt. Otherwise a dot on the settings icon is enough. "Later" lasts a day.
  const [skipped, setSkipped] = useState<string | null>(null)
  const snoozed = useFlow(c.prefs.snoozedUpdate)
  const [promptAllowed, setPromptAllowed] = useState(true)
  useLaunched(async (s) => {
    await s.delay(45_000)
    setPromptAllowed(false)
  }, [])
  const offered = update instanceof UpdaterAvailable ? update.versionName : null
  useEffect(() => {
    if (layers.length > 0 || tab !== Tab.HOME) setPromptAllowed(false)
  }, [layers.length, tab])
  // On a TV: also while it installs (the TV closes the app), and when the TV refused (Homebrew Channel then).
  // Back hides a download or install that is under way (it goes on; Settings shows how far it is): the TV
  // may install without closing the app, and the window has no button then.
  const [hideRunning, setHideRunning] = useState(false)
  const updating =
    ((update instanceof UpdaterDownloading || update instanceof UpdaterInstalling) && !hideRunning) ||
    (update instanceof UpdaterRefused && update.versionName !== skipped) ||
    (offered != null && promptAllowed && offered !== skipped && offered !== snoozed)
  const updatingRef = useLatest(updating)
  const devices = useDevicesWindow(layers.length === 0 && tab !== Tab.SETTINGS && !picker && !notices && !updating && !covered && !kids, promptAllowed)
  const devicesRef = useLatest(devices)
  /** A window the app opened by itself has the remote. */
  const asking = updating || devices !== null
  const later = () => {
    if (update instanceof UpdaterDownloading || update instanceof UpdaterInstalling) return setHideRunning(true)
    const v = offered ?? (update instanceof UpdaterRefused ? update.versionName : null)
    if (v == null) return
    setSkipped(v)
    void c.prefs.snoozeUpdate(v)
  }
  const content = useFocusRequester()
  const nav = useConst(
    () =>
      new Nav(
        (key) => {
          const series = SeriesList.idOf(key)
          setLayers((l) => l.concat([series !== null ? new Layer.Browse(new BrowseArgs('', new TitleQuery(), false, null, series)) : new Layer.Detail(key)]))
        },
        // "Continue watching" plays right away, with the title's page underneath: Back from the player lands there.
        (key) => {
          setLayers((l) => l.concat([new Layer.Detail(key, true)]))
          Playback.title(key)
        },
        (args) => setLayers((l) => l.concat([new Layer.Browse(args)])),
        (service) => {
          setScope(service)
          setTab(Tab.HOME)
          setLayers([])
        },
        (channelId) => Playback.live(channelId),
        (ch, a) => setLayers((l) => l.concat([new Layer.Programme(ch, a)])),
      ),
  )
  // A page that is closed fades out first (see the layers below), then goes.
  const [leaving, setLeaving] = useState<Layer | null>(null)
  const leavingRef = useLatest(leaving)
  useLaunched(
    async (s) => {
      const l = leaving
      if (l == null) return
      await s.delay(LAYER_FADE_OUT)
      setLayers((ls) => (ls.length > 0 && ls[ls.length - 1] === l ? ls.slice(0, -1) : ls))
      setLeaving(null)
    },
    [leaving],
  )
  const close = (layer: Layer) => {
    if (leavingRef.current == null) setLeaving(layer)
  }
  // Back with nothing left to go back to would close the app, which happens by accident after a few
  // Backs in a row. The first one only says so; a second one within a few seconds really closes it.
  // Declared before the other Back handlers, so it is the last to get a turn.
  const [closing, setClosing] = useState(false)
  const activity = useActivity()
  useLaunched(
    async (s) => {
      if (closing) {
        await s.delay(3000)
        setClosing(false)
      }
    },
    [closing],
  )
  useBackHandler(!covered, () => {
    if (closing) activities.back(activity)
    else setClosing(true)
  })
  useBackHandler(!covered && !notices && (asking || picker || layers.length > 0 || tab !== Tab.HOME || scope != null), () => {
    if (updatingRef.current) later()
    else if (devicesRef.current !== null) c.devicesWindows.close()
    else if (picker) setPicker(false)
    else if (layersRef.current.length > 0) {
      if (leavingRef.current == null) setLeaving(layersRef.current[layersRef.current.length - 1])
    } else if (tab !== Tab.HOME) setTab(Tab.HOME)
    else setScope(null) // Back on a service's home page returns to everything
  })
  useLaunched(
    async (s) => {
      if (!picker && !notices && !covered && !asking && layersRef.current.length === 0) {
        await s.delay(60)
        content.requestFocus()
      }
    },
    [picker, notices, covered, asking],
  )
  // Coming back from a detail page lands on the tile you left from.
  const depth = layers.length
  useLaunched(
    async (s) => {
      if (depth === 0) {
        await s.delay(60)
        content.requestFocus()
      }
    },
    [depth],
  )
  // Returning from the player or live TV: put the remote back where it was.
  useLifecycleEventEffect('ON_RESUME', () => {
    if (layersRef.current.length === 0 && !covered && !asking) content.requestFocus()
  })

  // Down in the rows of a home page the menu bar steps aside (see HomeScreen); any other page shows it.
  const [barHidden, setBarHidden] = useState(false)
  useEffect(() => setBarHidden(false), [tab])
  // A held arrow button moves the list tile by tile at a steady pace, quicker than pressing yourself, instead
  // of racing past in a blur. Its steps are for this screen only, not for a player that opened over it.
  const pacer = useConst(
    () =>
      new HoldPacer((e) => {
        if (activities.top instanceof MainActivity) focusEngine.handleKey(e)
        else pacer.stop()
      }),
  )
  useEffect(() => () => pacer.stop(), [pacer])
  const keys = useLatest({ picker, notices, asking })
  const rootFocus = useMemo<FocusProps>(
    () => ({
      onPreviewKey: (e: KeyEvent) => {
        const k = keys.current
        // A reminder in the corner: OK watches it, Back puts it away.
        const free = !k.picker && !k.notices && !k.asking && AlertPanel.shown.value === null
        if (free && reminderKey(c, e, (ch) => Playback.live(ch.main.id))) return true
        if (free && alertKey(e)) return true
        // While an arrow is held, each step slides quicker (see PivotSpec); a press or a release ends that.
        return pacer.onPreviewKey(e)
      },
    }),
    [c, keys, pacer],
  )

  // The tab stays drawn underneath so its scroll position and focus survive. Once a page has fully
  // come in over it, it is no longer drawn: a whole screen of pictures, fades (and a playing preview)
  // painted every frame under a page that hides it, on a TV's small graphics chip.
  const front = layers.length === 0 && !picker && !notices && !asking && !covered
  // The pages that have finished coming in (and are not going): everything under them is hidden.
  const [opaque, setOpaque] = useState<Layer[]>([])
  const hiddenBelow = (i: number) => opaque.some((o) => layers.indexOf(o) > i)
  let topAt = layers.length - 1
  while (topAt >= 0 && layers[topAt] === leaving) topAt--
  // The same function every time: the bar going away does not draw the page under it again.
  const onDeep = useCallback((deep: boolean) => setBarHidden(deep), [])

  // Kotlin builds these anew on every drawing, equal by content; here one object per scope.
  const genresArgs = useMemo(
    () =>
      new BrowseArgs(
        t('tab_genres'),
        // Held apart from the genre filters, so choosing genres never brings the rest back.
        new TitleQuery({ services: scope?.bit ?? 0, genresAny: kids ? Genre.KIDS.bit : 0 }),
        true,
      ),
    [scope, kids],
  )
  let page: ReactNode
  switch (tab) {
    // A child's profile sees only children's titles; nobody else gets a separate Kids tab.
    case Tab.HOME:
      page = <HomeScreen kind={null} service={scope} nav={nav} focus={content} kids={kids} active={front} onDeep={onDeep} />
      break
    case Tab.MOVIES:
      page = <HomeScreen kind={KIND_MOVIE} service={scope} nav={nav} focus={content} kids={kids} active={front} onDeep={onDeep} />
      break
    case Tab.SERIES:
      page = <HomeScreen kind={KIND_SERIES} service={scope} nav={nav} focus={content} kids={kids} active={front} onDeep={onDeep} />
      break
    case Tab.GENRES:
      page = <BrowseScreen args={genresArgs} nav={nav} focus={content} />
      break
    case Tab.MYLIST:
      page = <MyList nav={nav} focus={content} />
      break
    case Tab.SEARCH:
      page = <SearchScreen nav={nav} focus={content} service={scope} initial={searchFor} />
      break
    case Tab.SETTINGS:
      page = <SettingsScreen focus={content} />
      break
    default:
      page = <LiveTvScreen focus={content} active={front} onDeep={onDeep} />
  }

  return (
    <FocusGroup className={css.fill} focus={rootFocus} data={{ 'data-testid': 'main' }}>
      <FocusGroup className={css.fill + (hiddenBelow(-1) ? ' ' + css.hidden : '')} gate={front} data={{ 'data-testid': 'tab-page' }}>
        {/* Another tab comes in with a short fade, like a page opening, instead of a hard cut. */}
        <TabPage key={tab.name} name={tab.name}>
          {page}
        </TabPage>
        <AnimatedVisibility visible={!barHidden}>
          <TopBar selected={tab} scope={scope} profile={profile} enabled={front} updateWaiting={offered != null} onScope={() => setPicker(true)} onProfile={p.onProfiles} onNotices={() => setNotices(true)} onSelect={setTab} />
        </AnimatedVisibility>
      </FocusGroup>
      {layers.map((layer, i) => (
        <LayerView
          key={layerId(layer)}
          layer={layer}
          // The page in front: on Back the one underneath is in front at once, while the closed one fades out.
          top={i === topAt && !picker && !notices && !asking && !covered}
          leaving={leaving === layer}
          hidden={hiddenBelow(i)}
          onOpaque={(on) => setOpaque((o) => (on ? (o.indexOf(layer) < 0 ? o.concat([layer]) : o) : o.filter((x) => x !== layer)))}
        >
          {(own, back) =>
            layer.kind === 'detail' ? (
              <DetailScreen key_={layer.key} nav={nav} focus={own} back={back} atEpisode={layer.atEpisode} />
            ) : layer.kind === 'browse' ? (
              layer.args.person != null ? (
                <PersonTitles args={layer.args} nav={nav} focus={own} back={back} />
              ) : layer.args.series != null ? (
                <SeriesFilms args={layer.args} nav={nav} focus={own} back={back} />
              ) : layer.args.calendar ? (
                <EpisodeCalendarScreen nav={nav} focus={own} back={back} />
              ) : (
                <BrowseScreen args={layer.args} nav={nav} focus={own} back={back} />
              )
            ) : (
              <ProgrammePage
                ch={layer.ch}
                airing={layer.airing}
                onDone={() => close(layer)}
                onWatch={(och) => Playback.live(och.main.id)}
                onReplay={(och, oa) => Playback.liveReplay(och.main.id, oa.start)}
              />
            )
          }
        </LayerView>
      ))}
      <CardMenuHost nav={nav} library={c.library} />
      <EpisodePanelHost />
      <AlertPanelHost />
      <ReminderCard />
      <AlertToast />
      <ReplayCard />
      {notices ? <NotificationsPanel onDone={() => setNotices(false)} onOpen={(n, ch) => openNotice(n.event, n.moment, ch)} /> : null}
      {picker ? (
        <ScopePicker
          current={scope}
          onPick={(picked) => {
            setScope(picked)
            setTab(Tab.HOME)
            setPicker(false)
          }}
        />
      ) : null}
      {updating ? <UpdatePrompt state={update} onLater={later} /> : devices !== null ? <DevicesPrompt window={devices} /> : null}
      <SyncBadge />
      <AnimatedVisibility visible={closing} className={css.closingAt}>
        <div className={'text-titleMedium ' + css.closing}>{t('back_again')}</div>
      </AnimatedVisibility>
    </FocusGroup>
  )
}

/**
 * "A new version is here": on LG download it and hand it to the TV's installer, or later; on Samsung only
 * say so. While the TV installs, it closes the app. When the TV refused, Homebrew Channel does it by hand.
 */
function UpdatePrompt(p: { state: UpdaterState; onLater: () => void }): JSX.Element {
  const c = useContainer()
  const first = useFocusRequester()
  const [storeFailed, setStoreFailed] = useState(false)
  const st = p.state
  useLaunched(
    async (s) => {
      await s.delay(80)
      first.requestFocus()
    },
    [st.kind],
  )
  let body: ReactNode = null
  if (st instanceof UpdaterDownloading) {
    body = (
      <>
        <div className={'text-headlineSmall lines ' + css.updateTitle}>{t('update_downloading', st.versionName)}</div>
        <div className={css.updateTrack}>
          <div className={css.updateBar} style={{ width: Math.round(st.progress * 100) + '%' }} />
        </div>
        <div className={'text-bodyMedium lines ' + css.updateMuted}>{t('update_then_tv')}</div>
      </>
    )
  } else if (st instanceof UpdaterInstalling) {
    body = (
      <>
        <div className={'text-headlineSmall lines ' + css.updateTitle}>{t('update_installing', st.versionName)}</div>
        <div className={'text-bodyMedium lines ' + css.updateMuted}>{t('update_then_tv')}</div>
      </>
    )
  } else if (st instanceof UpdaterRefused) {
    body = (
      <>
        <div className={'text-headlineSmall lines ' + css.updateTitle}>{t('update_available', st.versionName)}</div>
        <div className={'text-bodyMedium lines ' + css.updateSoft}>{storeFailed ? t('homebrew_failed') : t('update_refused')}</div>
        <FocusGroup className={css.updateButtons}>
          <Pill text={t('open_homebrew')} onClick={() => void c.updater.openStore().then((ok) => setStoreFailed(!ok))} focus={{ requester: first }} primary />
          <span className={css.updateGap} />
          <Pill text={t('later')} onClick={p.onLater} selected />
        </FocusGroup>
      </>
    )
  } else if (st instanceof UpdaterAvailable) {
    const installs = c.updater.installs
    body = (
      <>
        <div className={'text-headlineSmall lines ' + css.updateTitle}>{t('update_available', st.versionName)}</div>
        {st.notes != null ? (
          <Lines max={6} className={'text-bodyMedium ' + css.updateSoft}>
            {st.notes}
          </Lines>
        ) : null}
        {/* LG's own pages say an update may clear what the app kept; Samsung installs again from scratch. */}
        <div className={'text-bodyMedium lines ' + css.updateMuted}>{installs ? t('update_may_log_out') : t('update_reinstall')}</div>
        <FocusGroup className={css.updateButtons}>
          {installs ? (
            <>
              <Pill text={t('update_now')} onClick={() => void c.updater.install()} focus={{ requester: first }} primary />
              <span className={css.updateGap} />
              <Pill text={t('later')} onClick={p.onLater} selected />
            </>
          ) : (
            <Pill text={t('later')} onClick={p.onLater} focus={{ requester: first }} selected />
          )}
        </FocusGroup>
      </>
    )
  }
  return (
    <FocusGroup className={css.fill + ' ' + css.updateScrim} data={{ 'data-testid': 'update-prompt' }}>
      <div className={css.updateCard}>
        <DrawableIcon name="ic_logo" size={48} />
        {body}
      </div>
    </FocusGroup>
  )
}

let layerIds = new WeakMap<Layer, number>()
let nextLayerId = 0
/** A React key per page, by identity (two pages of the same title are two pages). */
function layerId(l: Layer): number {
  let id = layerIds.get(l)
  if (id === undefined) {
    id = ++nextLayerId
    layerIds.set(l, id)
  }
  return id
}
/** For tests. */
export function resetLayerIds(): void {
  layerIds = new WeakMap()
  nextLayerId = 0
}

/** `key(tab) { … }` with its fade in over [TAB_FADE]. */
function TabPage(p: { name: string; children: ReactNode }): JSX.Element {
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    let second = 0
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setSeen(true))
    })
    return () => {
      cancelAnimationFrame(first)
      cancelAnimationFrame(second)
    }
  }, [])
  return (
    <div className={css.fill + ' ' + css.tabPage + (seen ? ' ' + css.seen : '')} data-tab={p.name}>
      {p.children}
    </div>
  )
}

/**
 * A page that opens over the tab: it fades in over the one underneath, and out again on Back. The big
 * picture sits at the same spot on both, so it seems to stay while the rest changes around it.
 */
function LayerView(p: {
  layer: Layer
  top: boolean
  leaving: boolean
  hidden: boolean
  onOpaque: (on: boolean) => void
  children: (own: FocusRequester, back: FocusRequester) => ReactNode
}): JSX.Element {
  const [shown, setShown] = useState(false)
  const own = useFocusRequester()
  // The tile that opened the page over this one (an actor, a film in "More like this"), set by the page.
  const back = useFocusRequester()
  // Back from a page opened over this one: the remote comes back here, to the tile that opened it. Left
  // alone, it stayed on the page that went and was lost with it: no key but Back did anything any more.
  const under = useRef(false)
  const holds = useRef(false)
  useLaunched(
    async () => {
      if (!p.top) {
        under.current = true
        return
      }
      if (!under.current) return
      under.current = false
      if (!holds.current && !back.requestFocus()) own.requestFocus()
    },
    [p.top],
  )
  const onOpaque = useLatest(p.onOpaque)
  useLaunched(
    async (s) => {
      if (p.leaving) {
        onOpaque.current(false)
        setShown(false)
        return
      }
      // Two frames: drawn once at opacity 0 before the fade can run.
      await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())))
      s.ensureActive()
      setShown(true)
      await s.delay(LAYER_FADE_IN)
      // A title's page paints itself once its title is read: a moment more before the page under it goes.
      await s.delay(300)
      onOpaque.current(true)
    },
    [p.leaving],
  )
  useEffect(() => () => onOpaque.current(false), [onOpaque])
  const opacity = shown && !p.leaving ? 1 : 0
  return (
    <FocusGroup
      className={css.fill + (p.layer.kind === 'browse' ? ' ' + css.bg : '') + (p.hidden ? ' ' + css.hidden : '')}
      style={{ opacity, transition: 'opacity ' + (p.leaving ? LAYER_FADE_OUT : LAYER_FADE_IN) + 'ms cubic-bezier(0.4, 0, 0.2, 1)' }}
      gate={p.top}
      focus={{ onFocusChanged: (f) => (holds.current = f.hasFocus) }}
      data={{ 'data-testid': 'layer', 'data-layer': p.layer.kind }}
    >
      {p.children(own, back)}
    </FocusGroup>
  )
}

function TopBar(p: {
  selected: Tab
  scope: Service | null
  profile: ProfileEntity
  enabled: boolean
  updateWaiting: boolean
  onScope: () => void
  onProfile: () => void
  onNotices: () => void
  onSelect: (t: Tab) => void
}): JSX.Element {
  const { selected } = p
  const current = useFocusRequester()
  const at = (tb: Tab): FocusProps | undefined => (selected === tb ? { requester: current } : undefined)
  const enabled = useLatest(p.enabled)
  // The bar goes round: left from the first item lands on the last, right from the last on the first.
  const firstItem = useFocusRequester()
  const lastItem = useFocusRequester()
  const unseen = useFlow(useContainer().notices.unseen)
  return (
    <div className={css.topBar} data-testid="top-bar">
      {/* A soft shade behind the bar keeps it readable over bright artwork. Neutral, not blue: the page
          underneath takes on the colour of its picture. */}
      <div className={css.shade} />
      <FocusGroup
        className={css.bar}
        // Coming up from the page: land on the page's own menu item, not on whatever sits above the tile.
        focus={{ enter: () => (enabled.current ? current : Cancel) }}
      >
        <ScopeButton scope={p.scope} onClick={p.onScope} focus={{ requester: firstItem, left: lastItem }} />
        <span className={css.spacer8} />
        <NavItem label="" selected={selected === Tab.SEARCH} icon="Search" description={t('search')} focus={at(Tab.SEARCH)} onClick={() => p.onSelect(Tab.SEARCH)} testId="tab-SEARCH" />
        {[Tab.HOME, Tab.MOVIES, Tab.SERIES, Tab.GENRES, Tab.MYLIST].map((tb) => (
          <span key={tb.name} className={css.item}>
            <NavItem label={t(tb.label)} selected={selected === tb} focus={at(tb)} onClick={() => p.onSelect(tb)} testId={'tab-' + tb.name} />
          </span>
        ))}
        <span className={css.weight} />
        {/* Live TV is a different mode, so it sits apart on the right, but it is an ordinary item. */}
        <NavItem label={t(Tab.LIVE.label)} selected={selected === Tab.LIVE} icon="LiveTv" focus={at(Tab.LIVE)} onClick={() => p.onSelect(Tab.LIVE)} testId="tab-LIVE" />
        {/* Notifications: what is switched on and what came in, in one panel. A dot while something is new. */}
        <span className={css.item}>
          <NavItem label="" selected={false} icon="Notifications" description={t('notifications')} dot={unseen > 0} onClick={p.onNotices} testId="notifications" />
        </span>
        <span className={css.item}>
          <NavItem label="" selected={selected === Tab.SETTINGS} icon="Settings" description={t('settings')} dot={p.updateWaiting} focus={at(Tab.SETTINGS)} onClick={() => p.onSelect(Tab.SETTINGS)} testId="tab-SETTINGS" />
        </span>
        <ProfileButton profile={p.profile} onClick={p.onProfile} focus={{ requester: lastItem, right: firstItem }} />
      </FocusGroup>
    </div>
  )
}

/** Who is watching, at the end of the bar; opens "Who's watching?" to switch. */
function ProfileButton(p: { profile: ProfileEntity; onClick: () => void; focus: FocusProps }): JSX.Element {
  const label = p.profile.name + ', ' + t('switch_profile')
  return (
    <div className={css.profileAt}>
      <Tile onClick={p.onClick} shape={12} scale={1} ring={false} focusRing={12} color="transparent" focusedColor="transparent" focus={p.focus} className={css.profile} testId="profile-button">
        <div aria-label={label}>
          <Avatar avatar={p.profile.avatar} color={p.profile.color} size={40} name={p.profile.name} />
        </div>
      </Tile>
    </div>
  )
}

/** The logo doubles as the switch between everything and one streaming service. */
function ScopeButton(p: { scope: Service | null; onClick: () => void; focus: FocusProps }): JSX.Element {
  const c = useContainer()
  useFlow(c.trends.logos)
  const logo = serviceLogoOf(c, p.scope, 'w92')
  return (
    <Focusable className={css.scope} focus={p.focus} onClick={p.onClick} aria-label={t('choose_service')} data-testid="scope-button">
      <div className={css.scopeInner}>
        {logo != null ? (
          <Image src={logo} alt={p.scope?.label} scale="crop" className={css.scopeLogo} />
        ) : (
          <DrawableIcon name="ic_logo" size={36} />
        )}
        <SymIcon sym="ExpandMore" size={18} className={css.expand} />
      </div>
    </Focusable>
  )
}

/** Opened from the logo: everything, or one streaming service. Back closes it without changing anything. */
function ScopePicker(p: { current: Service | null; onPick: (s: Service | null) => void }): JSX.Element {
  const c = useContainer()
  const services = useProduce<Service[]>([], () => c.catalog.services(), [])
  useFlow(c.trends.logos)
  const start = useFocusRequester()
  useLaunched(
    async (s) => {
      await s.delay(80)
      start.requestFocus()
    },
    [services.length],
  )
  const cells: ReactNode[] = [
    <div key="all" className={css.cell}>
      <Tile
        onClick={() => p.onPick(null)}
        shape={23}
        scale={1}
        ring={false}
        focusRing={23}
        color="var(--ink-accent)"
        focusedColor="var(--ink-accent)"
        focus={p.current == null ? { requester: start } : undefined}
        className={css.everything}
        testId="scope-everything"
      >
        <DrawableIcon name="ic_logo" size={88} />
      </Tile>
      <div className={'text-labelMedium ' + css.cellLabel + (p.current == null ? ' ' + css.current : '')}>{t('everything')}</div>
    </div>,
  ]
  services.forEach((s) =>
    cells.push(
      <div key={s.name} className={css.cell} data-testid={'scope-' + s.name}>
        <div className={css.serviceAt}>
          <ServiceCard service={s} logo={serviceLogoOf(c, s)} onClick={() => p.onPick(s)} focus={p.current === s ? { requester: start } : undefined} />
        </div>
        <div className={'text-labelMedium ' + css.cellLabel + (p.current === s ? ' ' + css.current : '')}>{s.label}</div>
      </div>,
    ),
  )
  return (
    <div className={css.fill + ' ' + css.scrim} data-testid="scope-picker">
      <div className={css.picker}>
        <div className={'text-titleLarge ' + css.pickerTitle}>{t('what_to_watch')}</div>
        <FocusGroup className={css.grid}>{cells}</FocusGroup>
      </div>
    </div>
  )
}

/** What is in the catalog with one actor, opened from the cast on a title's page. */
function PersonTitles(p: { args: BrowseArgs; nav: Nav; focus: FocusRequester; back: FocusRequester }): JSX.Element | null {
  const c = useContainer()
  const [cards, setCards] = useState<Card[] | null>(null)
  useLaunched(
    async (s) => {
      let keys: string[] = []
      try {
        keys = await s.guard(c.trends.personTitles(p.args.person ?? 0))
      } catch (e) {
        s.ensureActive()
      }
      const found = await s.guard(c.catalog.byKeys(keys))
      const out: Card[] = []
      for (const k of keys) {
        const f = found.get(k)
        if (f) out.push(f)
      }
      setCards(out)
    },
    [p.args],
  )
  return cards != null ? <BrowseScreen args={p.args} nav={p.nav} focus={p.focus} fixed={cards} back={p.back} /> : null
}

/** The films of one film series, in the order they came out. */
function SeriesFilms(p: { args: BrowseArgs; nav: Nav; focus: FocusRequester; back: FocusRequester }): JSX.Element | null {
  const c = useContainer()
  const [found, setFound] = useState<[string, Card[]] | null>(null)
  useLaunched(
    async (s) => {
      setFound(await s.guard(c.recommender.seriesFilms(p.args.series ?? 0)))
    },
    [p.args],
  )
  const name = found?.[0]
  const args = useMemo(() => new BrowseArgs(name ?? '', p.args.query, p.args.filters, p.args.person, p.args.series, p.args.calendar), [name]) // eslint-disable-line react-hooks/exhaustive-deps
  return found != null ? <BrowseScreen args={args} nav={p.nav} focus={p.focus} fixed={found[1]} back={p.back} /> : null
}

function MyList(p: { nav: Nav; focus: FocusRequester }): JSX.Element | null {
  const c = useContainer()
  const version = useFlow(c.library.version)
  const [cards, setCards] = useState<Card[] | null>(null)
  useLaunched(
    async (s) => {
      setCards(await s.guard(c.library.myList()))
    },
    [version],
  )
  const args = useMemo(() => new BrowseArgs(t('tab_my_list'), new TitleQuery()), [])
  return cards != null ? <BrowseScreen args={args} nav={p.nav} focus={p.focus} fixed={cards} /> : null
}

/**
 * Small note while an update asked for in Settings runs. Background updates show nothing: they also run
 * while the TV is off, and Settings shows when the catalog was last updated.
 */
function SyncBadge(): JSX.Element | null {
  const c = useContainer()
  const state = useFlow(c.sync.state)
  if (!(state instanceof SyncState.Running) || !state.shown) return null
  return <div className={'text-labelLarge ' + css.syncBadge}>{t('catalog_updating', Math.floor(state.progress * 100))}</div>
}
