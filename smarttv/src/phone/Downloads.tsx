import { useEffect, useMemo, useState } from 'react'
import { Genre } from '../core/Taxonomy'
import { maskHas } from '../core/Kt'
import { backdrop } from '../data/Catalog'
import { KIND_MOVIE, type EpisodeEntity, type TitleEntity } from '../data/db/Entities'
import { ContentIds, type ProgressEntity } from '../data/db/UserDatabase'
import { USER_AGENT } from '../data/xtream/Xtream'
import type { AppContainer } from '../App'
import { useFlow, useLaunched } from '../kit/hooks'
import { orNull } from '../kit/scope'
import { downloads, type Download, type DownloadInfo } from '../platform/downloads'
import { Playback } from '../player/Playback'
import { copiesOf } from '../player/PlayerActivity'
import { useContainer } from '../ui/Components'
import { duration } from '../ui/Format'
import { format, plural, t, Texts } from '../ui/Texts'
import { useNav } from './nav'
import { Empty, firstPicture, PageBar, PhoneIcon, Picture, Progress, Scroller, Sheet, SheetLine, TabTop } from './parts'
import css from './Downloads.module.css'

/* ---------- keeping ---------- */

/** A picture as text, to go with the file: without internet there is no other. */
async function kept(url: string | null, width: number): Promise<string | null> {
  if (url === null) return null
  // TMDB has every picture in steps of width: a small one is enough here.
  const small = url.replace(/(image\.tmdb\.org\/t\/p\/)[a-z0-9]+\//, '$1w' + width + '/')
  return orNull(async () => {
    const answer = await fetch(small)
    const blob = await answer.blob()
    if (!answer.ok || blob.size > 400_000 || blob.type.indexOf('image/') !== 0) return null
    return new Promise<string | null>((done) => {
      const reader = new FileReader()
      reader.onload = () => done(String(reader.result))
      reader.onerror = () => done(null)
      reader.readAsDataURL(blob)
    })
  })
}

/** Keeps a film: the file Play would play. */
async function keepFilm(c: AppContainer, x: TitleEntity): Promise<void> {
  const src = c.prefs.source.value
  const all = c.catalog.allVersions(x)
  const saved = await c.library.progress(ContentIds.movie(x.key))
  const id = [saved?.streamId ?? null, Playback.startVersion(c.catalog, x)].find((it) => it !== null && all.some((v) => v.streamId === it)) ?? x.sourceId
  const container = all.find((v) => v.streamId === id)?.container ?? x.container
  const same = all.map((v) => downloads.keyOf(src.movie(v.streamId, v.container))).filter((k): k is string => k !== null)
  downloads.add(src.movie(id, container), USER_AGENT, {
    subscription: c.subscription, titleKey: x.key, name: x.name, line: x.year?.toString() ?? '', genres: x.genres,
    streamId: id, container, episodeId: null, season: 0, number: 0, durationSecs: x.durationSecs,
    poster: await kept(firstPicture(x.poster), 342), still: await kept(firstPicture(backdrop(x)), 780), same,
  })
}

/** Keeps episodes, in their order: of each the file Play would play. */
async function keepEpisodes(c: AppContainer, x: TitleEntity, episodes: readonly EpisodeEntity[]): Promise<void> {
  const src = c.prefs.source.value
  const pick = Playback.startVersion(c.catalog, x)
  const poster = await kept(firstPicture(x.poster), 342)
  for (const e of episodes) {
    const copies = pick === null ? null : await copiesOf(c, e)
    const file = copies?.find((it) => it.listing === pick) ?? e
    const same = [e, ...(copies ?? [])].map((it) => downloads.keyOf(src.episode(it.id, it.container))).filter((k): k is string => k !== null)
    downloads.add(src.episode(file.id, file.container), USER_AGENT, {
      subscription: c.subscription, titleKey: x.key, name: x.name, line: e.name, genres: x.genres,
      streamId: null, container: null, episodeId: e.id, season: e.season, number: e.number, durationSecs: e.durationSecs,
      poster, still: await kept(firstPicture(e.image, backdrop(x)), 500), same,
    })
  }
}

/** Plays what is kept, on from where it was. */
function play(d: Download): void {
  if (d.info.episodeId !== null) Playback.title(d.info.titleKey, d.info.episodeId)
  else Playback.title(d.info.titleKey, null, d.info.streamId, d.info.container)
}

/** What is kept for the profile in use: a child's sees children's titles only. */
function useDownloads(): readonly Download[] {
  const c = useContainer()
  const kids = useFlow(c.profiles.active)?.kids ?? false
  const { items } = useFlow(downloads.list)
  return useMemo(() => items.filter((d) => d.info.subscription === c.subscription && (!kids || maskHas(d.info.genres, Genre.KIDS.bit))), [items, kids, c])
}

const size = (bytes: number): string =>
  bytes >= 1e9 ? format(Texts.language, '%.1f GB', [bytes / 1e9]) : Math.round(bytes / 1e6) + ' MB'

const share = (d: Download): number => (d.state === 'done' ? 1 : d.total > 0 ? Math.min(1, d.bytes / d.total) : 0)

/** How a download stands, in a few words. */
function status(d: Download, held: boolean): string {
  if (d.state === 'done') return size(d.bytes)
  if (d.state === 'failed') return t('download_failed')
  if (held) return t('download_held')
  if (d.state === 'waiting') return t('download_waiting')
  return d.total > 0 ? t('downloading_pct', Math.floor(share(d) * 100)) + ' · ' + size(d.total) : size(d.bytes)
}

/* ---------- on a title's page ---------- */

/** A download's sign: an arrow, a ring that fills while it comes in, a tick when it is here. */
function Sign(p: { d: Download | undefined; size?: number }): JSX.Element {
  const px = p.size ?? 24
  const d = p.d
  if (d === undefined) return <PhoneIcon name="download" size={px} />
  if (d.state === 'done') return <PhoneIcon name="downloaded" size={px} style={{ color: 'var(--ink-accent-soft)' }} />
  if (d.state === 'failed') return <PhoneIcon name="warning" size={px} style={{ color: '#ff8a80' }} />
  const round = 2 * Math.PI * 9
  return (
    <svg viewBox="0 0 24 24" width={px} height={px} aria-hidden="true" className={css.ring + (d.state === 'loading' && d.total === 0 ? ' ' + css.ringTurns : '')}>
      <circle cx="12" cy="12" r="9" fill="none" stroke="rgba(255,255,255,.22)" strokeWidth="2.4" />
      <circle cx="12" cy="12" r="9" fill="none" stroke="var(--ink-accent-soft)" strokeWidth="2.4" strokeLinecap="round" strokeDasharray={round} strokeDashoffset={round * (1 - Math.max(share(d), d.state === 'loading' ? 0.04 : 0))} transform="rotate(-90 12 12)" />
      <rect x="9.2" y="9.2" width="5.6" height="5.6" rx="1.2" fill="currentColor" />
    </svg>
  )
}

/** What can be done with a download: play it, try again, take it away. */
function DownloadSheet(p: { d: Download; onClose: () => void }): JSX.Element {
  const { d } = p
  const { held } = useFlow(downloads.list)
  const then = (what: () => void) => () => {
    p.onClose()
    what()
  }
  const episode = d.info.episodeId !== null
  return (
    <Sheet title={d.info.name} subtitle={episode ? t('episode_line', d.info.season, d.info.number, status(d, held)) : status(d, held)} onClose={p.onClose}>
      {d.state === 'done' ? <SheetLine icon="PlayArrow" label={t('play')} onTap={then(() => play(d))} /> : null}
      {d.state === 'failed' ? <SheetLine icon="Replay" label={t('download_again')} onTap={then(() => downloads.again(d))} /> : null}
      <SheetLine icon="Delete" label={t(d.state === 'done' ? 'download_delete' : 'download_cancel')} onTap={then(() => downloads.remove(d.key))} testId="download-remove" />
    </Sheet>
  )
}

/** Under Play on a film's page. */
export function FilmDownload(p: { title: TitleEntity }): JSX.Element | null {
  const c = useContainer()
  const [open, setOpen] = useState(false)
  const [asked, setAsked] = useState(false)
  const { held } = useFlow(downloads.list)
  const d = useDownloads().find((it) => it.info.titleKey === p.title.key)
  useEffect(() => setAsked(false), [d === undefined])
  if (!downloads.available || p.title.kind !== KIND_MOVIE) return null
  const label = d === undefined ? t(asked ? 'download_waiting' : 'download') : d.state === 'done' ? t('downloaded') : status(d, held)
  return (
    <>
      <button
        className={css.film}
        data-testid="download-film"
        onClick={() => {
          if (d !== undefined) return setOpen(true)
          if (asked) return
          setAsked(true)
          void orNull(() => keepFilm(c, p.title))
        }}
      >
        <Sign d={d} size={22} />
        <span>{label}</span>
      </button>
      {open && d !== undefined ? <DownloadSheet d={d} onClose={() => setOpen(false)} /> : null}
    </>
  )
}

/** At the end of an episode's line. */
export function EpisodeDownload(p: { title: TitleEntity; e: EpisodeEntity }): JSX.Element | null {
  const c = useContainer()
  const [open, setOpen] = useState(false)
  const d = useDownloads().find((it) => it.info.episodeId === p.e.id)
  if (!downloads.available) return null
  return (
    <>
      <button className={css.episode} aria-label={t(d === undefined ? 'download' : d.state === 'done' ? 'downloaded' : 'download_waiting') + ' · ' + p.e.number} onClick={() => (d !== undefined ? setOpen(true) : void orNull(() => keepEpisodes(c, p.title, [p.e])))}>
        <Sign d={d} />
      </button>
      {open && d !== undefined ? <DownloadSheet d={d} onClose={() => setOpen(false)} /> : null}
    </>
  )
}

/** Above a season's episodes: all of them that are not here yet. */
export function SeasonDownload(p: { title: TitleEntity; episodes: readonly EpisodeEntity[] }): JSX.Element | null {
  const c = useContainer()
  const [busy, setBusy] = useState(false)
  const have = new Set(useDownloads().map((d) => d.info.episodeId))
  const missing = p.episodes.filter((e) => !have.has(e.id))
  if (!downloads.available || missing.length < 2) return null
  return (
    <button
      className={css.season}
      disabled={busy}
      onClick={() => {
        setBusy(true)
        void orNull(() => keepEpisodes(c, p.title, missing)).then(() => setBusy(false))
      }}
    >
      <PhoneIcon name="download" size={20} />
      <span>{t('download_season')}</span>
      <span className={css.seasonCount}>{plural('n_episodes', missing.length)}</span>
    </button>
  )
}

/* ---------- the list ---------- */

/** On the My List tab: the way to what is kept on the phone. */
export function DownloadsCard(): JSX.Element | null {
  const nav = useNav()
  const all = useDownloads()
  const { held } = useFlow(downloads.list)
  if (!downloads.available) return null
  const busy = all.find((d) => d.state === 'loading') ?? all.find((d) => d.state === 'waiting')
  const done = all.filter((d) => d.state === 'done')
  const art = all.map((d) => d.info.poster).filter((x, i, list): x is string => x !== null && list.indexOf(x) === i).slice(0, 3)
  return (
    <button className={css.card} onClick={() => nav.open({ kind: 'downloads' })} data-testid="downloads-card">
      <span className={css.cardIcon}>
        <PhoneIcon name="download" size={24} />
      </span>
      <span className={css.cardText}>
        <span className={css.cardTitle}>{t('downloads')}</span>
        <span className={css.cardLine}>{busy ? busy.info.name + ' · ' + status(busy, held) : done.length > 0 ? plural('n_titles', done.length) + ' · ' + size(done.reduce((n, d) => n + d.bytes, 0)) : t('downloads_empty')}</span>
      </span>
      {art.length > 0 ? (
        <span className={css.cardArt}>
          {art.map((src) => (
            <img key={src.slice(-40)} src={src} alt="" />
          ))}
        </span>
      ) : (
        <PhoneIcon name="chevron" size={22} style={{ opacity: 0.5 }} />
      )}
    </button>
  )
}

/** Everything kept, films and series apart, with how far each was watched. A tap plays it. */
function DownloadedList(): JSX.Element {
  const c = useContainer()
  const all = useDownloads()
  const { free, mobileData, held } = useFlow(downloads.list)
  const version = useFlow(c.library.version)
  const [sheet, setSheet] = useState<string | null>(null)
  const [seen, setSeen] = useState<ReadonlyMap<string, ProgressEntity>>(new Map())
  const titles = Array.from(new Set(all.map((d) => d.info.titleKey)))
  useLaunched(
    async (s) => {
      const rows = await Promise.all(titles.map((k) => s.guard(c.library.progressOf(k))))
      setSeen(new Map(rows.flat().map((it) => [it.contentId, it])))
    },
    [version, titles.join()],
  )
  const opened = all.find((d) => d.key === sheet)
  const progressOf = (i: DownloadInfo): number => {
    const it = seen.get(i.episodeId === null ? ContentIds.movie(i.titleKey) : ContentIds.episode(i.titleKey, i.season, i.number))
    return it === undefined ? 0 : it.finished ? 1 : it.durationMs > 0 ? it.positionMs / it.durationMs : 0
  }
  const line = (d: Download) => {
    const i = d.info
    const episode = i.episodeId !== null
    const watched = progressOf(i)
    return (
      <li key={d.key} className={css.item}>
        <button className={css.itemMain} disabled={d.state !== 'done'} onClick={() => play(d)} data-testid={'download-' + d.state}>
          <span className={css.still}>
            <Picture src={i.still ?? i.poster} />
            {d.state === 'done' ? (
              <span className={css.playMark}>
                <PhoneIcon name="play" size={20} />
              </span>
            ) : null}
            {watched > 0 ? <Progress value={watched} className={css.watched} /> : null}
          </span>
          <span className={css.itemText}>
            <span className={css.itemName}>{episode ? i.number + '. ' + i.line : i.name}</span>
            <span className={css.itemLine}>{[episode ? null : i.line, duration(i.durationSecs), status(d, held)].filter((x) => !!x).join(' · ')}</span>
          </span>
        </button>
        <button className={css.episode} onClick={() => setSheet(d.key)} aria-label={t('download_delete')}>
          <Sign d={d} />
        </button>
      </li>
    )
  }
  return (
    <>
      {all.length === 0 ? null : <p className={css.space}>{t('downloads_space', size(all.reduce((n, d) => n + d.bytes, 0)), size(free))}</p>}
      {titles.map((key) => {
        const of = all.filter((d) => d.info.titleKey === key)
        const first = of[0]!.info
        if (first.episodeId === null) return <ul key={key} className={css.list}>{of.map(line)}</ul>
        const sorted = of.slice().sort((a, b) => a.info.season - b.info.season || a.info.number - b.info.number)
        return Array.from(new Set(sorted.map((d) => d.info.season))).map((season) => (
          <section key={key + season}>
            <h2 className={css.series}>
              {first.name}
              <span>{t('season_n', season)}</span>
            </h2>
            <ul className={css.list}>{sorted.filter((d) => d.info.season === season).map(line)}</ul>
          </section>
        ))
      })}
      <button className={css.mobile} role="switch" aria-checked={mobileData} onClick={() => downloads.mobileData(!mobileData)}>
        <span className={css.itemText}>
          <span className={css.itemName}>{t('download_mobile_data')}</span>
          <span className={css.itemLine}>{t('download_mobile_data_hint')}</span>
        </span>
        <span className={css.switch + (mobileData ? ' ' + css.switchOn : '')} />
      </button>
      {opened !== undefined ? <DownloadSheet d={opened} onClose={() => setSheet(null)} /> : null}
    </>
  )
}

export function DownloadsPage(): JSX.Element {
  const none = useDownloads().length === 0
  return (
    <Scroller>
      <PageBar title={t('downloads')} />
      {none ? <Empty phoneIcon="download" text={t('downloads_empty')} /> : null}
      <DownloadedList />
    </Scroller>
  )
}

/* ---------- without internet ---------- */

/** Without internet: at the start of the app at once, later only when it stays away (a lift, a tunnel). */
const PATIENCE_MS = 5000

export function useOffline(): boolean {
  const [offline, setOffline] = useState(() => navigator.onLine === false)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null
    const check = () => {
      if (timer !== null) clearTimeout(timer)
      timer = null
      if (navigator.onLine !== false) setOffline(false)
      else timer = setTimeout(() => setOffline(true), PATIENCE_MS)
    }
    window.addEventListener('online', check)
    window.addEventListener('offline', check)
    return () => {
      if (timer !== null) clearTimeout(timer)
      window.removeEventListener('online', check)
      window.removeEventListener('offline', check)
    }
  }, [])
  return offline
}

/** The app without internet: what is kept on the phone, and nothing that would not work. */
export function OfflineScreen(): JSX.Element {
  const [scrolled, setScrolled] = useState(false)
  const none = useDownloads().every((d) => d.state !== 'done')
  return (
    <Scroller onScroll={(top) => setScrolled(top > 8)}>
      <TabTop title={t('downloads')} scrolled={scrolled} plain />
      <div className={css.offline} role="status">
        <PhoneIcon name="offline" size={26} />
        <span className={css.itemText}>
          <span className={css.itemName}>{t('offline_title')}</span>
          <span className={css.itemLine}>{t(none ? 'offline_none' : 'offline_ready')}</span>
        </span>
      </div>
      <DownloadedList />
    </Scroller>
  )
}
