import { useState } from 'react'
import { Country } from '../core/Country'
import { Language } from '../core/Language'
import { TvCountry, type ContentPrefs } from '../core/Taxonomy'
import { countryTitle, languageTitle, t } from '../ui/Texts'
import { Chip } from './parts'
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
      choices={rest(Language.choices, p.counts, content.languages, languageTitle)}
      id={(it) => it.name}
      name={languageTitle}
      count={(it) => p.counts?.get(it)}
      more={t('other_languages')}
      onChange={(languages) => p.onChange(content.copy({ languages }))}
    />
  )
}

export function CountryChoices(p: { content: ContentPrefs; counts?: Map<Country, number>; onChange: (c: ContentPrefs) => void }): JSX.Element {
  const { content } = p
  const chosen = content.tv.map((it) => it.country)
  return (
    <Ordered
      testId="countries"
      chosen={content.tv}
      choices={rest(Country.entries, p.counts, chosen, countryTitle).map((it) => new TvCountry(it))}
      id={(it) => it.country.code}
      name={(it) => countryTitle(it.country) + (it.sportOnly ? ' · ' + t('sport_only') : '')}
      count={(it) => p.counts?.get(it.country)}
      more={t('more_countries')}
      onChange={(tv) => p.onChange(content.copy({ tv }))}
      option={{ label: t('sport_only'), on: (it) => it.sportOnly, change: (it) => new TvCountry(it.country, !it.sportOnly) }}
    />
  )
}

/** What is not chosen yet: what the provider has most of first, then the others by name. */
function rest<T>(all: readonly T[], counts: Map<T, number> | undefined, chosen: readonly T[], name: (it: T) => string): T[] {
  return all
    .filter((it) => chosen.indexOf(it) < 0)
    .sort((a, b) => (counts?.get(b) ?? 0) - (counts?.get(a) ?? 0) || name(a).localeCompare(name(b)))
}

/** Numbered chips: a tap on one offers to move it, or take it out (the last one stays); "Add" shows the others. */
function Ordered<T>(p: {
  testId: string
  chosen: readonly T[]
  choices: readonly T[]
  id: (it: T) => string
  name: (it: T) => string
  /** How much the provider has of it, when known: behind its name, and what it has none of behind [more]. */
  count: (it: T) => number | undefined
  more: string
  onChange: (list: T[]) => void
  option?: { label: string; on: (it: T) => boolean; change: (it: T) => T }
}): JSX.Element {
  const { chosen, id, name, onChange, option } = p
  const [open, setOpen] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [all, setAll] = useState(false)
  const own = p.choices.filter((it) => p.count(it) !== undefined)
  const shown = all || own.length === 0 ? p.choices : own
  const counted = (it: T) => name(it) + (p.count(it) === undefined ? '' : ' · ' + p.count(it))
  const i = chosen.findIndex((it) => id(it) === open)
  const picked = i >= 0 ? (chosen[i] as T) : null
  const without = chosen.filter((_, n) => n !== i)
  const move = (to: number) => picked !== null && onChange([...without.slice(0, to), picked, ...without.slice(to)])
  return (
    <div data-testid={p.testId}>
      <div className={css.chips}>
        {chosen.map((it, n) => (
          <Chip
            key={id(it)}
            label={n + 1 + '  ' + counted(it)}
            on={open === id(it)}
            onTap={() => {
              setAdding(false)
              setOpen(open === id(it) ? null : id(it))
            }}
          />
        ))}
        {p.choices.length > 0 ? (
          <Chip
            label={(adding ? '− ' : '+ ') + t('add_choice')}
            onTap={() => {
              setOpen(null)
              setAdding(!adding)
            }}
          />
        ) : null}
      </div>
      {picked !== null ? (
        <div className={css.chips + ' ' + css.under}>
          {i > 0 ? <Chip label="‹" onTap={() => move(i - 1)} /> : null}
          {i < chosen.length - 1 ? <Chip label="›" onTap={() => move(i + 1)} /> : null}
          {option ? <Chip label={option.label} on={option.on(picked)} onTap={() => onChange(chosen.map((it, n) => (n === i ? option.change(it) : it)))} /> : null}
          {chosen.length > 1 ? (
            <Chip
              label={t('remove_choice')}
              onTap={() => {
                setOpen(null)
                onChange(without)
              }}
            />
          ) : null}
        </div>
      ) : null}
      {adding ? (
        <div className={css.chips + ' ' + css.under}>
          {shown.map((it) => (
            <Chip
              key={id(it)}
              label={counted(it)}
              onTap={() => {
                setAdding(false)
                onChange([...chosen, it])
              }}
            />
          ))}
          {shown.length < p.choices.length ? <Chip label={p.more} onTap={() => setAll(true)} /> : null}
        </div>
      ) : null}
    </div>
  )
}
