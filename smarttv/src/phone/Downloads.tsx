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
import { downloads, type Download, type DownloadInfo, type DownloadSubs } from '../platform/downloads'
import { Playback } from '../player/Playback'
import { copiesOf, languageName } from '../player/PlayerActivity'
import { versionParts } from '../data/AudioSplit'
import { haptic } from '../platform/phone'
import { useContainer } from '../ui/Components'
import { duration } from '../ui/Format'
import { format, plural, t, Texts, versionLabel, versionNames } from '../ui/Texts'
import { useNav } from './nav'
import { contentKey, fileChoices, has, inOrder, offered, wantedLanguages, type FileChoice } from './versions'
import { Empty, firstPicture, Loading, PageBar, PhoneIcon, Picture, Progress, Scroller, Sheet, SheetLine, TabTop } from './parts'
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

/** Keeps a film: the file that was chosen. */
async function keepFilm(c: AppContainer, x: TitleEntity, pick: Pick): Promise<void> {
  const src = c.prefs.source.value
  const all = c.catalog.allVersions(x)
  const v = all.find((it) => it.streamId === pick.id) ?? all[0]!
  const same = all.map((it) => downloads.keyOf(src.movie(it.streamId, it.container))).filter((k): k is string => k !== null)
  downloads.add(src.movie(v.streamId, v.container), USER_AGENT, {
    subscription: c.subscription, titleKey: x.key, name: x.name, line: x.year?.toString() ?? '', genres: x.genres,
    streamId: v.streamId, container: v.container, episodeId: null, season: 0, number: 0, durationSecs: x.durationSecs,
    poster: await kept(firstPicture(x.poster), 342), still: await kept(firstPicture(backdrop(x)), 780), same, quality: pick.name,
    subs: subsFor(x, null, pick),
  })
}

/** Keeps episodes, in their order: of each the file from the listing that was chosen, or its own when that lacks it. */
async function keepEpisodes(c: AppContainer, x: TitleEntity, episodes: readonly EpisodeEntity[], pick: Pick): Promise<void> {
  const src = c.prefs.source.value
  const poster = await kept(firstPicture(x.poster), 342)
  const asked = new Map()
  for (const e of episodes) {
    const copies = c.catalog.allVersions(x).length > 1 ? await copiesOf(c, e, asked) : null
    const file = copies?.find((it) => it.listing === pick.id) ?? e
    const same = [e, ...(copies ?? [])].map((it) => downloads.keyOf(src.episode(it.id, it.container))).filter((k): k is string => k !== null)
    downloads.add(src.episode(file.id, file.container), USER_AGENT, {
      subscription: c.subscription, titleKey: x.key, name: x.name, line: e.name, genres: x.genres,
      streamId: null, container: null, episodeId: e.id, season: e.season, number: e.number, durationSecs: e.durationSecs,
      poster, still: await kept(firstPicture(e.image, backdrop(x)), 500), same, quality: pick.name,
      subs: subsFor(x, e, pick),
    })
  }
}

/** The file that was chosen: a film's stream or a series' listing. [subs]: the language to get subtitles in, as it has none. */
interface Pick {
  readonly id: number
  readonly name?: string
  readonly subs: string | null
  readonly fps: number | null
  readonly uhd: boolean
}

/** The subtitles to get with it (versions.ts, fillSubtitles). */
const subsFor = (x: TitleEntity, e: EpisodeEntity | null, pick: Pick): DownloadSubs | undefined =>
  pick.subs === null ? undefined : { contentKey: contentKey(x, e), language: pick.subs, year: x.year, fps: pick.fps, uhd: pick.uhd }

