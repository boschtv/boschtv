/** The lists of languages and countries in the viewer's own order (Choices.kt): in Settings and at the first login. */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Country } from '../core/Country'
import { Language } from '../core/Language'
import { ContentPrefs, TvCountry } from '../core/Taxonomy'
import { sortedBy } from '../kit/collections'
import { useBackHandler } from '../kit/focus/back'
import { Cancel, FocusRequester } from '../kit/focus/engine'
import { FocusGroup, useFocusRequester } from '../kit/focus/react'
import { useConst, useScope } from '../kit/hooks'
import { Key, type KeyEvent } from '../kit/keys'
import type { Scope } from '../kit/scope'
import { px } from '../kit/stage'
import { ChoiceRow, Pill, Tile } from './Components'
import { SidePanel, panelHeading, panelNote } from './Notifications'
import { Sym, SymIcon } from './Sym'
import { Texts, countryTitle, languageTitle, t } from './Texts'
import { Ink } from './Theme'
import { carried, knownFirst } from './choosing'
import css from './Choices.module.css'

/** The panel at the right of a page, one at a time. Closing it gives the remote back to what opened it. */
export class Panels {
  /** The panel as it is drawn now; the page that made this draws it over everything. */
  open: ReactNode = null
  private from: FocusRequester | null = null
  /** The remote is on its way to a line of our choosing. */
  going = false

  constructor(
    private readonly scope: Scope,
    private readonly drawn: () => void,
  ) {}

  show(from: FocusRequester, panel: ReactNode): void {
    this.from = from
    this.open = panel
    this.drawn()
  }

  /** [to]: where the remote goes instead, when what opened it is gone. */
  close(to: FocusRequester | null = this.from): void {
    this.open = null
    this.drawn()
    if (to) this.go(to)
  }

  /** What takes the focus may still have to appear. */
  go(to: FocusRequester): void {
    this.scope.launch(async (s) => {
      for (let n = 0; n < 60; n++) {
        this.going = true
        const there = to.requestFocus()
        this.going = false
        if (there) return
        await s.delay(30)
      }
    })
  }
}

/** Kotlin's `rememberPanels`. */
export function usePanels(): Panels {
  const scope = useScope()
  const [, draw] = useState(0)
  return useConst(() => new Panels(scope, () => draw((n) => n + 1)))
}

/** Which list on the page is being put in another order, if any: the rest of the page steps back meanwhile. */
export interface Moving {
  block: string | null
  set: (block: string | null) => void
}

export function useMoving(): Moving {
  const [block, set] = useState<string | null>(null)
  return { block, set }
}

/** Kotlin's `Modifier.aside`: steps back while another part of the page is being reordered, dimmed and out of the remote's reach. */
export function Aside(p: { moving: Moving; block?: string; className?: string; testId?: string; children?: ReactNode }): JSX.Element {
  const aside = p.moving.block !== null && p.moving.block !== p.block
  return (
    <FocusGroup gate={!aside} className={css.aside + (aside ? ' ' + css.away : '') + (p.className ? ' ' + p.className : '')} data-testid={p.testId}>
      {p.children}
    </FocusGroup>
  )
}

/**
 * What the viewer watches films and series in, in order: Settings and the first login. [counts]: how many of
 * them the provider has in each language, when known.
 */
export function LanguageChoices(p: {
  content: ContentPrefs
  counts: Map<Language, number>
  panels: Panels
  moving: Moving
  first?: FocusRequester
  onChange: (c: ContentPrefs) => void
}): JSX.Element {
  const { content, panels } = p
  return (
    <OrderedChoices
      block="languages"
      title={t('languages_title')}
      hint={t('languages_hint')}
      chosen={content.languages}
      id={(it) => it.name}
      name={languageTitle}
      panels={panels}
      moving={p.moving}
      first={p.first}
      onChange={(languages) => p.onChange(content.copy({ languages }))}
      add={(done) => (
        <AddPanel
          title={t('add_language')}
          have={t('have_titles')}
          rest={Language.choices.filter((it) => content.languages.indexOf(it) < 0)}
          counts={p.counts}
          name={languageTitle}
          onDone={() => panels.close()}
          onPick={done}
        />
      )}
    />
  )
}

