/**
 * ui/ProgrammePage.kt: the page of one programme of the TV guide.
 *
 * A programme's own page, built like a film's: its picture, what it is, the buttons for what can be done
 * with it now (watch, from the start, remind me, watch later, follow, or watch it from your library when
 * it is a film you have), and every time it is on in the coming days. Choosing another airing shows that one.
 */
import { useMemo, useState } from 'react'
import { GuideGenre } from '../core/GuideGenre'
import { maskOr } from '../core/Kt'
import type { Airing } from '../data/db/Entities'
import type { LiveSavedEntity } from '../data/db/LiveUser'
import type { LiveChannel, Snapshot } from '../data/LiveChannels'
import { MatchAlerts } from '../data/sport/MatchAlerts'
import { EventState, type SportEvent } from '../data/sport/Model'
import type { FilmArt } from '../data/Trends'
import { FightNight } from '../data/sport/FightNight'
import { distinctBy, take } from '../kit/collections'
import { useBackHandler } from '../kit/focus/back'
import { Cancel, type FocusProps } from '../kit/focus/engine'
import { FocusGroup, useFocusRequester } from '../kit/focus/react'
import { useFlow, useLaunched, useProduce, useScope } from '../kit/hooks'
import { Image } from '../kit/Image'
import { LazyRow } from '../kit/lazy/LazyList'
import { Lines } from '../kit/Lines'
import { orNull } from '../kit/scope'
import { LiveBadge } from '../player/LiveActivity'
import { Playback } from '../player/Playback'
import { dayTime, hm } from '../player/TimelineClock'
import { AlertBell } from './Alerts'
import { CORNER, duration, EDGE, IconAction, MainButton, MetaLine, pictureFades, Tile, useContainer, WIDE_W } from './Components'
import { GuideImage } from './GuideImage'
import { SportWide } from './SportArt'
import { format, t, Texts } from './Texts'
import { Ink, alpha } from './Theme'
import css from './ProgrammePage.module.css'

const TWO_SIDES = /\s(-|–|vs\.?|v)\s/
const RACE = /\b(race|grand prix|gp)\b/i

