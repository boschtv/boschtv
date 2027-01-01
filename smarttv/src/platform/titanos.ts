import { Key } from '../kit/keys'
import { Html5Engine } from '../player/engine/Html5Engine'
import type { Device, Platform } from './Platform'

/**
 * Titan OS (Philips, JVC, Sharp), and Saphi, the system of Philips TVs from 2020 to 2022, which Titan OS
 * looks after too. Facts and what is still unproven are in platforms/titanos/README.md.
 *
 * As on VIDAA the app is a hosted page: the TV opens a web address, and a provider call is the browser's own
 * fetch (README, "Verdict"). Titan OS has an SDK, but it loads code from titanos.tv, sends reports there and
 * reads the TV's advertising id; the little this app needs is in the user agent, which their guide allows.
 */

/** Back is 8 on a Philips and 461 on a JVC, so both count. Info, Guide, Menu, Subtitle and Exit never reach the page. */
export const TITANOS_KEYS: Record<number, Key> = {
  8: Key.BACK,
  461: Key.BACK,
  33: Key.CHANNEL_UP,
  34: Key.CHANNEL_DOWN,
}

/** The TV's own object for a hosted app, where the TV has it. */
declare const SmartTvA_API: { exit?: () => void } | undefined

/** What the shell needs from the page; tests give fakes. */
export interface TitanosEnv {
  fetch(address: string, init?: RequestInit): Promise<Response>
  /** The TV's own way out of an app; undefined where it has none. */
  tvExit(): (() => void) | undefined
  document(): Pick<Document, 'addEventListener' | 'removeEventListener' | 'hidden'>
  close(): void
  userAgent(): string
  screenWidth(): number
  /** The browser says the screen shows HDR. */
  highRange(): boolean
}

function realEnv(): TitanosEnv {
  return {
    fetch: (a, i) => fetch(a, i),
    tvExit: () => (typeof SmartTvA_API !== 'undefined' && SmartTvA_API.exit ? () => SmartTvA_API!.exit!() : undefined),
    document: () => document,
    close: () => window.close(),
    userAgent: () => navigator.userAgent,
    screenWidth: () => window.screen.width,
    highRange: () => typeof window.matchMedia === 'function' && window.matchMedia('(dynamic-range: high)').matches,
  }
}

/** What the user agent says about the TV (docs.titanos.tv, "User Agent"); [uhd] is null when it does not say. */
export function readAgent(agent: string): { model: string; os: string; uhd: boolean | null } {
  const titan = /TitanOS\/([\d.]+)/i.exec(agent)
  // Philips and Sharp: "TV_<chip>_<year>_<4K or 2K> /<firmware> (<brand>, <model>, <wired or wireless>)".
  const named = /\((Philips|Sharp|AOC|JVC),\s*([^,)]+)/i.exec(agent)
  // JVC sets are made by Vestel and name only their board: "Model/Vestel-MB190".
  const board = /Model\/Vestel-(MB\d+)/i.exec(agent)
  const panel = /TV_[A-Z0-9]+_\d{4}_([24])K/i.exec(agent)
  return {
    model: named ? named[1]! + ' ' + named[2]!.trim() : board ? 'JVC ' + board[1]! : 'Titan OS TV',
    os: titan ? 'Titan OS ' + titan[1]! : /WhaleTV\/|SmartTvA\//i.test(agent) ? 'Saphi' : 'Titan OS',
    // Of the JVC boards Titan OS lists, MB190 is the 4K one and MB191 the 2K one.
    uhd: panel ? panel[1] === '4' : board ? board[1]!.toUpperCase() === 'MB190' : null,
  }
}

export function createTitanos(env: TitanosEnv): Platform {
  const platform: Platform = {
    name: 'titanos',
    keys: TITANOS_KEYS,

    async init() {
      // Nothing to wait for or register: the keys arrive as normal keydown events.
    },

    exit() {
      const exit = env.tvExit()
      if (exit) exit()
      else env.close()
    },

    url(url) {
      return url
    },

    fetch(address, init) {
      return env.fetch(address, init)
    },

    onVisibility(listener) {
      const d = env.document()
      const changed = () => listener(!d.hidden)
      d.addEventListener('visibilitychange', changed)
      return () => d.removeEventListener('visibilitychange', changed)
    },

    keepAwake() {
      // Not documented; a playing video keeps the TV awake.
    },

    async device(): Promise<Device> {
      const said = readAgent(env.userAgent())
      return { model: said.model, os: said.os, uhd: said.uhd ?? env.screenWidth() >= 3840, hdr: env.highRange() }
    },

    createEngine() {
      // Titan OS does not hand a page the subtitles inside a stream, HLS included ("In-band subtitles").
      return new Html5Engine({ resolve: (u) => platform.url(u), embeddedText: [] })
    },

    // As on VIDAA: a hosted page cannot listen for a phone, so the login screen shows no QR card.
    phoneSetup: null,
  }
  return platform
}

// Marked pure so a build for another platform drops this shell's code (index.ts picks one).
export const titanos: Platform = /* @__PURE__ */ createTitanos(realEnv())