/** The countries whose TV channels to show, in order. [counts]: how many channels the provider has of each, when known. */
export function CountryChoices(p: { content: ContentPrefs; counts: Map<Country, number>; panels: Panels; moving: Moving; onChange: (c: ContentPrefs) => void }): JSX.Element {
  const { content, panels } = p
  return (
    <OrderedChoices
      block="countries"
      title={t('countries_title')}
      hint={t('countries_hint')}
      chosen={content.tv}
      id={(it) => it.country.code}
      name={(it) => countryTitle(it.country)}
      tag={(it) => (it.sportOnly ? t('sport_only') : null)}
      panels={panels}
      moving={p.moving}
      onChange={(tv) => p.onChange(content.copy({ tv }))}
      about={t('country_which')}
      choices={(tv, first, change) => [
        <ChoiceRow key="all" text={t('all_channels')} selected={!tv.sportOnly} onClick={() => change(new TvCountry(tv.country, false))} focus={tv.sportOnly ? undefined : { requester: first }} />,
        <ChoiceRow
          key="sport"
          text={t('sport_only')}
          selected={tv.sportOnly}
          onClick={() => change(new TvCountry(tv.country, true))}
          focus={tv.sportOnly ? { requester: first } : undefined}
          detail={t('sport_only_hint')}
        />,
      ]}
      add={(done) => (
        <AddPanel
          title={t('add_country')}
          have={t('have_channels')}
          rest={Country.entries.filter((it) => !content.tv.some((tv) => tv.country === it))}
          counts={p.counts}
          name={countryTitle}
          onDone={() => panels.close()}
          onPick={(it) => done(new TvCountry(it, false))}
        />
      )}
    />
  )
}

function AddPanel<T>(p: { title: string; have: string; rest: readonly T[]; counts: Map<T, number>; name: (it: T) => string; onDone: () => void; onPick: (it: T) => void }): JSX.Element {
  const first = useFocusRequester()
  const [known, others] = useMemo(
    () => knownFirst(p.rest, p.counts, p.name),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [p.counts],
  )
  const row = (it: T, at: boolean, value?: string): JSX.Element => (
    <ChoiceRow key={p.name(it)} text={p.name(it)} selected={false} onClick={() => p.onPick(it)} focus={at ? { requester: first } : undefined} value={value} />
  )
  const lines: ReactNode[] = []
  if (known.length > 0) lines.push(panelHeading(p.have))
  known.forEach((it, i) => lines.push(row(it, i === 0, (p.counts.get(it) as number).toLocaleString(Texts.language))))
  if (known.length > 0 && others.length > 0) lines.push(panelHeading(t('have_none')))
  others.forEach((it, i) => lines.push(row(it, i === 0 && known.length === 0)))
  return (
    <SidePanel title={p.title} onDone={p.onDone} subtitle={t('add_at_end')} first={first}>
      {lines}
    </SidePanel>
  )
}

/**
 * A short list in the viewer's own order, as small tiles: "1 Dutch", "2 English", and Add. OK on one opens what else
 * can be done with it ([choices], and taking it away; the last one always stays). Reorder works as on the Google TV
 * home screen, and as with the profiles: OK picks one up, left and right move it, OK puts it down and Back puts it back.
 */
