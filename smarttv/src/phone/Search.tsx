import { useEffect, useRef, useState } from 'react'
import type { Card } from '../data/Catalog'
import type { Hit } from '../data/LiveSearch'
import type { LiveChannel } from '../data/LiveChannels'
import { useLaunched } from '../kit/hooks'
import { Playback } from '../player/Playback'
import { hm } from '../player/TimelineClock'
import { useContainer } from '../ui/Components'
import { useLiveHits } from '../ui/LiveSearch'
import { t } from '../ui/Texts'
import { GenreTiles } from './Browse'
import { usePopular } from './Home'
import { Empty, Grid, Icon, PhoneIcon, Poster, Row, Scroller } from './parts'
import css from './Search.module.css'

/** Under two letters the TV's search finds nothing either (Catalog.search), so the field waits for a second one. */
const MIN = 2

/**
 * The Search tab: a field that stays at the top (the phone's own keyboard), under it the live TV that matches
 * (channels, what is on now) and the films and series, as the TV's search.
 */
export function SearchTab(p: { toTop: number }): JSX.Element {
  const c = useContainer()
  const [text, setText] = useState('')
  const [found, setFound] = useState<{ text: string; cards: Card[] } | null>(null)
  const input = useRef<HTMLInputElement | null>(null)
  const live = useLiveHits(text)
  const long = text.trim().length >= MIN

  useLaunched(
    async (s) => {
      if (!long) {
        setFound(null)
        return
      }
      await s.delay(180)
      setFound({ text, cards: await s.guard(c.catalog.search(text, 60, 0)) })
    },
    [text],
  )

  // The Search tab tapped again: back to the top, and ready to type.
  useEffect(() => {
    if (p.toTop > 0) input.current?.focus()
  }, [p.toTop])

  const cards = found && found.text === text ? found.cards : null
  const done = long && cards != null && live != null
  const nothing = done && cards.length === 0 && live.isEmpty

  return (
    // Looking through the results is done with the keyboard out of the way.
    <Scroller tabs toTop={p.toTop} onScroll={() => input.current?.blur()}>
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
            value={text}
            placeholder={t('search_hint')}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            onChange={(e) => setText(e.target.value)}
          />
          {text !== '' ? (
            <button
              type="button"
              className={css.clear}
              aria-label={t('key_clear')}
              onClick={() => {
                setText('')
                input.current?.focus()
              }}
            >
              <PhoneIcon name="close" size={20} />
            </button>
          ) : null}
        </form>
      </header>
      {!long ? <Start /> : null}
      {nothing ? <Empty text={t('nothing_found_for', text)} /> : null}
      {live && !live.isEmpty ? <LiveResults channels={live.channels} onNow={live.onNow} /> : null}
      {cards && cards.length > 0 ? (
        <>
          {live && !live.isEmpty ? <h2 className={css.section}>{t('films_and_series')}</h2> : null}
          <div className={css.titles}>
            <Grid cards={cards} />
          </div>
        </>
      ) : null}
    </Scroller>
  )
}

/** Before anything is typed: what is popular, and every genre. */
function Start(): JSX.Element {
  const popular = usePopular()
  return (
    <>
      {popular.length > 0 ? (
        <Row title={t('row_popular')} cards={popular}>
          {popular.map((card) => (
            <Poster key={card.key} card={card} />
          ))}
        </Row>
      ) : null}
      <h2 className={css.section + ' ' + css.sectionGenres}>{t('tab_genres')}</h2>
      <GenreTiles />
    </>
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
