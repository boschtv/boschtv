import { useContext, useEffect, useMemo, useState } from 'react'
import type { Airing } from '../data/db/Entities'
import type { LiveChannel } from '../data/LiveChannels'
import type { LiveSport } from '../data/sport/LiveSport'
import { EventState, Sport } from '../data/sport/Model'
import type { FilmArt } from '../data/Trends'
import { take } from '../kit/collections'
import { Playback } from '../player/Playback'
import { dayTime, hm } from '../player/TimelineClock'
import { useContainer } from '../ui/Components'
import { GuideImages } from '../ui/GuideImage'
import {
  ChannelTile, languageName, liveTap, LocalMatches, MatchTile, matchOfIn, ProgrammeTile, repeatOfIn, scoreLine, ShortcutTile, tileText, useLiveRows, useTileMenu,
  type LiveItem, type LiveRowData,
} from '../ui/LiveHome'
import { format, t, Texts } from '../ui/Texts'
import { Hero, HeroButton, HeroSlide, type HeroPicture } from './Hero'
import { useNav } from './nav'
import { Button, Empty, Icon, Loading, Progress, Row, Scroller, Sheet, SheetLine, TabTop, useHold } from './parts'
import css from './Live.module.css'

/**
 * The Live TV tab: the TV app's Live TV page for a finger. The same rows, in the same order, with the same
 * titles (useLiveRows: the TV's own code), with the first of them big at the top as the TV's big picture
 * shows it before the remote moves. A tap does what OK does on the TV (liveTap); holding a tile opens what
 * holding OK opens there (useTileMenu).
 */
export function LiveTab(p: { toTop: number }): JSX.Element {
  const c = useContainer()
  const nav = useNav()
  const { rows, list, sport, repeats, favorites } = useLiveRows()
  const [scrolled, setScrolled] = useState(false)
  const [menuOf, setMenuOf] = useState<LiveItem | null>(null)
  const [versionsOf, setVersionsOf] = useState<LiveSport.Match | null>(null)

  const watch = (ch: LiveChannel) => Playback.live(ch.main.id)
  const page = (ch: LiveChannel, a: Airing, art: FilmArt | null = null) => nav.open({ kind: 'programme', ch, a, art })
  const open = (it: LiveItem) => {
    const tap = liveTap(it)
    if (tap == null) return
    if (tap.kind === 'watch') watch(tap.ch)
    else if (tap.kind === 'replay') Playback.liveReplay(tap.ch.main.id, tap.start)
    else if (tap.kind === 'page') page(tap.ch, tap.a, it instanceof ProgrammeTile ? it.art : null)
    else if (tap.kind === 'versions') setVersionsOf(tap.m)
    // The phone's own search looks through live TV too.
    else if (tap.kind === 'search') nav.setTab('search')
    // The guide and the channel list are pages: nothing plays (the line has one stream) until a tap there.
    else nav.open({ kind: tap.kind })
  }
  // The top: the first few of the first row (the TV's big picture shows its first before the remote moves).
  const featured = useMemo(() => (rows?.[0]?.items ?? []).filter(heroItem).slice(0, 5), [rows])

  return (
    <Scroller tabs toTop={p.toTop} onScroll={(top) => setScrolled(top > 8)}>
      <LocalMatches.Provider value={sport}>
        <TabTop title={t('tab_live')} scrolled={scrolled} />
        {rows == null ? (
          <Loading />
        ) : (
          <div data-testid="live-home">
            {featured.length > 0 ? (
              <Hero testId="live-featured">
                {featured.map((it) => (
                  <LiveSlide key={it.key} item={it} onOpen={open} onPage={page} />
                ))}
              </Hero>
            ) : null}
            {rows.length === 0 ? <Empty text={t('no_channels')} /> : null}
            {list.map((row) => (
              <LiveRow key={row.id} row={row} favorites={favorites} repeats={repeats} onTap={open} onHold={setMenuOf} />
            ))}
          </div>
        )}
        {menuOf != null ? (
          <TileSheet
            item={menuOf}
            favorites={favorites}
            onClose={() => setMenuOf(null)}
            onWatch={watch}
            onReplay={(ch, start) => Playback.liveReplay(ch.main.id, start)}
            onPage={(ch, a) => page(ch, a, menuOf instanceof ProgrammeTile ? menuOf.art : null)}
            onVersions={setVersionsOf}
          />
        ) : null}
        {versionsOf != null ? (
          <VersionsSheet
            m={versionsOf}
            onClose={() => setVersionsOf(null)}
            onPick={(v) => {
              setVersionsOf(null)
              watch(v.channel)
            }}
          />
        ) : null}
      </LocalMatches.Provider>
    </Scroller>
  )
}