export function ProgrammePage(p: {
  ch: LiveChannel
  airing: Airing
  /** Kotlin's `LiveArt.Art`. */
  art?: FilmArt | null
  onDone: () => void
  onWatch: (ch: LiveChannel) => void
  onReplay: (ch: LiveChannel, airing: Airing) => void
}): JSX.Element {
  const { airing, onWatch, onReplay } = p
  const c = useContainer()
  const scope = useScope()
  const [shown, setShown] = useState<[LiveChannel, Airing]>(() => [p.ch, airing])
  const [channel, a] = shown
  const art2 = useProduce<FilmArt | null>(
    p.art ?? c.liveArt.of(a),
    async (_s, set) => {
      // Another programme chosen on this page: its own picture, not the one before.
      let value = a.title !== airing.title ? c.liveArt.of(a) : p.art ?? c.liveArt.of(a)
      set(value)
      if (value == null && (GuideGenre.any(a.genres, GuideGenre.FILM) || FightNight.isOne(a))) {
        await c.liveArt.fetch([a])
        value = c.liveArt.of(a)
      }
      return value
    },
    [a.title],
  )
  const version = useFlow(c.liveLibrary.version)
  const saved = useProduce<LiveSavedEntity[]>([], () => c.liveLibrary.savedNow(), [version])
  const reminded = useProduce(false, async () => (await c.liveLibrary.reminded()).some((it) => it.family === a.family && it.start === a.start), [version, a])
  const airings = useProduce<Airing[]>([], () => c.db.channels().airingsOf(a.title, Date.now(), 24), [a.title])
  const snap = useProduce<Snapshot | null>(null, () => c.live.snapshot(), [])
  // A match still to come or under way: alerts can be had for it. Today's by the scoreboard; one on another
  // day by its airing (a sport programme named by its two sides, or a race), found on the scoreboard on its day.
  const sportAiring = GuideGenre.any(a.genres, GuideGenre.SPORT) && a.stop > Date.now()
  const match = useProduce<SportEvent | null>(
    null,
    async (_s, set) => {
      set(null)
      if (!sportAiring) return null
      const m = await orNull(() => c.sport.onChannel(channel.family, (a.start + a.stop) / 2))
      return m != null && m.event.state !== EventState.DONE ? m.event : null
    },
    [a],
  )
  const twoSides = sportAiring && (TWO_SIDES.test(a.title) || RACE.test(a.title))
  const isFilm = GuideGenre.any(a.genres, GuideGenre.FILM)
  // A film that is on just this once: the other films on now and in the next day, on channels you have.
  const moreFilms = useProduce<Airing[]>(
    [],
    async () => {
      const sn = snap
      if (sn == null || !isFilm) return undefined
      const from = Date.now()
      const list = await c.db.channels().airings(from, from + 86_400_000, GuideGenre.FILM, maskOr(GuideGenre.ADULT, GuideGenre.NEWS), 2000)
      return take(
        distinctBy(list.filter((it) => it.title !== a.title && (sn.byFamily.get(it.family) ?? sn.of(it.channelId)) != null), (it) => it.title.toLowerCase()),
        20,
      )
    },
    [a.title, snap],
  )
  const now = Date.now()
  const live = a.start <= now && a.stop > now
  const aired = a.stop <= now
  const days = Math.max(0, ...channel.copies.map((it) => it.archiveDays))
  const inArchive = channel.archive && a.start > now - (days > 0 ? days : 2) * 86_400_000
  const noArchive = !live && !aired && !channel.archive
  const gone = aired && !inArchive
  const note = noArchive || gone
  const first = useFocusRequester()
  useLaunched(
    async (s) => {
      await s.delay(80)
      first.requestFocus()
    },
    [shown],
  )
  useBackHandler(true, p.onDone)

  // Every time it is on: another channel, another day. A film on just this once: other films instead.
  const again = airings.filter((it) => it.start !== a.start || it.family !== a.family)
  const others = again.length > 0 ? again : moreFilms
  const picture = art2?.backdrop ?? a.image
  const fades = useMemo(
    () =>
      pictureFades(
        0.66,
        0.665,
        [[0, Ink.Bg], [0.34, Ink.Bg], [0.62, alpha(Ink.Bg, 0.35)], [1, alpha(Ink.Bg, 0)]],
        [[0, alpha(Ink.Bg, 0.4)], [0.2, alpha(Ink.Bg, 0)], [0.45, alpha(Ink.Bg, 0)], [0.665, Ink.Bg]],
      ),
    [],
  )
  const mine = art2?.libraryKey ?? null
  const isLater = c.liveLibrary.isLater(saved, a)
  const isFollowed = c.liveLibrary.isFollowed(saved, a.title)
  const launch = (f: () => Promise<unknown>) => () => {
    scope.launch(async () => {
      await f()
    })
  }
  const firstFocus: FocusProps = { requester: first }
  let main: JSX.Element
  if (live) main = <MainButton text={t('watch_now')} onClick={() => onWatch(channel)} focus={firstFocus} icon="PlayArrow" />
  else if (aired && inArchive) main = <MainButton text={t('watch')} onClick={() => onReplay(channel, a)} focus={firstFocus} icon="PlayArrow" />
  else if (!aired) main = <MainButton text={t(reminded ? 'reminder_off' : 'remind_me')} onClick={launch(() => c.liveLibrary.toggleReminder(a))} focus={firstFocus} icon="Bedtime" />
  else if (mine != null) main = <MainButton text={t('watch_in_library')} onClick={() => Playback.title(mine)} focus={firstFocus} icon="PlayArrow" />
  else main = <MainButton text={t('follow')} onClick={launch(() => c.liveLibrary.toggleFollow(a))} focus={firstFocus} icon="Star" />
  const bellName = a.title + ' · ' + channel.name + ' · ' + hm(a.start)
  const descLines = others.length === 0 ? 4 : note ? 2 : 3
  const plot = a.description ?? art2?.plot ?? null

  return (
    // The remote stays on this page: nothing of the page under it can be reached past an edge.
    <FocusGroup className={css.page} focus={{ exit: () => Cancel }} data={{ 'data-testid': 'programme-page' }}>
      {/* A match, race or tournament has its own picture, as on the Live TV page. */}
      <div className={css.picture}>{match != null ? <SportWide event={match} /> : picture != null ? <GuideImage url={picture} wide width={1280} className={css.fill} /> : null}</div>
      <div style={fades} />

      <div className={css.column}>
        <div className={css.eyebrowRow}>
          {live ? <LiveBadge className={css.gapRight8} /> : null}
          <span className={'text-labelSmall ' + css.eyebrow}>{(channel.name + ' · ' + dayTime(a.start) + ' – ' + hm(a.stop)).toUpperCase()}</span>
        </div>
        <Lines max={others.length === 0 ? 2 : 1} className={'text-displayMedium wrap ' + css.title} data-testid="programme-title">
          {a.title}
        </Lines>
        <MetaLine
          parts={[
            a.episode,
            a.subtitle != null && !(a.description != null && a.description.startsWith(a.subtitle.replace(/\.+$/, ''))) ? a.subtitle : null,
            a.categories != null ? take(a.categories.split('|'), 2).join(', ') : null,
            a.year != null ? String(a.year) : null,
            art2 != null && art2.rating > 0 ? format(Texts.language, '★ %.1f', [art2.rating]) : null,
            duration((a.stop - a.start) / 1000),
          ]}
        />
        {plot != null ? (
          <Lines max={descLines} className={'text-bodyLarge wrap ' + css.plot}>
            {plot}
          </Lines>
        ) : null}
        {/* Lined up by their tops: a round button keeps room for its caption underneath, which centring would
            count and so lift the circles above the main button. */}
        <FocusGroup className={css.buttons} data={{ 'data-testid': 'programme-buttons' }}>
          {main}
          {/* A film you have: watch it at once, without waiting or adverts. */}
          {mine != null && (live || !aired) ? <MainButton text={t('watch_in_library')} onClick={() => Playback.title(mine)} primary={false} icon="Movie" /> : null}
          {live && inArchive ? <IconAction icon="Replay" label={t('watch_from_start')} onClick={() => onReplay(channel, a)} /> : null}
          {channel.archive ? (
            <IconAction icon={isLater ? 'BookmarkAdded' : 'BookmarkAdd'} label={t(isLater ? 'later_remove' : 'later_add')} onClick={launch(() => c.liveLibrary.toggleLater(a))} active={isLater} />
          ) : null}
          {match != null ? (
            <AlertBell key_={MatchAlerts.key(match)} until={MatchAlerts.until(match)} event={match} labelled name={bellName} />
          ) : twoSides && !aired ? (
            <AlertBell key_={MatchAlerts.key(channel.family, a.start)} until={a.stop + 3 * 3_600_000} labelled name={bellName} />
          ) : null}
          <IconAction icon="Star" label={t(isFollowed ? 'unfollow' : 'follow')} onClick={launch(() => c.liveLibrary.toggleFollow(a))} active={isFollowed} />
        </FocusGroup>
        {noArchive ? <div className={'text-bodySmall ' + css.note}>{t('no_archive_note')}</div> : null}
        {gone ? <div className={'text-bodySmall ' + css.note}>{t('no_catchup')}</div> : null}
      </div>

      {others.length > 0 ? (
        <div className={css.bottom}>
          <div className={'text-titleLarge ' + css.bottomTitle}>{t(again.length > 0 ? 'when_on' : 'more_films_on_tv')}</div>
          <LazyRow count={others.length} itemKey={(i) => others[i].family + others[i].start} itemSize={WIDE_W} spacing={16} contentPadding={{ start: EDGE, end: EDGE }} data-testid="programme-others">
            {(i) => {
              const o = others[i]
              const och = snap?.byFamily.get(o.family) ?? snap?.of(o.channelId) ?? null
              const onNow = o.start <= now && o.stop > now
              // What this airing is, beside its channel: the highlights or the whole match, another episode.
              const kind = again.length === 0 ? null : airingKind(o, a)
              return (
                <div className={css.other}>
                  <Tile
                    onClick={() => {
                      if (och != null) {
                        if (onNow && again.length > 0) onWatch(och)
                        else setShown([och, o])
                      }
                    }}
                    scale={1}
                    ring={false}
                    focusRing={CORNER}
                    className={css.otherTile}
                    focus={{ left: i === 0 ? Cancel : undefined, right: i === others.length - 1 ? Cancel : undefined }}
                  >
                    <div className={css.fill + ' ' + css.surface}>
                      {o.image != null ? <GuideImage url={o.image} wide width={640} className={css.fill} /> : null}
                      <div className={css.fill + ' ' + css.shade} />
                      <span className={'text-labelSmall ' + css.chip + (onNow ? ' ' + css.chipLive : '')}>{(onNow ? t('live_badge') : dayTime(o.start)).toUpperCase()}</span>
                      {o.logo != null && o.logo.trim() !== '' ? <Image src={o.logo} alt={o.channelName} scale="fit" className={css.logo} /> : null}
                    </div>
                  </Tile>
                  <div className={'text-labelLarge ' + css.text + ' ' + css.oneLine + ' ' + css.pad8}>
                    {again.length === 0 ? o.title : [kind, och?.name ?? o.channelName].filter((x): x is string => x != null).join(' · ')}
                  </div>
                  <div className={'text-labelSmall ' + css.muted + ' ' + css.oneLine}>
                    {again.length === 0 ? (och?.name ?? o.channelName) + (onNow ? '' : ' · ' + dayTime(o.start)) : dayTime(o.start) + ' – ' + hm(o.stop)}
                  </div>
                </div>
              )
            }}
          </LazyRow>
        </div>
      ) : null}
    </FocusGroup>
  )
}

const SUMMARY = ['samenvatting', 'hoogtepunten', 'highlights', 'zusammenfassung', 'résumé', 'resumen']

/**
 * What tells [o] apart from [shown] (both with the same title): for a match its highlights or the whole match
 * (the guide gives both the clubs' names), for a series the episode. Null when nothing does.
 */
export function airingKind(o: Airing, shown: Airing): string | null {
  const sport = GuideGenre.any(o.genres, GuideGenre.SPORT)
  const minutes = Math.floor((o.stop - o.start) / 60_000)
  const d = o.description != null ? o.description.replace(/^\s+/, '').toLowerCase() : null
  const summary = d != null && SUMMARY.some((w) => d.startsWith(w))
  const match = TWO_SIDES.test(o.title)
  if (sport && (summary || minutes < 40)) return t('highlights')
  if (sport && match && minutes >= 80) return t('full_match')
  if (o.subtitle != null && o.subtitle.trim() !== '' && o.subtitle !== shown.subtitle && !sport) return o.subtitle
  if (o.episode != null && o.episode.trim() !== '' && o.episode !== shown.episode) return o.episode
  return null
}
