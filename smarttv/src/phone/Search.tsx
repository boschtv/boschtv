import { useEffect, useMemo, useRef, useState } from 'react'
import { maskHas } from '../core/Kt'
import { Genre, Mix } from '../core/Taxonomy'
import type { Card } from '../data/Catalog'
import type { Hit } from '../data/LiveSearch'
import type { LiveChannel } from '../data/LiveChannels'
import { KIND_MOVIE, KIND_SERIES } from '../data/db/Entities'
import { sameYears, Wanted, type Part, type Years } from '../data/Wanted'
import { sortedBy } from '../kit/collections'
import { useConst, useFlow, useLaunched, useProduce } from '../kit/hooks'
import { orNull } from '../kit/scope'
import { Playback } from '../player/Playback'
import { hm } from '../player/TimelineClock'
import { sized, useContainer } from '../ui/Components'
import { useLiveHits } from '../ui/LiveSearch'
import { genreChoices, useGenreTiles, Line, look, lookFurther, othersToo, sortChoices, sortedAs, useOthers, withoutFilters, type Found, type Others } from '../ui/Search'
import { counted, genreTitle, kindTitle, mixTitle, partTitle, plural, sortTitle, spokenIn, t, wantedTitle, yearsTitle } from '../ui/Texts'
import { Button, Chip, ClearChip, Empty, Grid, Icon, PhoneIcon, PickLine, Picture, Poster, Row, Scroller, Sheet } from './parts'
import css from './Search.module.css'

/**
 * The Search tab, as the TV's search page: type a name, choose kinds, genres and years, or both at once. The field
 * (the phone's own keyboard) and the filters stay at the top; each filter opens as a sheet.
 */
export function SearchTab(p: { toTop: number }): JSX.Element {
  const c = useContainer()
  const kids = useFlow(c.profiles.active)?.kids ?? false
  const [chosen, setChosen] = useState(() => new Wanted())
  const w = chosen.kids === kids ? chosen : chosen.copy({ kids })
  const [found, setFound] = useState<Found | null>(null)
  /** The filter whose sheet is open. */
  const [sheet, setSheet] = useState<Line | null>(null)
  /** Another list starts at its top. */
  const [jumps, setJumps] = useState(0)
  const input = useRef<HTMLInputElement | null>(null)
  const change = (to: Wanted) => {
    setChosen(to)
    setJumps((n) => n + 1)
  }
  const clear = () => change(new Wanted({ text: w.text }))

  // A genre or a year says nothing about a channel, so with a filter on only films and series are meant.
  const hits = useLiveHits(w.text)
  const only = w.typed && w.parts.length === 0
  const live = only ? hits : null
  const text = useRef(w.text)
  const renamed = useFlow(c.catalog.renamed)
  useLaunched(
    async (s) => {
      const typed = w.text !== text.current
      text.current = w.text
      if (!w.asked) return setFound(null)
      if (typed) await s.delay(180)
      const it = await s.guard(orNull(() => look(c.catalog, w)))
      if (!it) return
      setFound(it)
      // Not for what is found on the way to the word that is being typed.
      await s.delay(600)
      if (w.typed) await orNull(() => c.catalog.settleNames(it.cards))
    },
    [w.id, renamed],
  )
  const further = useRef<Found | null>(null)
  const more = (f: Found) => {
    if (further.current === f) return
    further.current = f
    void lookFurther(c.catalog, f).then((it) => setFound((now) => (now === f ? it : now)))
  }

  const others = useOthers(w, c.catalog)

  // The Search tab tapped again: back to the top, and ready to type.
  useEffect(() => {
    if (p.toTop > 0) input.current?.focus()
  }, [p.toTop])

  const f = w.asked ? found : null
  const onLive = live !== null && !(live.channels.length === 0 && live.onNow.length === 0)
  const set = (it: Line) => (it === Line.KIND ? w.kind !== null : it === Line.GENRES ? w.genres !== 0 : it === Line.YEARS ? w.years.length > 0 : w.sort !== null)
  return (
    // Looking through the results is done with the keyboard out of the way.
    <Scroller tabs toTop={p.toTop + jumps} onScroll={() => input.current?.blur()}>
      <header className={css.top}>
        <form
          className={css.field}
          role="search"
          onSubmit={(e) => {
            e.preventDefault()
            input.current?.blur()
          }}
        >
          <Icon sym="Search" size={22} />
          <input
            ref={input}
            className={css.input}
            type="search"
            enterKeyHint="search"
            value={w.text}
            placeholder={t('search_field')}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            onChange={(e) => setChosen(w.copy({ text: e.target.value }))}
          />
          {w.text !== '' ? (
            <button
              type="button"
              className={css.clear}
              aria-label={t('key_clear')}
              onClick={() => {
                setChosen(w.copy({ text: '' }))
                input.current?.focus()
              }}
            >
              <PhoneIcon name="close" size={20} />
            </button>
          ) : null}
        </form>
        <div className={css.chips}>
          {w.parts.length > 0 || w.sort !== null ? <ClearChip label={t('clear_filters')} onTap={clear} /> : null}
          {Line.entries.map((it) => (
            <Chip key={it.name} label={set(it) ? it.value(w) : t(it.label)} on={set(it)} opens onTap={() => setSheet(it)} testId={'filter-' + it.name} />
          ))}
        </div>
      </header>
      {f === null ? <Start kids={kids} onGenres={(genres) => change(w.copy({ genres }))} /> : null}
      {f !== null && onLive ? <LiveResults channels={live.channels} onNow={live.onNow} /> : null}
      {f === null ? null : f.total > 0 ? (
        <>
          <Heading text={wantedTitle(f.w)} count={counted(f.w, f.total)} />
          <Grid cards={f.cards} onEnd={f.cards.length < f.total ? () => more(f) : undefined} />
        </>
      ) : onLive || (only && live === null) ? null : f.plainTotal === 0 && f.drop === null ? ( // Still looking on live TV: "nothing" would be too soon.
        <Empty text={f.w.typed ? t('nothing_found_for', f.w.text.trim()) : t('nothing_found_filter')} />
      ) : (
        <Help f={f} onPlain={clear} onDrop={(part) => change(w.without(part))} />
      )}
      {f !== null && othersToo(f) ? <OtherLanguages others={others} /> : null}
      {sheet ? <FilterSheet line={sheet} w={w} total={found !== null && found.w.id === w.id ? found.total : null} onChange={change} onClose={() => setSheet(null)} /> : null}
    </Scroller>
  )
}

