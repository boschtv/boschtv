/**
 * The workbench: one part or one screen on its own, for building and checking it. Opened by what comes
 * after the # in the address; the app itself opens without one.
 *
 *     #gallery            the shared components      (ui/Gallery.tsx)
 *     #player-lab         the video engines          (player/Lab.tsx)
 *     #sandbox            the remote and focus       (kit/Sandbox.tsx)
 *     #bench/<name>?a=1   a screen from a *.bench.tsx file, with real data
 *
 * A bench file lies next to the screen it shows (ui/Detail.bench.tsx) and exports `benches`: per name
 * a function that gets the parameters from the address and the container, and returns what to draw:
 *
 *     export const benches: Benches = {
 *       detail: async (params, c) => <DetailScreen key_={params.get('key') ?? (await firstFilm(c))} nav={benchNav} />,
 *     }
 *
 * A bench runs logged in. On a TV or browser where nobody logged in yet it logs in to the demo provider
 * (tools/demo-provider, `?server=http://127.0.0.1:8189` by default) and waits for its catalog.
 * `?login=no` leaves that out, for the screens that come before a login. A bench may also start an
 * activity itself (`startActivity(MainActivity, {})`) and return null.
 * `?guide=full` first loads the provider's whole programme guide, so the screens look as they do on a TV
 * that has been in use for more than a minute: the app itself fetches the guide a minute after it opens
 * (App.refreshGuide), and until then the Live TV page has "Channels: ..." rows instead of programmes.
 * It is loaded only when asked for, so the app itself does not carry it at start.
 */