/** Which of the files of [title] (of [episodes], or the film itself) to keep: how sharp each is, how large, and its subtitles. */
function ChooseSheet(p: { title: TitleEntity; episodes: readonly EpisodeEntity[] | null; onClose: () => void; onPick: (pick: Pick) => void }): JSX.Element {
  const c = useContainer()
  const { title, episodes } = p
  const first = episodes?.[0] ?? null
  const [files, setFiles] = useState<readonly FileChoice[]>([])
  const [busy, setBusy] = useState(true)
  const [languages, setLanguages] = useState<readonly string[]>([])
  const [online, setOnline] = useState(false)
  useLaunched(
    async (s) => {
      const languages = await s.guard(wantedLanguages(c))
      setLanguages(languages)
      // Beside the files: it is another server.
      void orNull(async () => {
        const there = await offered(c, title, first, languages[0] ?? 'en')
        if (s.active) setOnline(there)
      })
      await s.guard(fileChoices(c, title, first, (all) => s.active && setFiles(all), s.signal))
      setBusy(false)
    },
    [title.key, first?.id],
  )
  const all = c.catalog.allVersions(title)
  const names = versionNames(all, files.map((f) => f.at), (at) => files.find((f) => f.at === at)?.file ?? null, () => busy)
  const own = languages[0] ?? 'en'
  const several = episodes !== null && episodes.length > 1
  return (
    <Sheet title={t(all.length > 1 ? 'download_choose' : 'download')} subtitle={first === null ? title.name : title.name + ' · ' + (several ? t('season_n', first.season) : t('episode_line', first.season, first.number, first.name))} onClose={p.onClose}>
      {files.length === 0 ? <Loading /> : null}
      {files.map((f, i) => {
        const what = versionParts(all, f.at)[0]
        const name = (what.startsWith('dub') ? versionLabel(what) + ' · ' : '') + names[i]!
        // Its picture may have them in it; or it is spoken in the viewer's own language.
        const none = f.texts !== null && !has(f.texts, own) && !has(f.sounds ?? [], own) && !what.startsWith('sub:')
        const along = none && online && c.onlineSubs.enabled && c.onlineSubs.downloadsLeft()
        const weight = f.bytes === 0 ? null : (f.about ? '± ' : '') + (several ? t('download_each', size(f.bytes)) : size(f.bytes))
        const said = [weight, f.file?.resolution ?? null, f.file?.codec ?? null].filter((x): x is string => x !== null && name.indexOf(x) < 0).join(' · ')
        const subs = f.texts === null ? null : f.texts.length > 0 ? t('subtitles') + ': ' + inOrder(f.texts, languages) : t('download_no_subs')
        return (
          <button
            key={f.id}
            className={css.choice}
            data-testid="download-choice"
            onClick={() => {
              haptic('tick')
              p.onClose()
              p.onPick({ id: f.id, name, subs: none ? own : null, fps: f.fps, uhd: f.file?.resolution === '4K' })
            }}
          >
            <PhoneIcon name="download" size={22} />
            <span className={css.itemText}>
              <span className={css.itemName}>{name}</span>
              <span className={css.itemLine}>{said || (busy ? t('loading') : '')}</span>
              {subs !== null ? <span className={css.itemLine}>{subs}</span> : null}
              {along ? <span className={css.itemLine + ' ' + css.along}>{t('download_subs_along', languageName(own))}</span> : null}
            </span>
          </button>
        )
      })}
    </Sheet>
  )
}

/** Asks which file: also when there is one, as that says how large it is. */
function useKeep(title: TitleEntity, episodes: readonly EpisodeEntity[] | null): { ask: () => void; sheet: JSX.Element | null } {
  const c = useContainer()
  const [open, setOpen] = useState(false)
  const keep = (pick: Pick) => void orNull(() => (episodes === null ? keepFilm(c, title, pick) : keepEpisodes(c, title, episodes, pick)))
  return {
    ask: () => setOpen(true),
    sheet: open ? <ChooseSheet title={title} episodes={episodes} onClose={() => setOpen(false)} onPick={keep} /> : null,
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
  const pace = d.speed > 0 ? format(Texts.language, '%.1f MB/s', [d.speed / 1e6]) : null
  return [d.total > 0 ? t('downloading_pct', Math.floor(share(d) * 100)) : null, size(d.total > 0 ? d.total : d.bytes), pace].filter((x) => x !== null).join(' · ')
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
  const [open, setOpen] = useState(false)
  const keep = useKeep(p.title, null)
  const { held } = useFlow(downloads.list)
  const d = useDownloads().find((it) => it.info.titleKey === p.title.key)
  if (!downloads.available || p.title.kind !== KIND_MOVIE) return null
  const label = d === undefined ? t('download') : d.state === 'done' ? t('downloaded') : status(d, held)
  return (
    <>
      <button
        className={css.film}
        data-testid="download-film"
        onClick={() => (d !== undefined ? setOpen(true) : keep.ask())}
      >
        <Sign d={d} size={22} />
        <span>{label}</span>
      </button>
      {keep.sheet}
      {open && d !== undefined ? <DownloadSheet d={d} onClose={() => setOpen(false)} /> : null}
    </>
  )
}

/** At the end of an episode's line. */
export function EpisodeDownload(p: { title: TitleEntity; e: EpisodeEntity }): JSX.Element | null {
  const [open, setOpen] = useState(false)
  const keep = useKeep(p.title, [p.e])
  const d = useDownloads().find((it) => it.info.episodeId === p.e.id)
  if (!downloads.available) return null
  return (
    <>
      <button className={css.episode} aria-label={t(d === undefined ? 'download' : d.state === 'done' ? 'downloaded' : 'download_waiting') + ' · ' + p.e.number} onClick={() => (d !== undefined ? setOpen(true) : keep.ask())}>
        <Sign d={d} />
      </button>
      {keep.sheet}
      {open && d !== undefined ? <DownloadSheet d={d} onClose={() => setOpen(false)} /> : null}
    </>
  )
}

/** Above a season's episodes: all of them that are not here yet. */
export function SeasonDownload(p: { title: TitleEntity; episodes: readonly EpisodeEntity[] }): JSX.Element | null {
  const have = new Set(useDownloads().map((d) => d.info.episodeId))
  const missing = p.episodes.filter((e) => !have.has(e.id))
  const keep = useKeep(p.title, missing)
  if (!downloads.available || missing.length < 2) return null
  return (
    <>
      <button className={css.season} onClick={keep.ask}>
        <PhoneIcon name="download" size={20} />
        <span>{t('download_season')}</span>
        <span className={css.seasonCount}>{plural('n_episodes', missing.length)}</span>
      </button>
      {keep.sheet}
    </>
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
            <span className={css.itemLine}>{[episode ? null : i.line, duration(i.durationSecs), i.quality, status(d, held)].filter((x) => !!x).join(' · ')}</span>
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
