/** Bench of the live player's search panel, with the demo provider's channels and guide. */
import type { Benches } from '../workbench'
import { benchNav } from './Browse.bench'
import { LiveSearchPanel } from './LiveSearch'

function Panel(): JSX.Element {
  const nav = benchNav()
  return (
    <div style={{ position: 'absolute', left: 0, top: 0, width: '100%', height: '100%', background: '#0a0a24' }}>
      <LiveSearchPanel
        onChannel={(ch) => window.__nav!.push({ name: 'channel', arg: ch.family })}
        onAiring={(ch, a) => nav.openProgramme(ch, a)}
      />
    </div>
  )
}

export const benches: Benches = {
  /** #bench/live-search */
  'live-search': () => <Panel />,
}
