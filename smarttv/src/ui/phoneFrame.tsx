import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { AppContainer } from '../App'
import type { PhoneNav } from '../phone/nav'
import { LocalContainer } from './Components'

/** For the benches: a page of the phone app at a phone's size. Only in the phone's build: no TV carries the phone's screens. */
export async function phoneFrame(c: AppContainer, page: ReactNode): Promise<ReactNode> {
  if (__PLATFORM__ !== 'phone') return null
  const { NavContext } = await import('../phone/nav')
  const { EpisodeSheet } = await import('../phone/EpisodeSheet')
  const { AlertSheet } = await import('../phone/AlertSheet')
  const log = (line: string) => (window.__alerts ?? (window.__alerts = { log: [] })).log.push(line)
  const nav: PhoneNav = { setTab() {}, open: (to) => log('open ' + to.kind), back: () => log('back'), closeAll() {}, openTitle: (key) => log('title ' + key), overlay: () => () => {} }
  return createPortal(
    <LocalContainer.Provider value={c}>
      <NavContext.Provider value={nav}>
        <div style={{ position: 'fixed', left: 0, top: 0, width: 390, height: 844, zIndex: 999, background: 'var(--phone-page)', color: 'var(--ink-text)', overflow: 'hidden' }} data-page="bench">
          {page}
          <EpisodeSheet />
          <AlertSheet />
        </div>
      </NavContext.Provider>
    </LocalContainer.Provider>,
    document.body,
  )
}
