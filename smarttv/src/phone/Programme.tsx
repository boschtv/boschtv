import { useRef } from 'react'
import type { Airing } from '../data/db/Entities'
import type { LiveChannel } from '../data/LiveChannels'
import { MatchAlerts } from '../data/sport/MatchAlerts'
import { SportTile } from '../data/sport/SportTile'
import { AlertPanel } from '../ui/AlertPanel'
import type { FilmArt } from '../data/Trends'
import { useFlow, useScope } from '../kit/hooks'
import { Playback } from '../player/Playback'
import { dayTime, hm } from '../player/TimelineClock'
import { useContainer } from '../ui/Components'
import { useFinished } from '../ui/Finished'
import { airingKind, useProgramme } from '../ui/ProgrammePage'
import { t } from '../ui/Texts'
import { GuidePicture, LiveBadge } from './Live'
import { Button, Edge, IconButton, PictureTop, Row, Scroller } from './parts'
import css from './Programme.module.css'

/**
 * A programme's own page, the TV's ProgrammePage (the same facts: useProgramme) top to bottom: its picture,
 * what it is, what can be done with it now (watch, from the start, remind me, watch later, follow, alerts,
 * or watch it from your library when it is a film you have), and every other time it is on.
 */
export function ProgrammePage(p: { ch: LiveChannel; a: Airing; art?: FilmArt | null }): JSX.Element {
  const c = useContainer()
  const scope = useScope()
  const g = useProgramme(p.ch, p.a, p.art)
  const { channel, a } = g
  const alertsOn = useFlow(c.alerts.on)
  const top = useRef<HTMLDivElement | null>(null)
  const now = Date.now()
  const launch = (f: () => Promise<unknown>) => () => {
    scope.launch(async () => {
      await f()
    })
  }
  const mine = g.mine

  let main: JSX.Element
  if (g.main === 'watch') main = <Button kind="main" wide icon="PlayArrow" label={t('watch_now')} onTap={() => Playback.live(channel.main.id)} />
  else if (g.main === 'replay') main = <Button kind="main" wide icon="PlayArrow" label={t('watch')} onTap={() => Playback.liveReplay(channel.main.id, a.start)} />
  else if (g.main === 'remind') main = <Button kind="main" wide icon="Bedtime" label={t(g.reminded ? 'reminder_off' : 'remind_me')} onTap={launch(() => c.liveLibrary.toggleReminder(a))} />
  else if (g.main === 'library' && mine != null) main = <Button kind="main" wide icon="PlayArrow" label={t('watch_in_library')} onTap={() => Playback.title(mine)} />
  else main = <Button kind="main" wide icon="Star" label={t('follow')} onTap={launch(() => c.liveLibrary.toggleFollow(a))} />

  // Alerts: the match it is, or a sport programme still to come that can be the match itself (or a race).
  const alert: [string, number] | null =
    g.match != null ? [MatchAlerts.key(g.match), MatchAlerts.until(g.match)]
    : g.mayBeLive && !g.aired ? [MatchAlerts.key(channel.family, a.start), a.stop + 3 * 3_600_000]
    : null
  const finished = useFinished(channel.family, a.start, a.stop)
  const bellName = a.title + ' · ' + channel.name + ' · ' + hm(a.start)
  const meta = g.meta.filter((x): x is string => x != null && x.trim() !== '')

  return (
    <Scroller>
      <PictureTop
        title={a.title}
        tint={g.art?.backdrop ?? g.picture}
        picture={
          <>
            {g.art?.backdrop ? <img className={css.fill} src={g.art.backdrop} alt="" /> : <GuidePicture url={g.picture} wide width={1280} />}
          </>
        }
      />
      <div ref={top} className={css.body} data-testid="programme-page">
        <div className={css.eyebrow}>
          {g.live ? finished != null ? <span className={css.tag}>{t('race_done')}</span> : <LiveBadge /> : null}
          <span>{channel.name + ' · ' + dayTime(a.start) + ' – ' + hm(a.stop)}</span>
        </div>
        <h1 className={css.title} data-testid="programme-title">
          {a.title}
        </h1>
        {meta.length > 0 ? <p className={css.meta}>{meta.join(' · ')}</p> : null}
        {main}
        <div className={css.buttons}>
          {/* Before it begins: the channel itself, for what is on until then. */}
          {g.main === 'remind' ? <IconButton icon="PlayArrow" label={t('open_channel')} onTap={() => Playback.live(channel.main.id)} /> : null}
          {/* A film you have: watch it at once, without waiting or adverts. */}
          {mine != null && (g.live || !g.aired) ? <IconButton icon="Movie" label={t('watch_in_library')} onTap={() => Playback.title(mine)} /> : null}
          {g.live && g.inArchive ? <IconButton icon="Replay" label={t('watch_from_start')} onTap={() => Playback.liveReplay(channel.main.id, a.start)} /> : null}
          {channel.archive ? (
            <IconButton icon={g.isLater ? 'BookmarkAdded' : 'BookmarkAdd'} label={t(g.isLater ? 'later_remove' : 'later_add')} on={g.isLater} onTap={launch(() => c.liveLibrary.toggleLater(a))} />
          ) : null}
          {alert != null ? (
            <IconButton
              icon="Notifications"
              label={t('alerts_for_match')}
              on={alertsOn.has(alert[0])}
              onTap={launch(() => AlertPanel.start(c, { key: alert[0], until: alert[1], event: g.match, name: bellName, kind: SportTile.kindOf(a.categories != null ? a.categories.split('|') : [], a.title) }))}
            />
          ) : null}
          <IconButton icon="Star" label={t(g.isFollowed ? 'unfollow' : 'follow')} on={g.isFollowed} onTap={launch(() => c.liveLibrary.toggleFollow(a))} />
        </div>
        {g.plot != null ? <p className={css.plot}>{g.plot}</p> : null}
        {g.noArchive ? <p className={css.note}>{t('no_archive_note')}</p> : null}
        {g.gone ? <p className={css.note}>{t('no_catchup')}</p> : null}
      </div>
      {g.others.length > 0 ? (
        <Row title={t(g.again.length > 0 ? 'when_on' : 'more_films_on_tv')}>
          {g.others.map((o) => {
            const och = g.snap?.byFamily.get(o.family) ?? g.snap?.of(o.channelId) ?? null
            const onNow = o.start <= now && o.stop > now
            // What this airing is, beside its channel: the highlights or the whole match, another episode.
            const kind = g.again.length === 0 ? null : airingKind(o, a)
            const logo = o.logo != null && o.logo.trim() !== '' ? o.logo : null
            return (
              <button
                key={o.family + '/' + o.start}
                className={css.other}
                onClick={() => {
                  if (och == null) return
                  if (onNow && g.again.length > 0) Playback.live(och.main.id)
                  else {
                    g.show(och, o)
                    top.current?.closest('[data-scroller]')?.scrollTo({ top: 0, behavior: 'smooth' })
                  }
                }}
              >
                <span className={css.otherPicture}>
                  <GuidePicture url={o.image} wide width={640} />
                  <span className={css.otherShade} />
                  <Edge />
                  <span className={css.otherTag}>{onNow ? <LiveBadge /> : <span className={css.tag}>{dayTime(o.start)}</span>}</span>
                  {logo != null ? <img className={css.otherLogo} src={logo} alt="" loading="lazy" /> : null}
                </span>
                <span className={css.otherTitle}>{g.again.length === 0 ? o.title : [kind, och?.name ?? o.channelName].filter((x): x is string => x != null).join(' · ')}</span>
                <span className={css.otherLine}>
                  {g.again.length === 0 ? (och?.name ?? o.channelName) + (onNow ? '' : ' · ' + dayTime(o.start)) : dayTime(o.start) + ' – ' + hm(o.stop)}
                </span>
              </button>
            )
          })}
        </Row>
      ) : null}
    </Scroller>
  )
}