function Heading(p: { text: string; count?: string }): JSX.Element {
  return (
    <h2 className={css.heading}>
      {p.text}
      {p.count !== undefined ? <span className={css.count} data-testid="search-count">{p.count}</span> : null}
    </h2>
  )
}

/** The button to look in every language, and then what is there in the ones the viewer does not follow. */
function OtherLanguages(p: { others: Others }): JSX.Element {
  const { asked, there, ask } = p.others
  const cards = useMemo(() => (there ?? []).map((it) => it.card), [there])
  const words = useMemo(() => (there ?? []).map((it) => spokenIn(it.languages)), [there])
  if (cards.length > 0) {
    return (
      <>
        <Heading text={t('in_other_languages')} />
        <Grid cards={cards} words={words} />
      </>
    )
  }
  if (there !== null) return <p className={css.why}>{t('nothing_other_languages')}</p>
  return (
    <div className={css.ways}>
      <Button label={t(asked ? 'loading' : 'search_all_languages')} kind="plain" onTap={ask} />
    </div>
  )
}

/** Before anything is asked: what is popular, and every genre. */
function Start(p: { kids: boolean; onGenres: (bits: number) => void }): JSX.Element {
  const c = useContainer()
  const { kids } = p
  const popular = useProduce<readonly Card[]>([], async () => (await orNull(() => c.recommender.popular(0, kids))) ?? [], [kids])
  const genres = useGenreTiles(0, kids)
  return (
    <>
      {popular.length > 0 ? (
        <Row title={t('popular_now')} cards={popular}>
          {popular.map((card) => (
            <Poster key={card.key} card={card} />
          ))}
        </Row>
      ) : null}
      {genres.length > 0 ? (
        <>
          <Heading text={t('filter_genres')} />
          <div className={css.genres}>
            {genres.map((g) => (
              <button key={g.bits} className={css.genre} onClick={() => p.onGenres(g.bits)}>
                {g.art !== null ? (
                  <span className={css.genreArt}>
                    <Picture src={sized(g.art, 'w300')} />
                  </span>
                ) : null}
                <span className={css.genreName}>{g.name}</span>
              </button>
            ))}
          </div>
        </>
      ) : null}
    </>
  )
}

/** Nothing matches: what there would be without the filters, and the ways to get there. */
function Help(p: { f: Found; onPlain: () => void; onDrop: (part: Part) => void }): JSX.Element {
  const { w, plain, plainTotal, drop } = p.f
  return (
    <>
      <Heading text={wantedTitle(w)} count={counted(w, 0)} />
      <p className={css.why}>{withoutFilters(p.f)}</p>
      <div className={css.ways}>
        {plainTotal > 0 ? <Button label={plural('show_those', plainTotal)} kind="main" onTap={p.onPlain} /> : null}
        {drop !== null ? <Button label={t('only_drop', partTitle(w, drop))} kind="plain" onTap={() => p.onDrop(drop)} /> : null}
      </div>
      {plain.length > 0 ? (
        <>
          <Heading text={t('without_filters')} />
          <Grid cards={plain.slice(0, 9)} />
        </>
      ) : null}
    </>
  )
}