function OrderedChoices<T>(p: {
  block: string
  title: string
  hint: string
  chosen: readonly T[]
  /** Kotlin's `key`, a name React keeps for itself. */
  id: (it: T) => string
  name: (it: T) => string
  tag?: (it: T) => string | null
  panels: Panels
  moving: Moving
  first?: FocusRequester
  onChange: (list: T[]) => void
  about?: string
  choices?: (it: T, first: FocusRequester, change: (it: T) => void) => ReactNode[]
  add: (done: (it: T) => void) => ReactNode
}): JSX.Element {
  const { chosen, id, name, panels, moving, onChange } = p
  const reordering = moving.block === p.block
  // While reordering: the keys as they stand on the screen, the one picked up, and how they stood before that.
  const [order, setOrder] = useState<string[]>([])
  const [held, setHeld] = useState<string | null>(null)
  const [before, setBefore] = useState<string[]>([])
  const shown = reordering ? sortedBy(chosen, (it) => order.indexOf(id(it))) : chosen.slice()
  const spots = useConst(() => ({}) as { [k: string]: FocusRequester })
  const spot = (k: string): FocusRequester => spots[k] ?? (spots[k] = new FocusRequester())
  const addSpot = useFocusRequester()
  const reorderSpot = useFocusRequester()
  const flow = useSliding()

  const carry = (k: string, to: number): void => {
    setOrder((o) => carried(o, k, to))
    panels.go(spot(k))
  }
  const press = (it: T): void => {
    const k = id(it)
    if (held === null) {
      setBefore(order)
      setHeld(k)
    } else if (held === k) {
      setHeld(null)
      if (order.join() !== before.join()) onChange(shown)
    } else carry(held, order.indexOf(k)) // with a mouse: put it where that one is
  }
  const finish = (): void => {
    setHeld(null)
    moving.set(null)
    panels.go(reorderSpot)
  }
  useBackHandler(reordering, () => {
    if (held !== null) {
      setOrder(before)
      setHeld(null)
    } else finish()
  })
  // Another page of the settings, or the page is gone: nothing stays picked up.
  const leave = useRef(() => {})
  leave.current = () => {
    if (reordering) moving.set(null)
  }
  useEffect(() => () => leave.current(), [])

  const open = (it: T): void => {
    const k = id(it)
    panels.show(
      spot(k),
      <OnePanel
        title={name(it)}
        about={p.about}
        it={it}
        last={chosen.length < 2}
        onDone={() => panels.close()}
        choices={p.choices}
        onChange={(now) => {
          onChange(chosen.map((old) => (id(old) === k ? now : old)))
          panels.close()
        }}
        onRemove={() => {
          const at = chosen.indexOf(it)
          onChange(chosen.filter((old) => id(old) !== k))
          panels.close(spot(id(chosen[at > 0 ? at - 1 : 1])))
        }}
      />,
    )
  }
  const lifted = held === null ? undefined : chosen.find((it) => id(it) === held)

  return (
    <Aside moving={moving} block={p.block} className={css.choices} testId={p.block}>
      <span className={'text-titleMedium ' + css.title}>{p.title}</span>
      <div className={css.hintBox}>
        {/* Keeps its room while reordering, so the tiles stay where they are when a shorter line takes its place. */}
        <span className={'text-bodyMedium lines ' + css.hint + (reordering ? ' ' + css.unseen : '')}>{p.hint}</span>
        {reordering ? <span className={'text-bodyMedium ' + css.how}>{lifted !== undefined ? t('move_this', name(lifted)) : t('move_pick')}</span> : null}
      </div>
      {/* While reordering the remote stays in this line. */}
      <FocusGroup className={css.line} focus={{ exit: () => (reordering ? Cancel : undefined) }}>
        <div className={css.flow} ref={flow}>
          {/* Always drawn in the order they were chosen in and placed by [order], so a tile that moves stays the one the remote is on. */}
          {chosen.map((it) => {
            const k = id(it)
            const i = shown.indexOf(it)
            const isHeld = held === k
            return (
              <OrderTile
                key={k}
                n={i + 1}
                name={name(it)}
                tag={p.tag ? p.tag(it) : null}
                held={isHeld}
                dimmed={held !== null && !isHeld}
                back={isHeld && i > 0 ? () => carry(k, i - 1) : null}
                forward={isHeld && i < shown.length - 1 ? () => carry(k, i + 1) : null}
                requester={i === 0 && p.first ? [p.first, spot(k)] : [spot(k)]}
                onKey={(e) => {
                  if (!isHeld || e.action !== 'down') return false
                  if (e.key === Key.DPAD_LEFT) carry(k, i - 1)
                  else if (e.key === Key.DPAD_RIGHT) carry(k, i + 1)
                  // In the hand it does not leave the line.
                  else return e.key === Key.DPAD_UP || e.key === Key.DPAD_DOWN
                  return true
                }}
                onClick={() => (reordering ? press(it) : open(it))}
              />
            )
          })}
          {!reordering ? (
            <div className={css.spot} style={{ order: chosen.length }}>
              <Pill
                text={t('add_choice')}
                onClick={() =>
                  panels.show(
                    addSpot,
                    p.add((it) => {
                      onChange(chosen.concat([it]))
                      panels.close(spot(id(it)))
                    }),
                  )
                }
                focus={{ requester: addSpot }}
                icon={Sym.Add}
                height={34}
              />
            </div>
          ) : null}
        </div>
        {reordering ? (
          <Pill text={t('done')} onClick={finish} selected height={34} />
        ) : chosen.length > 1 ? (
          <Pill
            text={t('reorder')}
            onClick={() => {
              setOrder(chosen.map(id))
              setHeld(null)
              moving.set(p.block)
              panels.go(spot(id(chosen[0])))
            }}
            focus={{ requester: reorderSpot }}
            icon={Sym.SwapHoriz}
            height={34}
          />
        ) : null}
      </FocusGroup>
    </Aside>
  )
}

