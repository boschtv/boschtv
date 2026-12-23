/** The lists of languages and countries in the viewer's own order (Choices.kt): in Settings and at the first login. */
import { useMemo, useState, type ReactNode } from 'react'
import { Country } from '../core/Country'
import { Language } from '../core/Language'
import { ContentPrefs, TvCountry } from '../core/Taxonomy'
import { sortedByDescending, sortedWith, take } from '../kit/collections'
import { FocusGroup, useFocusRequester } from '../kit/focus/react'
import { useConst, useLatest, useLaunched } from '../kit/hooks'
import { Key, type KeyEvent } from '../kit/keys'
import { Pill } from './Components'
import { Sym } from './Sym'
import { Texts, countryTitle, languageTitle, t } from './Texts'
import css from './Choices.module.css'

/**
 * What the viewer watches films and series in, in order: Settings and the first login. [counts]: how many of
 * them the provider has in each language, when known.
 */
export function LanguageChoices(p: { content: ContentPrefs; counts: Map<Language, number>; onChange: (c: ContentPrefs) => void }): JSX.Element {
  const { content, counts, onChange } = p
  const rest = useMemo(() => providersFirst(Language.choices, counts, content.languages, languageTitle), [counts, content.languages, Texts.language])
  return (
    <OrderedChoices
      testid="languages"
      chosen={content.languages}
      choices={rest}
      shownFirst={firstOf(rest, counts)}
      more={t('other_languages')}
      id={(it) => it.name}
      name={languageTitle}
      choiceName={(it) => withCount(languageTitle(it), counts.get(it))}
      onChange={(languages) => onChange(content.copy({ languages }))}
    />
  )
}

/** The countries whose TV channels to show, in order. [counts]: how many channels the provider has of each, when known. */
export function CountryChoices(p: { content: ContentPrefs; counts: Map<Country, number>; onChange: (c: ContentPrefs) => void }): JSX.Element {
  const { content, counts, onChange } = p
  const chosen = content.tv.map((it) => it.country)
  const chosenKey = content.storedTv
  const rest = useMemo(() => providersFirst(Country.entries, counts, chosen, countryTitle), [counts, chosenKey, Texts.language])
  const sportOnly = t('sport_only')
  return (
    <OrderedChoices
      testid="countries"
      chosen={content.tv}
      choices={rest.map((it) => new TvCountry(it, false))}
      shownFirst={firstOf(rest, counts)}
      more={t('more_countries')}
      id={(it) => it.country.code}
      name={(it) => countryTitle(it.country) + (it.sportOnly ? ' \u00b7 ' + sportOnly : '')}
      choiceName={(it) => withCount(countryTitle(it.country), counts.get(it.country))}
      onChange={(tv) => onChange(content.copy({ tv }))}
      actions={(it, change) => (
        <>
          <Pill text={t('all_channels')} onClick={() => change(new TvCountry(it.country, false))} selected primary={!it.sportOnly} />
          <Pill text={sportOnly} onClick={() => change(new TvCountry(it.country, true))} selected primary={it.sportOnly} />
        </>
      )}
    />
  )
}

/** What is not chosen yet: what the provider has first, most of it in front, then the others by name. */
function providersFirst<T>(all: readonly T[], counts: Map<T, number>, chosen: readonly T[], name: (it: T) => string): T[] {
  const own = sortedByDescending(Array.from(counts.keys()), (it) => counts.get(it) as number)
  const others = all.filter((it) => !counts.has(it)).map((it) => ({ it, title: name(it) }))
  return own.concat(sortedWith(others, (a, b) => byName(a.title, b.title)).map((o) => o.it)).filter((it) => chosen.indexOf(it) < 0)
}

/** How many of them to show before "More": what the provider has, or all when that says nothing. */
function firstOf<T>(rest: readonly T[], counts: Map<T, number>): number {
  const own = rest.filter((it) => counts.has(it)).length
  return own > 0 && counts.size > 1 ? own : rest.length
}

const withCount = (title: string, n: number | undefined): string => title + (n === undefined ? '' : ' \u00b7 ' + n)

/** Java's `Collator` in the app's language: "Österreich" with the O, not after Z. */
function byName(a: string, b: string): number {
  return a.localeCompare(b, Texts.language)
}

/**
 * A short list in the viewer's own order, as buttons: "1 Persian", "2 English", "Add". Choosing one picks it
 * up: left and right then move it ("‹ 1 Persian ›") until it is chosen again. Underneath is what else can be
 * done with it (remove it, and [actions]); the last one always stays.
 */