/** "LIVE": as on the TV's tiles. */
export function LiveBadge(): JSX.Element {
  return <span className={css.live}>{t('live_badge')}</span>
}

/**
 * A picture of the TV guide, the size it is shown ([width] pixels across): [wide] for a wide frame (the
 * picture's wide version where the guide has one), else the picture as it is. It loads as it comes near the
 * screen; one that does not load leaves the tile's own background.
 */
export function GuidePicture(p: { url: string | null | undefined; wide: boolean; width: number; className?: string }): JSX.Element | null {
  const choices = useMemo(() => GuideImages.choices(p.url, p.wide, p.width), [p.url, p.wide, p.width])
  const [at, setAt] = useState(0)
  useEffect(() => setAt(0), [choices])
  const src = choices[at]
  if (src === undefined) return null
  return (
    <img
      className={css.fill + (p.className ? ' ' + p.className : '')}
      src={src}
      alt=""
      loading="lazy"
      decoding="async"
      draggable={false}
      onError={() => {
        if (at < choices.length - 1 && GuideImages.notThere()) GuideImages.noSuch(src)
        setAt(at + 1)
      }}
    />
  )
}

/** How far [a] is, 0 to 1. */
function done(a: { start: number; stop: number }, now: number): number {
  return Math.min(1, Math.max(0, (now - a.start) / Math.max(a.stop - a.start, 1)))
}

/**
 * The first tile of the first row, big: what the TV's big picture shows before the remote moves. Its picture,
 * LIVE, the channel and the time, what it is, and Watch (or what a tap on its tile does) and its page.
 */
/** What can be at the top: a channel, a programme or a match (not a shortcut such as the guide). */
function heroItem(it: LiveItem): boolean {
  return it instanceof ChannelTile || it instanceof ProgrammeTile || it instanceof MatchTile
}

function LiveSlide(p: { item: LiveItem; onOpen: (it: LiveItem) => void; onPage: (ch: LiveChannel, a: Airing, art: FilmArt | null) => void }): JSX.Element | null {
  const { item } = p
  const matches = useContext(LocalMatches)
  const now = Date.now()
  let ch: LiveChannel | null = null
  let a: Airing | null = null
  let art: FilmArt | null = null
  if (item instanceof ChannelTile) {
    ch = item.ch
    a = item.now
  } else if (item instanceof ProgrammeTile) {
    ch = item.ch
    a = item.a
    art = item.art
  } else if (item instanceof MatchTile) ch = item.m.best.channel
  if (ch == null) return null
  const chan = ch
  const match = item instanceof MatchTile ? item.m : matchOfIn(matches, item)
  const live = a != null ? a.start <= now && a.stop > now : match != null && match.onAir(now)
  const e = match?.event ?? null
  const name =
    e != null && e.sport === Sport.SOCCER && e.home != null && e.away != null ? e.home.name + '  ' + scoreLine(match!) + '  ' + e.away.name
    : e != null ? e.title
    : a?.title ?? chan.name
  const pictures: HeroPicture[] = (art?.backdrop ? [art.backdrop] : GuideImages.choices(a?.image, true, 1280)).map((url) => ({ url, named: false }))
  const when = a != null ? dayTime(a.start) + ' – ' + hm(a.stop) : e != null && e.state === EventState.LIVE && e.clock.trim() !== '' ? e.clock : null
  const meta = [
    a?.episode, a?.subtitle, a?.categories != null ? take(a.categories.split('|'), 2).join(', ') : null, a?.year != null ? String(a.year) : null,
    art != null && art.rating > 0 ? format(Texts.language, '★ %.1f', [art.rating]) : null, e?.leagueName,
  ].filter((x): x is string => x != null && x.trim() !== '')
  const tap = liveTap(item, now)
  const plays = tap != null && tap.kind !== 'page'
  const logo = chan.logo != null && chan.logo.trim() !== '' ? chan.logo : null
  return (
    <HeroSlide
      pictures={pictures}
      name={name}
      eyebrow={
        <>
          {live ? <LiveBadge /> : null}
          <span>{[name !== chan.name ? chan.name : null, when].filter((x): x is string => x != null).join(' · ')}</span>
        </>
      }
      meta={meta.join(' · ')}
      progress={live && a != null ? done(a, now) : null}
      corner={logo}
      onTap={() => (a != null ? p.onPage(chan, a, art) : p.onOpen(item))}
    >
      {plays ? <HeroButton main icon={<Icon sym="PlayArrow" size={20} />} label={t('watch')} onTap={() => p.onOpen(item)} /> : null}
      {a != null ? <HeroButton main={!plays} icon={<Icon sym="Info" size={20} />} label={t('about_programme')} onTap={() => p.onPage(chan, a!, art)} /> : null}
    </HeroSlide>
  )
}

