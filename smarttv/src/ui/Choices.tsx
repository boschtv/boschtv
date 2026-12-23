/** The lists of languages and countries in the viewer's own order (Choices.kt): in Settings and at the first login. */
import { useMemo, useState, type ReactNode } from 'react'
import { Country } from '../core/Country'
import { Language } from '../core/Language'
import { ContentPrefs, TvCountry } from '../core/Taxonomy'
import { sortedByDescending, sortedWith, take } from '../kit/collections'
import { FocusGroup, useFocusRequester } from '../kit/focus/react'
import { useLaunched } from '../kit/hooks'
import { Pill } from './Components'
import { Sym } from './Sym'
import { Texts, countryTitle, languageTitle, t } from './Texts'
import css from './Choices.module.css'

/** What the viewer watches films and series in, in order: Settings and the first login. */
export function LanguageChoices(p: { content: ContentPrefs; onChange: (c: ContentPrefs) => void }): JSX.Element {
  const { content, onChange } = p
  const choices = useMemo(
    () => sortedWith(Language.choices.filter((it) => content.languages.indexOf(it) < 0), (a, b) => byName(languageTitle(a), languageTitle(b))),
    [content.languages, Texts.language],
  )
  return (
    <OrderedChoices
      testid="languages"
      chosen={content.languages}
      choices={choices}
      id={(it) => it.name}
      name={languageTitle}
      onChange={(languages) => onChange(content.copy({ languages }))}
    />
  )
}

/** The countries whose TV channels to show, in order. [counts]: how many channels the provider has of each, when known. */
export function CountryChoices(p: { content: ContentPrefs; counts: Map<Country, number>; onChange: (c: ContentPrefs) => void }): JSX.Element {
  const { content, counts, onChange } = p
  const chosen = content.tv.map((it) => it.country)
  const chosenKey = content.storedTv
  const rest = useMemo(() => {
    const titles = new Map(Country.entries.map((it) => [it, countryTitle(it)] as [Country, string]))
    const own = sortedByDescending(Array.from(counts.keys()), (it) => counts.get(it) as number)
    const others = sortedWith(Country.entries.filter((it) => !counts.has(it)), (a, b) => byName(titles.get(a) as string, titles.get(b) as string))
    return own.concat(others).filter((it) => chosen.indexOf(it) < 0)
  }, [counts, chosenKey, Texts.language])
  const sportOnly = t('sport_only')
  return (
    <OrderedChoices
      testid="countries"
      chosen={content.tv}
      choices={rest.map((it) => new TvCountry(it, false))}
      // What the provider has comes first; the other countries only when asked for.
      shownFirst={counts.size > 1 ? Array.from(counts.keys()).filter((it) => chosen.indexOf(it) < 0).length : rest.length}
      id={(it) => it.country.code}
      name={(it) => countryTitle(it.country) + (it.sportOnly ? ' \u00b7 ' + sportOnly : '')}
      choiceName={(it) => {
        const n = counts.get(it.country)
        return countryTitle(it.country) + (n === undefined ? '' : ' \u00b7 ' + n)
      }}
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

/** Java's `Collator` in the app's language: "Österreich" with the O, not after Z. */
function byName(a: string, b: string): number {
  return a.localeCompare(b, Texts.language)
}

/**
 * A short list in the viewer's own order, as buttons: "1 Persian", "2 English", "Add". Choosing one opens
 * what can be done with it underneath (put it first, remove it, and [actions]); the last one always stays.
 */
function OrderedChoices<T>(p: {
  testid: string
  chosen: readonly T[]
  choices: readonly T[]
  /** Kotlin's `key`, a name React keeps for itself. */
  id: (it: T) => string
  name: (it: T) => string
  onChange: (list: T[]) => void
  shownFirst?: number
  choiceName?: (it: T) => string
  actions?: (it: T, change: (it: T) => void) => ReactNode
}): JSX.Element {
  const { chosen, choices, id, name, onChange } = p
  const shownFirst = p.shownFirst ?? choices.length
  const choiceName = p.choiceName ?? name
  const [open, setOpen] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [all, setAll] = useState(false)
  // The button that was pressed may be gone afterwards; the remote then goes on from the one it was about.
  const target = useFocusRequester()
  const [at, setAt] = useState<string | null>(null)
  const [refocus, setRefocus] = useState(0)
  useLaunched(async (s) => {
    if (refocus === 0) return
    await s.delay(60)
    target.requestFocus()
  }, [refocus])
  const go = (to: string): void => {
    setAt(to)
    setRefocus((n) => n + 1)
  }

  const i = chosen.findIndex((it) => id(it) === open)
  const picked = i >= 0 ? (chosen[i] as T) : null
  const without = chosen.filter((_, n) => n !== i)
  const move = (it: T, to: number): void => {
    onChange([...without.slice(0, to), it, ...without.slice(to)])
    go(id(it))
  }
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
              focus={at === k ? { requester: target } : undefined}
              selected
              primary={open === k}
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
          {i > 0 ? <Pill text={t('put_first')} onClick={() => move(picked, 0)} selected /> : null}
          {i > 1 ? <Pill text={t('move_forward')} onClick={() => move(picked, i - 1)} selected /> : null}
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
              selected
            />
          ))}
          {!all && shownFirst < choices.length ? <Pill text={t('more_countries')} onClick={() => setAll(true)} selected icon={Sym.ExpandMore} /> : null}
        </FocusGroup>
      ) : null}
    </div>
  )
}
