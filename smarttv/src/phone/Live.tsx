import { memo, useEffect, useMemo, useRef, useState } from 'react'
import type { Airing, ProgrammeEntity } from '../data/db/Entities'
import type { LiveChannel, Snapshot } from '../data/LiveChannels'
import { useFlow, useLaunched, useScope } from '../kit/hooks'
import { Playback } from '../player/Playback'
import { useContainer } from '../ui/Components'
import { continueWatching } from '../ui/LiveHome'
import { t } from '../ui/Texts'
import { Chip, Empty, Icon, Loading, Scroller } from './parts'
import css from './Live.module.css'

/** How many lines are drawn first, and how many more each time the end of the list comes near. */
const CHUNK = 60
const FAVORITES = 'fav'
const ALL = 'all'

/** A time in the phone's own locale ("20:30" or "8:30 PM"). */
const clock = (ms: number): string => new Date(ms).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })

/**
 * The Live TV tab. The TV app shows programmes first; with a finger the clearest is the channel list with what
 * is on each channel: a line per channel (logo, name, the programme on now with how far it is, what comes next)
 * under chips that choose the category. A tap plays the channel; the star keeps it as a favourite.
 */
export function LiveTab(p: { toTop: number }): JSX.Element {
  const c = useContainer()
  const favorites = useFlow(c.liveSession.state.favorites)
  const catalogVersion = useFlow(c.sync.version)
  const liveVersion = useFlow(c.liveLibrary.version)
  const [pick, setPick] = useState(ALL)
  const [shown, setShown] = useState(CHUNK)
  const mark = useRef<HTMLHeadingElement | null>(null)
  const now = useMinute(mark)
  const data = useLiveData(catalogVersion, liveVersion, now)

  const snap = data?.snap ?? null
  const favs = useMemo(() => (snap ? snap.all.filter((ch) => favorites.has(ch.family)) : []), [snap, favorites])
  // A chosen category that is gone (the last favourite removed, a new catalog) falls back to all channels.
  const choice = pick === FAVORITES ? (favs.length > 0 ? FAVORITES : ALL) : pick === ALL || snap?.group(pick) ? pick : ALL
  const channels = useMemo(() => {
    if (!snap) return []
    return choice === FAVORITES ? favs : choice === ALL ? snap.all : (snap.group(choice)?.channels ?? [])
  }, [snap, favs, choice])
  const recent = useMemo(() => (snap && data ? continueWatching(snap, data.history) : []), [snap, data])

  const chooseChip = (id: string) => {
    setPick(id)
    setShown(CHUNK)
  }

  return (
    <Scroller tabs toTop={p.toTop}>
      <h1 ref={mark} className={css.title}>{t('tab_live')}</h1>
      {data == null || snap == null ? (
        <Loading />
      ) : snap.all.length === 0 ? (
        <Empty text={t('no_channels')} />
      ) : (
        <>
          {recent.length > 0 ? (
            <section>
              <h2 className={css.heading}>{t('continue_watching')}</h2>
              <div className={css.recent}>
                {recent.map((ch) => (
                  <button key={ch.family} className={css.recentTile} onClick={() => Playback.live(ch.main.id)}>
                    <span className={css.recentLogo}>
                      <Logo ch={ch} />
                    </span>
                    <span className={css.recentName}>{ch.name}</span>
                  </button>
                ))}
              </div>
            </section>
          ) : null}
          <div className={css.chips}>
            {favs.length > 0 ? <Chip label={t('favorites')} on={choice === FAVORITES} onTap={() => chooseChip(FAVORITES)} /> : null}
            <Chip label={t('all_channels')} on={choice === ALL} onTap={() => chooseChip(ALL)} />
            {snap.groups.map((g) => (
              <Chip key={g.id} label={g.name} on={choice === g.id} onTap={() => chooseChip(g.id)} />
            ))}
          </div>
          <ul className={css.list}>
            {channels.slice(0, shown).map((ch) => (
              <ChannelLine key={ch.family} ch={ch} airing={data.onNow.get(ch.family) ?? null} favorite={favorites.has(ch.family)} now={now} />
            ))}
          </ul>
          {shown < channels.length ? <More key={shown} onNear={() => setShown((n) => n + CHUNK)} /> : null}
        </>
      )}
    </Scroller>
  )
}

/**
 * The time in whole minutes, moving on every minute while the tab is shown (the tabs stay mounted when hidden:
 * [mark] has no box then): what "now" is for the lines.
 */
function useMinute(mark: { current: HTMLElement | null }): number {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 60_000))
  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible' && mark.current?.offsetParent) setNow(Math.floor(Date.now() / 60_000))
    }, 20_000)
    return () => window.clearInterval(id)
  }, [mark])
  return now
}