/** A row of the Live TV page, moved sideways with a finger. */
function LiveRow(p: {
  row: LiveRowData
  favorites: ReadonlySet<string>
  repeats: readonly LiveSport.Repeat[]
  onTap: (it: LiveItem) => void
  onHold: (it: LiveItem) => void
}): JSX.Element {
  const { row } = p
  return (
    <div className={css.row} data-testid={'live-row-' + row.id}>
      <Row title={row.title}>
        {row.items.map((it) =>
          row.posters && it instanceof ProgrammeTile ? (
            <FilmPoster key={it.key} item={it} onTap={p.onTap} onHold={p.onHold} />
          ) : (
            <LiveTile key={it.key} item={it} favorite={it instanceof ChannelTile && p.favorites.has(it.ch.family)} repeats={p.repeats} onTap={p.onTap} onHold={p.onHold} />
          ),
        )}
      </Row>
    </div>
  )
}

/** A channel, a programme, a match or a way into the guide: its picture, with its title and a line under it. */
function LiveTile(p: { item: LiveItem; favorite: boolean; repeats: readonly LiveSport.Repeat[]; onTap: (it: LiveItem) => void; onHold: (it: LiveItem) => void }): JSX.Element {
  const { item } = p
  const matches = useContext(LocalMatches)
  const match = matchOfIn(matches, item)
  const repeat = item instanceof ChannelTile || item instanceof ProgrammeTile ? repeatOfIn(p.repeats, item, null) : null
  const hold = useHold(() => p.onHold(item))
  const now = Date.now()
  const { title, line } = tileText(item, match, repeat)
  let content: JSX.Element
  if (item instanceof ChannelTile) {
    // What is on now, as the guide pictures it, the channel a small mark on it; without a picture, the logo large.
    const logo = item.ch.logo != null && item.ch.logo.trim() !== '' ? item.ch.logo : null
    content = (
      <>
        {item.now?.image ? (
          <>
            <GuidePicture url={item.now.image} wide width={640} />
            <div className={css.shade} />
            <span className={css.logoPill}>{logo != null ? <img src={logo} alt="" /> : item.ch.name}</span>
          </>
        ) : logo != null ? (
          <img className={css.logoLarge} src={logo} alt="" loading="lazy" />
        ) : (
          <span className={css.logoName}>{item.ch.name}</span>
        )}
        {p.favorite ? (
          <span className={css.star}>
            <Icon sym="Star" size={16} filled />
          </span>
        ) : null}
        {item.now != null ? <Progress value={done(item.now, now)} className={css.progress} /> : null}
      </>
    )
  } else if (item instanceof ProgrammeTile) {
    const a = item.a
    const logo = a.logo != null && a.logo.trim() !== '' ? a.logo : null
    const live = a.start <= now && a.stop > now
    content = (
      <>
        {a.image ? <GuidePicture url={a.image} wide width={640} /> : logo != null ? <img className={css.logoMid} src={logo} alt="" loading="lazy" /> : null}
        <span className={css.tags}>{live ? <LiveBadge /> : <span className={css.tag}>{item.missed ? t('watch_back') : dayTime(a.start)}</span>}</span>
        {a.image && logo != null ? <img className={css.logoCorner} src={logo} alt="" loading="lazy" /> : null}
        {live ? <Progress value={done(a, now)} className={css.progress} /> : null}
      </>
    )
  } else if (item instanceof ShortcutTile) {
    content = (
      <span className={css.shortcut}>
        <Icon sym={item.search ? 'Search' : item.guide ? 'Calendar' : 'List'} size={30} filled />
        <span>{t(item.search ? 'search' : item.guide ? 'tv_guide' : 'all_channels')}</span>
      </span>
    )
  } else {
    const e = item.m.event
    content = (
      <>
        <span className={css.match}>
          {e.sport === Sport.SOCCER ? (
            <>
              <Crest url={e.home?.logo} />
              <span className={css.score}>{scoreLine(item.m)}</span>
              <Crest url={e.away?.logo} />
            </>
          ) : (
            <span className={css.f1}>F1</span>
          )}
        </span>
        <span className={css.tags}>
          {e.state === EventState.LIVE ? (
            <>
              <LiveBadge />
              {e.clock.trim() !== '' ? <span className={css.tag}>{e.clock}</span> : null}
            </>
          ) : (
            <span className={css.tag}>{e.leagueName}</span>
          )}
        </span>
      </>
    )
  }
  const menu = item instanceof ShortcutTile ? {} : hold
  return (
    <button className={css.tile} onClick={() => p.onTap(item)} data-key={item.key} {...menu}>
      <span className={css.picture + (item instanceof ShortcutTile ? ' ' + css.shortcutBg : item instanceof MatchTile ? ' ' + css.matchBg : '')}>
        {content}
        {match != null && !(item instanceof MatchTile) ? <MatchBand m={match} /> : null}
      </span>
      <span className={css.title}>{title}</span>
      {line != null && line.trim() !== '' ? <span className={css.line}>{line}</span> : null}
    </button>
  )
}

