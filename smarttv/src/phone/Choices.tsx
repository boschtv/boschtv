import { useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { Country } from '../core/Country'
import { Language } from '../core/Language'
import { TvCountry, type ContentPrefs } from '../core/Taxonomy'
import { carried, knownFirst } from '../ui/choosing'
import { countryTitle, languageTitle, t } from '../ui/Texts'
import { Icon, PhoneIcon, PickLine, Sheet, SheetLine, SheetSection } from './parts'
import css from './Choices.module.css'

/**
 * The languages of films and series and the countries of the TV channels, each in the viewer's own order, as
 * the TV's (ui/Choices.tsx): in Settings and at the first login. [counts]: how much the provider has of each.
 */
export function LanguageChoices(p: { content: ContentPrefs; counts?: Map<Language, number>; onChange: (c: ContentPrefs) => void }): JSX.Element {
  const { content } = p
  return (
    <Ordered
      testId="languages"
      chosen={content.languages}
      id={(it) => it.name}
      name={languageTitle}
      onChange={(languages) => p.onChange(content.copy({ languages }))}
      add={(done, onClose) => (
        <AddSheet
          title={t('add_language')}
          have={t('have_titles')}
          rest={Language.choices.filter((it) => content.languages.indexOf(it) < 0)}
          counts={p.counts}
          name={languageTitle}
          onPick={done}
          onClose={onClose}
        />
      )}
    />
  )
}

export function CountryChoices(p: { content: ContentPrefs; counts?: Map<Country, number>; onChange: (c: ContentPrefs) => void }): JSX.Element {
  const { content } = p
  return (
    <Ordered
      testId="countries"
      chosen={content.tv}
      id={(it) => it.country.code}
      name={(it) => countryTitle(it.country)}
      tag={(it) => (it.sportOnly ? t('sport_only') : null)}
      onChange={(tv) => p.onChange(content.copy({ tv }))}
      about={t('country_which')}
      choices={(tv, change) => (
        <>
          <SheetLine label={t('all_channels')} on={!tv.sportOnly} onTap={() => change(new TvCountry(tv.country, false))} />
          <SheetLine label={t('sport_only')} detail={t('sport_only_hint')} on={tv.sportOnly} onTap={() => change(new TvCountry(tv.country, true))} />
        </>
      )}
      add={(done, onClose) => (
        <AddSheet
          title={t('add_country')}
          have={t('have_channels')}
          rest={Country.entries.filter((it) => !content.tv.some((tv) => tv.country === it))}
          counts={p.counts}
          name={countryTitle}
          onPick={(it) => done(new TvCountry(it, false))}
          onClose={onClose}
        />
      )}
    />
  )
}

const NONE = new Map<never, number>()

function AddSheet<T>(p: { title: string; have: string; rest: readonly T[]; counts?: Map<T, number>; name: (it: T) => string; onPick: (it: T) => void; onClose: () => void }): JSX.Element {
  const counts: Map<T, number> = p.counts ?? NONE
  const [known, others] = knownFirst(p.rest, counts, p.name)
  const line = (it: T) => <PickLine key={p.name(it)} label={p.name(it)} count={counts.get(it)} on={null} onTap={() => p.onPick(it)} />
  return (
    <Sheet title={p.title} subtitle={t('add_at_end')} onClose={p.onClose} testId="add-choice">
      {known.length > 0 ? <SheetSection title={p.have} /> : null}
      {known.map(line)}
      {known.length > 0 && others.length > 0 ? <SheetSection title={t('have_none')} /> : null}
      {others.map(line)}
    </Sheet>
  )
}

/** A finger on the handle of a row: which one, where it came down, its place then, and how far it has gone. */
interface Drag {
  readonly key: string
  readonly y: number
  readonly from: number
  readonly dy: number
}

/**
 * A short list in the viewer's own order: a tap on a row opens what can be done with it ([choices], and taking it
 * away; the last one always stays), and its handle takes it to another place.
 */
function Ordered<T>(p: {
  testId: string
  chosen: readonly T[]
  /** Kotlin's `key`, a name React keeps for itself. */
  id: (it: T) => string
  name: (it: T) => string
  tag?: (it: T) => string | null
  onChange: (list: T[]) => void
  about?: string
  choices?: (it: T, change: (it: T) => void) => ReactNode
  add: (done: (it: T) => void, onClose: () => void) => ReactNode
}): JSX.Element {
  const { chosen, id, name, onChange } = p
  const ids = chosen.map(id)
  // A row stays where it is in the page and is only shown elsewhere: the one under the finger must not be replaced.
  const [laid, setLaid] = useState(ids)
  const rows = laid.filter((k) => ids.indexOf(k) >= 0).concat(ids.filter((k) => laid.indexOf(k) < 0))
  if (rows.join() !== laid.join()) setLaid(rows)
  // The order on screen, until it is the one that is kept.
  const [moved, setMoved] = useState<{ of: string; order: string[] } | null>(null)
  const order = moved !== null && moved.of === ids.join() ? moved.order : ids
  const [drag, setDrag] = useState<Drag | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)

  const move = (next: string[]) => setMoved({ of: ids.join(), order: next })
  const keep = (next: string[]) => {
    if (next.join() !== ids.join()) onChange(next.map((k) => chosen[ids.indexOf(k)] as T))
  }
  const onMove = (e: PointerEvent<HTMLElement>) => {
    if (drag === null || !e.isPrimary) return
    const dy = e.clientY - drag.y
    setDrag({ ...drag, dy })
    const height = (e.currentTarget.parentElement as HTMLElement).offsetHeight
    const to = Math.max(0, Math.min(order.length - 1, drag.from + Math.round(dy / height)))
    if (to !== order.indexOf(drag.key)) move(carried(order, drag.key, to))
  }
  const onDrop = (e: PointerEvent<HTMLElement>) => {
    if (drag === null || !e.isPrimary) return
    setDrag(null)
    keep(order)
  }
  const onKey = (e: KeyboardEvent, k: string) => {
    const by = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0
    if (by === 0) return
    e.preventDefault()
    const next = carried(order, k, order.indexOf(k) + by)
    move(next)
    keep(next)
  }

  const one = chosen.find((it) => id(it) === open)
  return (
    <div className={css.list} data-testid={p.testId}>
      {rows.map((k, i) => {
        const it = chosen[ids.indexOf(k)] as T
        const mine = drag?.key === k ? drag : null
        const place = order.indexOf(k)
        const tag = p.tag?.(it) ?? null
        return (
          <div
            key={k}
            className={css.item + (mine ? ' ' + css.carried : '')}
            style={{ transform: mine ? `translateY(calc(${(mine.from - i) * 100}% + ${mine.dy}px))` : `translateY(${(place - i) * 100}%)` }}
            data-testid="choice"
            data-place={place + 1}
          >
            {chosen.length > 1 ? (
              <button
                className={css.grip}
                data-carries
                aria-label={t('reorder') + ' ' + name(it)}
                onPointerDown={(e) => {
                  if (drag !== null || !e.isPrimary) return
                  e.currentTarget.setPointerCapture(e.pointerId)
                  setDrag({ key: k, y: e.clientY, from: place, dy: 0 })
                }}
                onPointerMove={onMove}
                onPointerUp={onDrop}
                onPointerCancel={onDrop}
                onKeyDown={(e) => onKey(e, k)}
              >
                <PhoneIcon name="grip" size={22} />
              </button>
            ) : null}
            <button className={css.open} onClick={() => setOpen(k)}>
              <span className={css.n}>{place + 1}</span>
              <span className={css.name}>{name(it)}</span>
              {tag !== null ? <span className={css.tag}>{tag}</span> : null}
              <PhoneIcon name="chevron" size={22} style={{ color: 'var(--ink-muted)' }} />
            </button>
          </div>
        )
      })}
      <button className={css.add} onClick={() => setAdding(true)}>
        <Icon sym="Add" size={22} />
        {t('add_choice')}
      </button>

      {one !== undefined ? (
        <Sheet title={name(one)} subtitle={p.about} onClose={() => setOpen(null)} testId="one-choice">
          {p.choices?.(one, (now) => {
            setOpen(null)
            onChange(chosen.map((old) => (old === one ? now : old)))
          })}
          {chosen.length > 1 ? (
            <SheetLine
              icon="Close"
              label={t('remove_named', name(one))}
              on={false}
              onTap={() => {
                setOpen(null)
                onChange(chosen.filter((old) => old !== one))
              }}
            />
          ) : (
            <p className={css.stays}>{t('one_stays')}</p>
          )}
        </Sheet>
      ) : null}
      {adding
        ? p.add(
            (it) => {
              setAdding(false)
              onChange(chosen.concat([it]))
            },
            () => setAdding(false),
          )
        : null}
    </div>
  )
}