interface LiveData {
  snap: Snapshot
  onNow: Map<string, Airing>
  history: Awaited<ReturnType<ReturnType<typeof useContainer>['liveLibrary']['recentChannels']>>
}

/** The channels, what is on each (one query for all of them), and the channels watched last; again when the catalog, the history or the minute changes. */
function useLiveData(catalogVersion: number, liveVersion: number, minute: number): LiveData | null {
  const c = useContainer()
  const [data, setData] = useState<LiveData | null>(null)
  useLaunched(
    async (s) => {
      const snap = await s.guard(c.live.snapshot())
      const onNow = new Map<string, Airing>()
      for (const a of await s.guard(c.db.channels().onNow(Date.now()))) {
        const ch = snap.byFamily.get(a.family) ?? snap.of(a.channelId)
        if (ch) onNow.set(ch.family, a)
      }
      const history = await s.guard(c.liveLibrary.recentChannels(15))
      setData({ snap, onNow, history })
    },
    [c, catalogVersion, liveVersion, minute],
  )
  return data
}

/** An invisible mark below the list: when it comes near the screen, the next lines are drawn. */
function More(p: { onNear: () => void }): JSX.Element {
  const el = useRef<HTMLDivElement | null>(null)
  const onNear = useRef(p.onNear)
  onNear.current = p.onNear
  useEffect(() => {
    const node = el.current
    if (!node) return
    const watch = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && onNear.current(), { rootMargin: '800px 0px' })
    watch.observe(node)
    return () => watch.disconnect()
  }, [])
  return <div ref={el} className={css.more} />
}

/** The channel's logo, or the first letters of its name on the tile when it has none (or it does not load). */
function Logo(p: { ch: LiveChannel }): JSX.Element {
  const [broken, setBroken] = useState(false)
  const letters = p.ch.name.replace(/[^\p{L}\p{N} ]/gu, '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase()
  if (p.ch.logo && !broken) return <img className={css.logo} src={p.ch.logo} alt="" loading="lazy" onError={() => setBroken(true)} />
  return <span className={css.letters}>{letters || p.ch.name.slice(0, 2)}</span>
}

/**
 * One channel. What comes next is asked of the guide only once the line is on screen (or nearly), so a provider
 * with thousands of channels does not make thousands of guide calls.
 */
const ChannelLine = memo(function ChannelLine(p: { ch: LiveChannel; airing: Airing | null; favorite: boolean; now: number }): JSX.Element {
  const c = useContainer()
  const scope = useScope()
  const li = useRef<HTMLLIElement | null>(null)
  const [near, setNear] = useState(false)
  const [next, setNext] = useState<ProgrammeEntity | null>(null)
  const airing = p.airing
  const stop = airing?.stop ?? 0
  useEffect(() => {
    const node = li.current
    if (!node) return
    const watch = new IntersectionObserver((e) => setNear(e.some((x) => x.isIntersecting)), { rootMargin: '300px 0px' })
    watch.observe(node)
    return () => watch.disconnect()
  }, [])
  useLaunched(
    async (s) => {
      if (!near) return
      const from = Date.now()
      const list = await s.guard(c.epg.upcoming(p.ch.main, 3, from))
      const after = stop > from ? stop : from
      setNext(list.find((it) => it.start >= after - 1000) ?? null)
    },
    [near, c, p.ch, stop, p.now],
  )
  const nowMs = p.now * 60_000
  const done = airing && airing.stop > airing.start ? Math.min(1, Math.max(0, (Math.max(nowMs, Date.now()) - airing.start) / (airing.stop - airing.start))) : 0
  return (
    <li ref={li} className={css.line}>
      <button className={css.play} onClick={() => Playback.live(p.ch.main.id)}>
        <span className={css.logoTile}>
          <Logo ch={p.ch} />
        </span>
        <span className={css.text}>
          <span className={css.name}>{p.ch.name}</span>
          {airing ? (
            <>
              <span className={css.now}>{airing.title}</span>
              <span className={css.bar}>
                <span className={css.barFill} style={{ width: Math.round(done * 100) + '%' }} />
              </span>
              <span className={css.times}>{clock(airing.start) + ' – ' + clock(airing.stop)}</span>
            </>
          ) : null}
          {next ? <span className={css.next}>{t('up_next', clock(next.start), next.title)}</span> : null}
        </span>
      </button>
      <button
        className={css.star}
        aria-pressed={p.favorite}
        aria-label={t(p.favorite ? 'remove_favorite' : 'add_favorite')}
        onClick={() => scope.launch(async () => void (await c.library.toggleFavorite(p.ch.copies)))}
      >
        <Icon sym="Star" size={24} filled={p.favorite} />
      </button>
    </li>
  )
})
