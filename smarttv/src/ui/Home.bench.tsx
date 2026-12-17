/** Benches of the Home page with real data: #bench/home?kind=1&service=NETFLIX, #bench/splash. */
import { useEffect } from 'react'
import { Service } from '../core/Taxonomy'
import { useFocusRequester } from '../kit/focus/react'
import type { Benches } from '../workbench'
import { HomeScreen, Nav, Splash } from './Home'

const say = (what: string) => {
  const el = document.querySelector('[data-bench-log]')
  if (el) el.textContent = what
}

const benchNav = new Nav(
  (k) => say('open ' + k),
  (k) => say('resume ' + k),
  (a) => say('browse ' + a.title),
  (s) => say('service ' + s.name),
  (id) => say('live ' + String(id)),
)

function HomeBench(p: { kind: number | null; service: Service | null }): JSX.Element {
  const focus = useFocusRequester()
  useEffect(() => {
    const t = setTimeout(() => focus.requestFocus(), 100)
    return () => clearTimeout(t)
  }, [focus])
  return (
    <div style={{ position: 'absolute', left: 0, top: 0, width: '100%', height: '100%', background: 'var(--ink-bg)' }}>
      <HomeScreen kind={p.kind} service={p.service} nav={benchNav} focus={focus} />
      <div data-bench-log="" style={{ position: 'absolute', right: 16, bottom: 8, color: '#C3C8E0', font: '20px monospace' }} />
    </div>
  )
}

export const benches: Benches = {
  /** #bench/home?kind=0|1&service=NAME: one home page (all, films 0, series 1; one streaming service). */
  home: (params) => {
    const kind = params.get('kind')
    const name = params.get('service')
    const service = name ? Service.entries.find((s) => s.name === name) ?? null : null
    return <HomeBench kind={kind != null && kind !== '' ? Number(kind) : null} service={service} />
  },
  /** #bench/splash: the logo animation alone. */
  splash: () => (
    <div style={{ position: 'absolute', left: 0, top: 0, width: '100%', height: '100%', background: 'var(--ink-bg)' }}>
      <Splash className="" />
      <style>{'[data-testid="splash"]{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%)}'}</style>
    </div>
  ),
}