/** One filter: every choice with how many titles it gives. One that leaves no doubt closes at once. */
function FilterSheet(p: { line: Line; w: Wanted; total: number | null; onChange: (w: Wanted) => void; onClose: () => void }): JSX.Element {
  const { line, w, onChange, onClose } = p
  const catalog = useContainer().catalog
  // The number stays while the next one is looked up, so nothing flickers.
  const n = useRef(p.total)
  if (p.total !== null) n.current = p.total
  const thisYear = useConst(() => new Date().getFullYear())
  const kinds = useProduce<Map<number | null, number> | null>(null, async () => (line === Line.KIND ? await orNull(() => catalog.kindCounts(w)) : null), [])
  const genres = useProduce<Map<Genre, number> | null>(null, async () => (line === Line.GENRES ? ((await orNull(() => catalog.genreCounts(w))) ?? new Map()) : null), [w.id])
  const years = useProduce<Array<[Years, number]> | null>(null, async () => (line === Line.YEARS ? ((await orNull(() => catalog.yearCounts(w, thisYear))) ?? []) : null), [])
  const title = t(line.label)
  const one = (to: Wanted) => {
    onChange(to)
    onClose()
  }
  if (line === Line.KIND) {
    return (
      <Sheet title={title} onClose={onClose}>
        {[null, KIND_MOVIE, KIND_SERIES].map((k) => (
          <PickLine key={String(k)} label={kindTitle(k)} count={kinds === null ? null : (kinds.get(k) ?? 0)} on={w.kind === k} onTap={() => one(w.copy({ kind: k }))} testId={'choice-' + (k ?? 'all')} />
        ))}
      </Sheet>
    )
  }
  if (line === Line.SORT) {
    return (
      <Sheet title={title} onClose={onClose}>
        {sortChoices(w).map((it) => (
          <PickLine key={it.name} label={sortTitle(it.name)} on={w.order === it} onTap={() => one(sortedAs(w, it))} testId={'choice-' + it.name} />
        ))}
      </Sheet>
    )
  }
  const foot = <Button label={w.asked && n.current !== null ? plural('show_n_titles', n.current) : t('done')} kind="accent" wide onTap={onClose} />
  if (line === Line.GENRES) {
    return (
      <Sheet title={title} onClose={onClose} action={w.genres !== 0 ? { label: t('all_genres'), onTap: () => onChange(w.copy({ genres: 0 })) } : null} foot={foot}>
        {genreChoices(w, genres).map((it) => (
          <PickLine key={it.name} label={genreTitle(it.name)} count={genres?.get(it) ?? 0} on={maskHas(w.genres, it.bit)} onTap={() => onChange(w.toggleGenre(it))} testId={'choice-' + it.name} />
        ))}
      </Sheet>
    )
  }
  const all = (years ?? []).map((it) => it[0])
  w.years.forEach((it) => {
    if (!all.some((y) => sameYears(y, it))) all.push(it)
  })
  return (
    <Sheet title={title} onClose={onClose} action={w.years.length > 0 ? { label: t('any_year'), onTap: () => onChange(w.copy({ years: [] })) } : null} foot={foot}>
      {all.map((it) => (
        <PickLine key={it.from} label={yearsTitle(it)} count={years?.find((y) => sameYears(y[0], it))?.[1] ?? 0} on={w.has(it)} onTap={() => onChange(w.toggleYears(it))} testId={'choice-' + it.from} />
      ))}
      <p className={css.note}>{t('only_years_with')}</p>
    </Sheet>
  )
}

/** Matching channels in a row, and under it what is on now; a tap on either plays the channel. */
function LiveResults(p: { channels: readonly LiveChannel[]; onNow: readonly Hit[] }): JSX.Element {
  return (
    <>
      {p.channels.length > 0 ? (
        <>
          <h2 className={css.section}>{t('channels')}</h2>
          <div className={css.channels}>
            {p.channels.map((ch) => (
              <button key={ch.family} className={css.channel} onClick={() => Playback.live(ch.main.id)}>
                {ch.logo && ch.logo.trim() !== '' ? <img className={css.channelLogo} src={ch.logo} alt={ch.name} loading="lazy" /> : <span>{ch.name}</span>}
              </button>
            ))}
          </div>
        </>
      ) : null}
      {p.onNow.length > 0 ? (
        <>
          <h2 className={css.section}>{t('on_now')}</h2>
          {p.onNow.slice(0, 8).map((h) => {
            const a = h.airing
            const logo = h.channel.logo ?? a.logo
            return (
              <button key={h.channel.family + ':' + a.start} className={css.airing} onClick={() => Playback.live(h.channel.main.id)}>
                <span className={css.airingLogo}>{logo && logo.trim() !== '' ? <img className={css.channelLogo} src={logo} alt={h.channel.name} loading="lazy" /> : null}</span>
                <span className={css.airingText}>
                  <span className={css.airingTitle}>{a.title}</span>
                  <span className={css.airingMeta}>{h.channel.name + ' · ' + hm(a.start) + ' – ' + hm(a.stop)}</span>
                </span>
              </button>
            )
          })}
        </>
      ) : null}
    </>
  )
}