/** Compose's `animateBounds` for the children of a wrapping line: whatever moved to another place slides there. */
function useSliding(): (el: HTMLDivElement | null) => void {
  const box = useRef<HTMLDivElement | null>(null)
  const was = useRef<Array<{ el: HTMLElement; x: number; y: number }>>([])
  useLayoutEffect(() => {
    const now = Array.from(box.current ? box.current.children : []).map((c) => {
      const el = c as HTMLElement
      return { el, x: el.offsetLeft, y: el.offsetTop }
    })
    now.forEach((n) => {
      const old = was.current.find((w) => w.el === n.el)
      if (!old || (old.x === n.x && old.y === n.y)) return
      n.el.style.transition = 'none'
      n.el.style.transform = 'translate(' + (old.x - n.x) + 'px,' + (old.y - n.y) + 'px)'
      void n.el.offsetWidth
      n.el.style.transition = ''
      n.el.style.transform = ''
    })
    was.current = now
  })
  return useConst(() => (el: HTMLDivElement | null) => {
    box.current = el
  })
}

/** What can be done with one language or country. */
function OnePanel<T>(p: {
  title: string
  about?: string
  it: T
  last: boolean
  onDone: () => void
  choices?: (it: T, first: FocusRequester, change: (it: T) => void) => ReactNode[]
  onChange: (it: T) => void
  onRemove: () => void
}): JSX.Element {
  const first = useFocusRequester()
  const lines = p.choices ? p.choices(p.it, first, p.onChange) : []
  return (
    <SidePanel title={p.title} onDone={p.onDone} subtitle={p.about} first={first}>
      {lines.concat([
        p.last ? (
          panelNote(t('one_stays'))
        ) : (
          <div key="remove" className={css.remove}>
            <ChoiceRow text={t('remove_named', p.title)} selected={false} onClick={p.onRemove} focus={p.about === undefined ? { requester: first } : undefined} icon={Sym.Close} />
          </div>
        ),
      ])}
    </SidePanel>
  )
}

/** One of the small tiles: its place, its name, and [tag] behind it. [held]: picked up, so larger and ringed, with an arrow to each side it can go to. */
function OrderTile(p: {
  n: number
  name: string
  tag: string | null
  held: boolean
  dimmed: boolean
  back: (() => void) | null
  forward: (() => void) | null
  requester: FocusRequester[]
  onKey: (e: KeyEvent) => boolean
  onClick: () => void
}): JSX.Element {
  return (
    <div className={css.spot + (p.held ? ' ' + css.held : '') + (p.dimmed ? ' ' + css.dimmed : '')} style={{ order: p.n - 1 }}>
      {p.held ? <Turn turn={90} to={p.back} style={{ marginRight: px(6) }} /> : null}
      <Tile
        onClick={p.onClick}
        className={css.tile}
        focus={{ requester: p.requester, onPreviewKey: p.onKey }}
        shape={10}
        scale={p.held ? 1.1 : 1.04}
        color={Ink.SurfaceHi}
        focusedColor={p.held ? Ink.SurfaceHi : Ink.Text}
        focusedContent={p.held ? Ink.Text : Ink.Bg}
        ring={p.held ? undefined : false}
        testId={p.held ? 'held' : undefined}
      >
        <div className={css.tileBox}>
          <span className={'text-labelLarge ' + css.n}>{p.n}</span>
          <span className={'text-labelLarge ' + css.name}>{p.name}</span>
          {p.tag !== null ? <span className={'text-labelSmall ' + css.tag}>{p.tag}</span> : null}
        </div>
      </Tile>
      {p.held ? <Turn turn={-90} to={p.forward} style={{ marginLeft: px(6) }} /> : null}
    </div>
  )
}

/** The remote moves a picked up tile with its arrow keys; these show where to, and are there for a mouse. */
function Turn(p: { turn: number; to: (() => void) | null; style: CSSProperties }): JSX.Element {
  return (
    <div className={css.turn + (p.to ? '' : ' ' + css.unseen)} style={p.style} onClick={p.to ?? undefined}>
      <SymIcon sym={Sym.ExpandMore} size={20} style={{ transform: 'rotate(' + p.turn + 'deg)' }} />
    </div>
  )
}
