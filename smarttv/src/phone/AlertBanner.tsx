import { useContext, useEffect, useRef, useState, type ReactNode, type TouchEvent } from 'react'
import { MatchAlerts } from '../data/sport/MatchAlerts'
import { Leagues } from '../data/sport/Model'
import { SportTile } from '../data/sport/SportTile'
import { withEmoji } from '../kit/Emoji'
import { useFlow } from '../kit/hooks'
import { haptic } from '../platform/phone'
import { Playback } from '../player/Playback'
import { Replays } from '../player/Replays'
import { hm } from '../player/TimelineClock'
import { alertWords, clubColours, scoreOf, sideOf } from '../ui/AlertCard'
import { ALERT_LINE_MS, openNotice } from '../ui/Alerts'
import { useContainer } from '../ui/Components'
import { LeagueLogo } from '../ui/Moments'
import { look, sportLabel } from '../ui/SportArt'
import { t } from '../ui/Texts'
import { Icon, PhoneIcon } from './parts'
import { PhonePlayerContext } from './Player'
import css from './AlertBanner.module.css'

/** How long an alert stays. */
const SHOWN_MS = 9_000

/**
 * An alert as it comes in, a reminder that is due or a goal being fetched, at the top of the screen as the phone's own
 * notifications: while browsing, and with the small player. Over the whole screen the players show their own
 * (ui/Alerts.tsx). A tap goes to it, swiped up it is gone.
 */
export function AlertBanner(): JSX.Element | null {
  const c = useContainer()
  const big = useContext(PhonePlayerContext).big
  const [alert, setAlert] = useState<MatchAlerts.Alert | null>(null)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const stop = c.alerts.alerts.collect((it) => {
      // Asked for in the list alone: it is there.
      if (it.look === 'LIST') return
      setAlert(it)
      haptic('press')
      clearTimeout(timer)
      timer = setTimeout(() => setAlert(null), it.look === 'LINE' ? ALERT_LINE_MS : SHOWN_MS)
    })
    return () => {
      stop()
      clearTimeout(timer)
    }
  }, [c])
  const due = useFlow(c.reminders.due)
  const replay = useFlow(Replays.state)
  if (big) return null
  if (replay !== null) {
    return (
      <Banner key="replay" onGone={() => Replays.cancel()} onTap={null} testId="banner-replay">
        <span className={css.sign}><Icon sym="Replay" size={24} /></span>
        <Words what={replay.failed ? replay.label : t('replay_fetching')} who={replay.failed ? '' : replay.label} />
      </Banner>
    )
  }
  if (alert !== null) return <Match key={alert.event.id + alertWords(alert).join()} a={alert} onGone={() => setAlert(null)} />
  if (due !== null) {
    const { channel, reminder } = due
    const watch = () => {
      c.reminders.done()
      Playback.live(channel.main.id)
    }
    return (
      <Banner key={'due' + reminder.start + reminder.family} onGone={() => c.reminders.done()} onTap={watch} testId="banner-reminder">
        {channel.logo ? <img className={css.logo} src={channel.logo} alt="" /> : <span className={css.sign}><Icon sym="Bedtime" size={24} /></span>}
        <Words what={reminder.title} who={[t('reminder_now', hm(reminder.start)), channel.name].join(' · ')} />
      </Banner>
    )
  }
  return null
}

function Match(p: { a: MatchAlerts.Alert; onGone: () => void }): JSX.Element {
  const { a } = p
  const e = a.event
  const [what, who] = alertWords(a)
  const score = scoreOf(a)
  const channel = a.sure && a.change !== MatchAlerts.Change.FullTime ? a.channel : null
  const open = () => {
    p.onGone()
    const mo = MatchAlerts.momentOf(a.change)
    openNotice(mo !== null ? e.id : null, mo !== null ? MatchAlerts.momentKey(mo) : null, channel!)
  }
  const line = [who, sportLabel(e), a.sure ? a.channel?.name : null].filter((x) => x != null && x.trim() !== '').join(' · ')
  const clubs = e.home !== null && e.away !== null
  return (
    <Banner colour={clubs ? clubColours(e.home!, e.away!, sideOf(a)) : look(SportTile.kindOfEvent(e))} onGone={p.onGone} onTap={channel !== null ? open : null} testId="banner-alert">
      {clubs ? <Crest url={e.home!.logo} name={e.home!.abbreviation} /> : <LeagueLogo league={Leagues.of(e.league)} kind={SportTile.kindOfEvent(e)} size={17} />}
      <Words what={what} who={line} score={score} middle={clubs} />
      {clubs ? <Crest url={e.away!.logo} name={e.away!.abbreviation} /> : null}
    </Banner>
  )
}

const Crest = (p: { url: string | null; name: string }): JSX.Element => (p.url !== null ? <img className={css.crest} src={p.url} alt={p.name} /> : <span className={css.crest}>{p.name}</span>)

function Words(p: { what: string; who: string; score?: [string, string] | null; middle?: boolean }): JSX.Element {
  return (
    <span className={css.words + (p.middle ? ' ' + css.middle : '')}>
      <strong className={css.what}><span>{withEmoji(p.what)}</span>{p.score ? <span className={css.score}>{p.score[0] + ' – ' + p.score[1]}</span> : null}</strong>
      {p.who !== '' ? <span className={css.who}>{withEmoji(p.who)}</span> : null}
    </span>
  )
}

/** Slides in from the top; a finger pushes it out there again. */
function Banner(p: { colour?: string; onTap: (() => void) | null; onGone: () => void; testId: string; children: ReactNode }): JSX.Element {
  const el = useRef<HTMLDivElement>(null)
  const from = useRef(0)
  const at = (e: TouchEvent) => Math.min(0, e.touches[0]!.clientY - from.current)
  return (
    <div
      ref={el}
      className={css.banner}
      style={p.colour !== undefined ? { background: `linear-gradient(rgba(10, 13, 34, 0.12), rgba(10, 13, 34, 0.42)), ${p.colour}` } : undefined}
      role="alert"
      data-testid={p.testId}
      onTouchStart={(e) => {
        from.current = e.touches[0]!.clientY
      }}
      onTouchMove={(e) => {
        el.current!.style.transform = `translateY(${at(e)}px)`
      }}
      onTouchEnd={(e) => {
        if (e.changedTouches[0]!.clientY - from.current < -24) p.onGone()
        else el.current!.style.transform = ''
      }}
    >
      {p.onTap !== null ? <button className={css.inside} onClick={p.onTap}>{p.children}</button> : <div className={css.inside}>{p.children}</div>}
      <button className={css.close} onClick={p.onGone} aria-label={t('cancel')}><PhoneIcon name="close" size={16} /></button>
    </div>
  )
}