function OrderedChoices<T>(p: {
  testid: string
  chosen: readonly T[]
  choices: readonly T[]
  /** Kotlin's `key`, a name React keeps for itself. */
  id: (it: T) => string
  name: (it: T) => string
  onChange: (list: T[]) => void
  shownFirst: number
  more: string
  choiceName: (it: T) => string
  actions?: (it: T, change: (it: T) => void) => ReactNode
}): JSX.Element {
  const { chosen, choices, id, name, onChange, shownFirst, choiceName } = p
  const [open, setOpen] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [all, setAll] = useState(false)
  // The button that was pressed may be gone afterwards; the remote then goes on from the one it was about,
  // which is only there once the choice has been saved.
  const target = useFocusRequester()
  const [at, setAt] = useState<string | null>(null)
  const [refocus, setRefocus] = useState(0)
  useLaunched(async (s) => {
    if (refocus === 0) return
    for (let n = 1; n <= 16; n++) {
      await s.delay(60)
      if (target.requestFocus()) break
    }
  }, [refocus])
  const go = (to: string): void => {
    setAt(to)
    setRefocus((n) => n + 1)
  }

  const i = chosen.findIndex((it) => id(it) === open)
  const picked = i >= 0 ? (chosen[i] as T) : null
  const without = chosen.filter((_, n) => n !== i)
  const move = (to: number): void => {
    if (picked === null || to < 0 || to >= chosen.length) return
    onChange([...without.slice(0, to), picked, ...without.slice(to)])
    go(id(picked))
  }
  // Left and right on the one that is picked up; at either end it stays where it is, and so does the remote.
  const step = useLatest((by: number): boolean => {
    if (picked === null || chosen.length < 2) return false
    move(i + by)
    return true
  })
  const onPreviewKey = useConst(() => (e: KeyEvent) =>
    e.action === 'down' && (e.key === Key.DPAD_LEFT || e.key === Key.DPAD_RIGHT) && step.current(e.key === Key.DPAD_LEFT ? -1 : 1))
  return (
    <div className={css.choices} data-testid={p.testid}>
      <FocusGroup className={css.flow}>
        {chosen.map((it, n) => {
          const k = id(it)
          return (
            <Pill
              key={k}
              text={n + 1 + '\u00a0 ' + name(it)}
              onClick={() => {
                setAdding(false)
                setOpen(open === k ? null : k)
              }}
              focus={{ requester: at === k ? target : undefined, onPreviewKey: open === k ? onPreviewKey : undefined }}
              selected
              primary={open === k}
              back={open === k && n > 0 ? () => move(n - 1) : null}
              forward={open === k && n < chosen.length - 1 ? () => move(n + 1) : null}
            />
          )
        })}
        {choices.length > 0 ? (
          <Pill
            text={t('add_choice')}
            onClick={() => {
              setOpen(null)
              setAdding(!adding)
            }}
            selected
            icon={adding ? Sym.ExpandLess : Sym.Add}
          />
        ) : null}
      </FocusGroup>
      {picked !== null ? (
        <FocusGroup className={css.flow}>
          {p.actions?.(picked, (next) => onChange(chosen.map((old) => (id(old) === id(picked) ? next : old))))}
          {chosen.length > 1 ? (
            <Pill
              text={t('remove_choice')}
              onClick={() => {
                setOpen(null)
                onChange(without)
                go(id(chosen[i > 0 ? i - 1 : 1] as T))
              }}
              selected
            />
          ) : null}
        </FocusGroup>
      ) : null}
      {adding ? (
        <FocusGroup className={css.flow}>
          {(all ? choices : take(choices, shownFirst)).map((it) => (
            <Pill
              key={id(it)}
              text={choiceName(it)}
              onClick={() => {
                setAdding(false)
                setOpen(id(it))
                onChange([...chosen, it])
                go(id(it))
              }}
              focus={at === id(it) ? { requester: target } : undefined}
              selected
            />
          ))}
          {!all && shownFirst < choices.length ? (
            <Pill
              text={p.more}
              onClick={() => {
                setAll(true)
                go(id(choices[shownFirst] as T))
              }}
              selected
              icon={Sym.ExpandMore}
            />
          ) : null}
        </FocusGroup>
      ) : null}
    </div>
  )
}
