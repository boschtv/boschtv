/**
 * ui/Popup.kt: what the side panels and pop-ups are built of: a picture running into the panel, buttons side by
 * side, chips, and the window that asks.
 */
import { useEffect, useState, type ReactNode } from 'react'
import { AlertChoice, type AlertLook } from '../data/sport/AlertChoice'
import type { SportKind } from '../data/sport/Model'
import type { StringKey } from '../gen/strings'
import type { FocusRequester } from '../kit/focus/engine'
import { Focusable, useFocusRequester } from '../kit/focus/react'
import { MutableStateFlow } from '../kit/flow'
import { useFlow, useLaunched } from '../kit/hooks'
import { Image } from '../kit/Image'
import { Lines } from '../kit/Lines'
import { DP } from '../kit/stage'
import { hm } from '../player/TimelineClock'
import { floatingPanel } from './components/Basics'
import { duration } from './Format'
import { PanelOver } from './Notifications'
import { halves, look, signOf } from './SportArt'
import { SymIcon, type Sym } from './Sym'
import { t } from './Texts'
import css from './Popup.module.css'

/**
 * The top of a panel: its [picture] up to the edges, with the title over its foot, what it is about and, for what is
 * on now ([start] to [stop]), how far it is. Without a picture only the words.
 */
export function PictureHeader(p: { title: string; subtitle?: string | null; start?: number | null; stop?: number | null; height?: number; picture?: ReactNode }): JSX.Element {
  const height = p.height ?? 148
  const picture = p.picture ?? null
  const now = Date.now()
  const { start, stop } = p
  return (
    <div className={css.header} data-testid="picture-header">
      {picture !== null ? <div className={css.picture} style={{ height: height * DP + 'px' }}>{picture}</div> : null}
      <div className={css.headerText} style={{ paddingTop: (picture !== null ? height - 38 : 22) * DP + 'px' }}>
        <Lines max={2} className={css.headerTitle}>{p.title}</Lines>
        {p.subtitle && p.subtitle.trim() !== '' ? <Lines max={2} className={css.headerAbout}>{p.subtitle}</Lines> : null}
        {start != null && stop != null && now >= start && now < stop ? (
          <div className={css.progress}>
            <div className={css.track}>
              <div className={css.bar} style={{ width: Math.min(Math.max((now - start) / Math.max(stop - start, 1), 0), 1) * 100 + '%' }} />
            </div>
            {/* "25 min left". */}
            <span className={css.left}>{t('min_left_short', duration(Math.trunc((stop - now + 59_999) / 60_000) * 60))}</span>
          </div>
        ) : null}
      </div>
    </div>
  )
}

/** For a [PictureHeader] without a photo: the sport's own picture. */
export function SportPicture(p: { kind: SportKind }): JSX.Element {
  return (
    <div className={css.fill} style={{ background: look(p.kind) }}>
      <SymIcon sym={signOf(p.kind)} filled size={150} className={css.sign} />
    </div>
  )
}

/** For a [PictureHeader] of a channel without a photo of what is on: its logo. */
export function LogoPicture(p: { url: string }): JSX.Element {
  return (
    <div className={css.fill + ' ' + css.logoBack}>
      <Image src={p.url} scale="fit" className={css.logo} />
    </div>
  )
}

/** One of [PanelButtons]. [on]: what it switches is on, so its icon is filled. */
export interface PanelButton {
  readonly label: string
  readonly icon: Sym
  readonly on?: boolean | null
  readonly onClick: () => void
}

/** What is done most with something, as equal buttons side by side: the icon over its word. [first] is the left one. */
export function PanelButtons(p: { buttons: readonly PanelButton[]; first: FocusRequester; testId?: (i: number) => string }): JSX.Element {
  return (
    <div className={css.buttons}>
      {p.buttons.map((b, i) => (
        <Focusable
          key={i}
          className={css.button + (b.on === true ? ' ' + css.on : '')}
          onClick={b.onClick}
          focus={i === 0 ? { requester: p.first } : undefined}
          data-testid={p.testId?.(i)}
        >
          <SymIcon sym={b.icon} filled={b.on === true} size={20} />
          <div className={css.buttonLabel}>{b.label}</div>
        </Focusable>
      ))}
    </div>
  )
}

