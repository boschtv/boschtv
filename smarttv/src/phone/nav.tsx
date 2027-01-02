import { createContext, useContext } from 'react'
import type { Service } from '../core/Taxonomy'
import type { Airing } from '../data/db/Entities'
import type { LiveChannel } from '../data/LiveChannels'
import type { LiveSport } from '../data/sport/LiveSport'
import type { FilmArt } from '../data/Trends'
import type { Club } from '../data/sport/Clubs'
import type { League } from '../data/sport/Model'
import type { RaceBoard } from '../data/sport/RaceBoard'
import type { Tournament } from '../data/sport/Tournament'
import type { BrowseArgs } from '../ui/Home'
import type { RacePart } from '../ui/SeasonPanel'
import type { ClubFacts, LeagueFacts } from '../ui/useSportStats'
import type { Section } from '../ui/useSettings'

/** The tabs of the bar at the bottom. */
export type Tab = 'home' | 'search' | 'live' | 'mylist'

/**
 * A page that opens over the tabs, as the TV app's layers do (MainActivity's Layer). The phone's Back (the
 * gesture, Android's back button, the browser's) closes the top one, as does the arrow at its top.
 */
export type Page =
  | { readonly kind: 'detail'; readonly key: string; /** The tile it grows out of (Grow.ts). */ readonly from?: HTMLElement }
  | { readonly kind: 'browse'; readonly args: BrowseArgs; /** A person's portrait. */ readonly photo?: string }
  /** What is kept on the phone. */
  | { readonly kind: 'downloads' }
  /** Live TV's guide and its list of channels, as pages (nothing plays until a tap). */
  | { readonly kind: 'guide' }
  | { readonly kind: 'channels' }
  /** Every sport there is, and the sports and clubs you follow. */
  | { readonly kind: 'sports' }
  | { readonly kind: 'clubs' }
  /** Standings and results (Live TV), and from there a league, Formula 1's season or a match of darts. */
  | { readonly kind: 'stats' }
  | { readonly kind: 'league'; readonly league: League; readonly group: number | null; readonly facts: LeagueFacts | null }
  | { readonly kind: 'club'; readonly club: Club; readonly facts: ClubFacts | null }
  | { readonly kind: 'season'; readonly board: RaceBoard; readonly part: RacePart }
  | { readonly kind: 'darts'; readonly tour: Tournament; readonly players: string[] }
  /** The alerts and reminders that are on, and what came in. */
  | { readonly kind: 'notifications' }
  /** A streaming service's Home (the TV's Home with a service chosen). */
  | { readonly kind: 'service'; readonly service: Service }
  /** A programme of the TV guide (Live TV). */
  | { readonly kind: 'programme'; readonly ch: LiveChannel; readonly a: Airing; readonly art?: FilmArt | null }
  /** A match, a race weekend or a tournament: its channels, stats and results. */
  | { readonly kind: 'match'; readonly m: LiveSport.Match }
  | { readonly kind: 'profiles' }
  /** [part]: one subject of the settings, on a page of its own. */
  | { readonly kind: 'settings'; readonly part?: SettingsSubject }

/** The TV's subjects (ui/useSettings.ts), and what has a page of its own in one of them. */
export type SettingsSubject = Section | 'SUBTITLES' | 'LANGUAGE'

/** What a phone screen uses to go somewhere: `useNav()`. The same one all along: a tab chosen draws no screen again. */
export interface PhoneNav {
  /** Another tab; the pages open over the tabs close. The tab already shown goes back to its top. */
  setTab(tab: Tab): void
  open(page: Page): void
  /** Closes the page on top, whatever is open over it: what its own back button does. */
  back(): void
  /** Closes every page: back on the tabs. */
  closeAll(): void
  /** A film's or series' page; [from]: the tile that was tapped, which grows into it. */
  openTitle(key: string, from?: HTMLElement): void
  /**
   * Something over the page (a sheet) that the phone's Back closes first: [onBack] closes it. Returns what to
   * call when it closes by itself (a choice in it, a tap beside it).
   */
  overlay(onBack: () => void): () => void
}

export const NavContext = createContext<PhoneNav | null>(null)

export function useNav(): PhoneNav {
  const nav = useContext(NavContext)
  if (nav == null) throw new Error('useNav outside the phone shell')
  return nav
}