import type { ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { App, type AppContainer } from './App'
import { HouseholdApi } from './data/household/HouseholdApi'
import { Source } from './data/xtream/Xtream'
import { Http } from './kit/http'
import { Activity, ActivityHost, startActivity } from './kit/activity'
import { sorted } from './kit/collections'
import { MutableStateFlow, type StateFlow } from './kit/flow'
import { FocusRoot } from './kit/focus/react'
import { useFlow } from './kit/hooks'
import { orDefault } from './kit/scope'
import { platform } from './platform'
import type { Device } from './platform/Platform'

export type Bench = (params: URLSearchParams, c: AppContainer) => ReactNode | Promise<ReactNode>
export type Benches = Record<string, Bench>

const DEMO_SERVER = 'http://127.0.0.1:8189'
/** App.refreshGuide: the guide is fetched twice a day at most. */
const GUIDE_EVERY = 12 * 3600_000

/** A bench is shown as an activity, so the players it starts open over it as they do in the app. */
class BenchActivity extends Activity<{ content: StateFlow<ReactNode> }> {
  override onCreate(): void {
    const content = this.intent.content
    this.setContent(() => <>{useFlow(content)}</>)
  }
}

const PARTS: Record<string, () => Promise<JSX.Element>> = {
  gallery: async () => {
    const { Gallery } = await import('./ui/Gallery')
    return <Gallery />
  },
  'player-lab': async () => {
    const { Lab } = await import('./player/Lab')
    return <Lab />
  },
  sandbox: async () => {
    const { Sandbox } = await import('./kit/Sandbox')
    return <Sandbox />
  },
}

const FILES = import.meta.glob<{ benches?: Benches }>('./**/*.bench.tsx')

async function findBench(name: string): Promise<Bench | null> {
  const paths = Object.keys(FILES)
  for (let i = 0; i < paths.length; i++) {
    const found = (await FILES[paths[i]]()).benches?.[name]
    if (found) return found
  }
  return null
}

async function benchNames(): Promise<string[]> {
  const names: string[] = []
  const paths = Object.keys(FILES)
  for (let i = 0; i < paths.length; i++) names.push(...Object.keys((await FILES[paths[i]]()).benches ?? {}))
  return sorted(names)
}

/** The container, logged in and with a catalog. */
async function benchContainer(params: URLSearchParams): Promise<AppContainer> {
  const unknown: Device = { model: '', os: '', uhd: false, hdr: false }
  // Never the real sync server: `sync=1` is one the test answers for (e2e/devices.spec.ts), else there is none.
  const householdApi = new HouseholdApi(new Http(), params.get('sync') === '1' ? 'https://sync.test' : '', 'bench')
  const c = await App.onCreate({ device: await orDefault(unknown, () => platform.device()), householdApi })
  if (params.get('login') === 'no') return c
  const saved = await c.prefs.sourceNow()
  // The login screen's own order: read the catalog first, and keep the login only when that worked.
  const src = saved.isConfigured ? saved : new Source(params.get('server') ?? DEMO_SERVER, params.get('user') ?? 'demo', params.get('pass') ?? 'demo')
  if (!saved.isConfigured || (await c.catalog.isEmpty())) {
    // As the login's language step: the choices are there before the catalog is read with them.
    await c.prefs.startFromDeviceLanguage()
    const result = await c.sync.sync(src)
    if (!result.isSuccess) throw new Error('The catalog of ' + src.host + ' could not be read: ' + String(result.error ?? ''))
    if (!saved.isConfigured) await c.prefs.saveSource(src)
  }
  // Someone is watching: the screens draw for the profile in use.
  await c.profiles.id()
  if (params.get('guide') === 'full' && Date.now() - (await c.prefs.lastGuide()) >= GUIDE_EVERY) {
    // As App.refreshGuide does it: marked first, so the app's own refresh a minute later finds it done.
    await c.prefs.markGuide()
    await c.epg.fillAll(false)
    c.live.invalidate()
  }
  return c
}

function say(stage: HTMLElement, text: string): void {
  const note = document.createElement('pre')
  note.setAttribute('data-bench-note', '')
  note.style.cssText = 'color:#C4C8E6;font:28px/1.4 monospace;padding:48px;white-space:pre-wrap;margin:0'
  note.textContent = text
  stage.innerHTML = ''
  stage.appendChild(note)
}

/** Draws what [hash] asks for. False: it asks for nothing here, the app itself should open. */
export async function workbench(stage: HTMLElement, hash: string): Promise<boolean> {
  const address = hash.replace(/^#/, '')
  const cut = address.indexOf('?')
  const path = cut < 0 ? address : address.slice(0, cut)
  const params = new URLSearchParams(cut < 0 ? '' : address.slice(cut + 1))

  const part = PARTS[path]
  if (part) {
    createRoot(stage).render(<FocusRoot>{await part()}</FocusRoot>)
    return true
  }
  if (path !== 'bench' && path.indexOf('bench/') !== 0) return false

  const name = path.slice('bench/'.length)
  const bench = name ? await findBench(name) : null
  if (!bench) {
    say(stage, (name ? 'No bench called "' + name + '".\n\n' : '') + 'Benches:\n' + (await benchNames()).map((n) => '  #bench/' + n).join('\n'))
    return true
  }
  let root: Root | null = null
  try {
    const c = await benchContainer(params)
    root = createRoot(stage)
    // The phone's app itself, for a player in the phone's own way: in the phone's build only.
    if (__PLATFORM__ === 'phone' && params.get('app') === '1') {
      const { PhoneApp } = await import('./phone/PhoneApp')
      root.render(
        <FocusRoot>
          <PhoneApp />
        </FocusRoot>,
      )
      await bench(params, c)
      return true
    }
    root.render(
      <FocusRoot>
        <ActivityHost />
      </FocusRoot>,
    )
    // The bench's own screen first, still empty: an activity the bench starts opens over it, as in the app.
    const content = new MutableStateFlow<ReactNode>(null)
    startActivity(BenchActivity, { content })
    content.value = await bench(params, c)
  } catch (e) {
    root?.unmount()
    say(stage, 'The bench "' + name + '" could not start.\n\n' + (e instanceof Error ? e.stack ?? e.message : String(e)))
  }
  return true
}