/** What comes after it on the same channel: "20:05  News at Eight   25 min". */
export function AfterLine(p: { p: { start: number; stop: number; title: string } }): JSX.Element {
  return (
    <div className={css.after} data-testid="after-line">
      <span className={css.afterSide}>{hm(p.p.start)}</span>
      <span className={css.afterTitle}>{p.p.title}</span>
      <span className={css.afterSide}>{duration(Math.trunc((p.p.stop - p.p.start) / 1000))}</span>
    </div>
  )
}

/** One thing out of several that can each be on: filled with a tick, or only an outline. */
export function TickChip(p: { text: string; on: boolean; onClick: () => void; testId?: string }): JSX.Element {
  return (
    <Focusable className={css.tickChip + (p.on ? ' ' + css.on : '')} onClick={p.onClick} data-testid={p.testId}>
      {p.on ? <SymIcon sym="Check" size={14} className={css.tickMark} /> : null}
      <span>{p.text}</span>
    </Focusable>
  )
}

const LOOK_NAMES: { readonly [k in AlertLook]: StringKey } = { CARD: 'alerts_short_card', LINE: 'alerts_short_line', LIST: 'notifications' }

/** Where an alert shows, as little screens to choose from: a card, a small line, or only the bell. [colours]: as a CSS background. */
export function LookScreens(p: { chosen: AlertLook; colours: string; onPick: (l: AlertLook) => void }): JSX.Element {
  const [focused, setFocused] = useState<AlertLook | null>(null)
  return (
    <div className={css.looks}>
      {AlertChoice.looks.map((l) => {
        const on = p.chosen === l
        return (
          <div key={l} className={css.look}>
            <Focusable
              className={css.screen + (on ? ' ' + css.on : '')}
              onClick={() => p.onPick(l)}
              focus={{ onFocusChanged: (s) => setFocused((f) => (s.isFocused ? l : f === l ? null : f)) }}
              data-testid={'alert-' + l}
            >
              {l === 'CARD' ? (
                <div className={css.miniCard}>
                  <div className={css.miniCardTop} style={{ background: p.colours }} />
                  <div className={css.miniText} />
                </div>
              ) : l === 'LINE' ? (
                <div className={css.miniLine}>
                  <div className={css.miniLineLeft} style={{ background: p.colours }} />
                  <div className={css.miniText} />
                </div>
              ) : (
                <SymIcon sym="Notifications" filled={on} size={20} className={css.miniBell} />
              )}
            </Focusable>
            <div className={css.lookName + (on ? ' ' + css.on : '') + (on || focused === l ? ' ' + css.bright : '')}>{t(LOOK_NAMES[l])}</div>
          </div>
        )
      })}
    </div>
  )
}

/** What the little screens show when no clubs are known. */
export const PLAIN_COLOURS = halves('#3b6cff', '#3b6cff', false)

/** What is new, as a line for each sentence: "New icons. Alerts of your own choice." are two. */
export function noteLines(notes: string): string[] {
  return notes
    .replace(/([.!?])\s+/g, '$1\n')
    .split('\n')
    .map((it) => it.trim().replace(/^-/, '').trim().replace(/\.$/, ''))
    .filter((it) => it !== '')
}

/** The glass of a window in the middle of the screen. */
export function MiddleWindow(p: { width: number; children: ReactNode }): JSX.Element {
  return (
    <div className={css.middle}>
      <div className={floatingPanel + ' ' + css.window} style={{ width: p.width * DP + 'px' }}>{p.children}</div>
    </div>
  )
}

/** The top of a [MiddleWindow]: a picture of who or what it is about, the title and a line under it. */
export function WindowHeader(p: { title: string; about?: string | null; picture: ReactNode }): JSX.Element {
  return (
    <div className={css.windowHeader}>
      <div className={css.windowPicture}>{p.picture}</div>
      <div className={css.windowText}>
        <Lines max={2} className={css.windowTitle}>{p.title}</Lines>
        {p.about && p.about.trim() !== '' ? <Lines max={3} className={css.windowAbout}>{p.about}</Lines> : null}
      </div>
    </div>
  )
}