/** A film on TV as a poster, when it is on written on it, the channel and rating under it. */
function FilmPoster(p: { item: ProgrammeTile; onTap: (it: LiveItem) => void; onHold: (it: LiveItem) => void }): JSX.Element {
  const { item } = p
  const a = item.a
  const hold = useHold(() => p.onHold(item))
  const now = Date.now()
  const onAir = a.start <= now && a.stop > now
  const poster = item.art?.poster ?? null
  return (
    <button className={css.posterTile} onClick={() => p.onTap(item)} data-key={item.key} aria-label={a.title} {...hold}>
      <span className={css.poster}>
        {poster != null ? (
          <img className={css.fill} src={poster} alt="" loading="lazy" decoding="async" draggable={false} />
        ) : (
          <>
            <GuidePicture url={a.image} wide={false} width={480} />
            <span className={css.posterShade} />
            <span className={css.posterTitle}>{a.title}</span>
          </>
        )}
        <span className={css.tags}>{onAir ? <LiveBadge /> : <span className={css.tag}>{dayTime(a.start)}</span>}</span>
        {onAir ? <Progress value={done(a, now)} className={css.progress} /> : null}
      </span>
      <span className={css.line}>{item.ch?.name ?? a.channelName}</span>
      {item.art != null && item.art.rating > 0 ? <span className={css.rating}>{format(Texts.language, '★ %.1f', [item.art.rating])}</span> : null}
    </button>
  )
}

/** Crests and score over a channel's or programme's picture while it shows a match. */
function MatchBand(p: { m: LiveSport.Match }): JSX.Element {
  const e = p.m.event
  return (
    <span className={css.band}>
      {e.sport === Sport.SOCCER ? (
        <>
          <Crest url={e.home?.logo} small />
          <span>{scoreLine(p.m)}</span>
          <Crest url={e.away?.logo} small />
        </>
      ) : (
        <span>{e.f1?.name ?? e.leagueName}</span>
      )}
      {e.state === EventState.LIVE && e.clock.trim() !== '' ? <span className={css.clock}>{e.clock}</span> : null}
    </span>
  )
}

function Crest(p: { url: string | null | undefined; small?: boolean }): JSX.Element {
  const cls = p.small ? css.crestSmall : css.crest
  return p.url ? <img className={cls} src={p.url} alt="" loading="lazy" /> : <span className={cls} />
}

/** Holding a tile: everything that can be done with it, the TV's menu (useTileMenu) as a sheet. */
function TileSheet(p: {
  item: LiveItem
  favorites: ReadonlySet<string>
  onClose: () => void
  onWatch: (ch: LiveChannel) => void
  onReplay: (ch: LiveChannel, start: number) => void
  onPage: (ch: LiveChannel, a: Airing) => void
  onVersions: (m: LiveSport.Match) => void
}): JSX.Element | null {
  const menu = useTileMenu(p.item, p.favorites, { done: p.onClose, watch: p.onWatch, replay: p.onReplay, page: p.onPage, versions: p.onVersions })
  const missing = menu == null
  const close = p.onClose
  useEffect(() => {
    if (missing) close()
  }, [missing, close])
  if (menu == null) return null
  return (
    <Sheet title={menu.title} subtitle={menu.subtitle} onClose={p.onClose}>
      {menu.acts.map((act, i) => (
        <SheetLine key={act.label + '/' + i} icon={act.icon} label={act.label} on={act.switches ? act.on : null} onTap={act.run} testId="menu-line" />
      ))}
    </Sheet>
  )
}

/** One match on several channels: which one to watch, the viewer's own language first. */
function VersionsSheet(p: { m: LiveSport.Match; onClose: () => void; onPick: (v: LiveSport.Version) => void }): JSX.Element {
  const { m } = p
  const now = Date.now()
  return (
    <Sheet title={m.event.title} subtitle={m.unsure ? t('channel_unsure_long') : m.event.leagueName} onClose={p.onClose}>
      {m.versions.map((v, i) => (
        <SheetLine
          key={v.channel.family + '/' + i}
          icon={v.start <= now && v.stop > now ? 'PlayArrow' : 'LiveTv'}
          label={[v.channel.name, languageName(v.language)].filter((x): x is string => x != null).join(' ')}
          onTap={() => p.onPick(v)}
        />
      ))}
    </Sheet>
  )
}