/** An icon in a soft circle, for a [WindowHeader] that is not about a person. */
export function WindowIcon(p: { icon: Sym }): JSX.Element {
  return (
    <div className={css.windowIcon}>
      <SymIcon sym={p.icon} size={22} />
    </div>
  )
}

/** What a [QuestionWindow] does when asked to: in red, unless told it is no loss. */
export interface Answer {
  readonly label: string
  readonly red?: boolean
  readonly onYes: () => void
}

/** Asks before something that cannot be undone: what goes and what stays, with the way out first. */
export function QuestionWindow(p: {
  title: string
  about: string | null
  onDone: () => void
  answers: readonly Answer[]
  goes?: readonly string[]
  stays?: readonly string[]
  picture: ReactNode
}): JSX.Element {
  const first = useFocusRequester()
  useLaunched(async (s) => {
    await s.delay(80)
    first.requestFocus()
  }, [])
  const goes = p.goes ?? []
  const stays = p.stays ?? []
  // Two answers and the way out do not fit beside each other in every language.
  const many = p.answers.length > 1
  return (
    <PanelOver onDone={p.onDone}>
      <MiddleWindow width={460}>
        <WindowHeader title={p.title} about={p.about} picture={p.picture} />
        {goes.length > 0 || stays.length > 0 ? (
          <div className={css.lists}>
            {goes.length > 0 ? <Listed heading={t('popup_goes')} lines={goes} icon="Delete" className={css.goes} /> : null}
            {stays.length > 0 ? <Listed heading={t('popup_stays')} lines={stays} icon="Check" className={css.stays} /> : null}
          </div>
        ) : null}
        <div className={many ? css.answersDown : css.answers} data-testid="question">
          <WindowButton text={t('cancel')} onClick={p.onDone} first={first} />
          {p.answers.map((a) => <WindowButton key={a.label} text={a.label} onClick={a.onYes} red={a.red !== false} />)}
        </div>
      </MiddleWindow>
    </PanelOver>
  )
}

function Listed(p: { heading: string; lines: readonly string[]; icon: Sym; className: string }): JSX.Element {
  return (
    <div className={css.listed + ' ' + p.className}>
      <div className={'text-labelMedium ' + css.listedHeading}>{p.heading.toUpperCase()}</div>
      {p.lines.map((l) => (
        <div key={l} className={css.listedLine}>
          <SymIcon sym={p.icon} size={15} className={css.listedIcon} />
          <span className={css.listedText}>{l}</span>
        </div>
      ))}
    </div>
  )
}

/** A button of a [MiddleWindow]. */
export function WindowButton(p: { text: string; onClick: () => void; first?: FocusRequester; red?: boolean; primary?: boolean }): JSX.Element {
  return (
    <Focusable
      className={css.windowButton + (p.red ? ' ' + css.red : '') + (p.primary ? ' ' + css.primary : '')}
      onClick={p.onClick}
      focus={p.first ? { requester: p.first } : undefined}
    >
      <span className={css.windowButtonText}>{p.text}</span>
    </Focusable>
  )
}

/** What is asked, and where the remote goes back to when the answer is no. */
export interface Question {
  readonly title: string
  readonly about: string | null
  readonly answers: readonly Answer[]
  readonly goes?: readonly string[]
  readonly stays?: readonly string[]
  readonly picture: ReactNode
  readonly back?: FocusRequester
}

/** The question over the whole page (Kotlin: the panels of Settings); an answer closes it first. */
export const Questions = {
  shown: new MutableStateFlow<Question | null>(null),
  ask(q: Question): void {
    this.shown.value = q
  },
}

export function QuestionHost(): JSX.Element | null {
  const q = useFlow(Questions.shown)
  useEffect(() => () => {
    Questions.shown.value = null
  }, [])
  if (q === null) return null
  const close = () => {
    Questions.shown.value = null
  }
  return (
    <QuestionWindow
      title={q.title}
      about={q.about}
      onDone={() => {
        close()
        if (q.back) setTimeout(() => q.back?.requestFocus(), 60)
      }}
      answers={q.answers.map((a) => ({
        label: a.label,
        red: a.red,
        onYes: () => {
          close()
          setTimeout(a.onYes, 60)
        },
      }))}
      goes={q.goes}
      stays={q.stays}
      picture={q.picture}
    />
  )
}
