/**
 * Benches of the login screens. `login=no` (the address) keeps the workbench from logging in first.
 * `qr=1` gives the screen a made-up phone-setup server (a browser has none), so the QR card shows; the
 * page then has `window.__phone(method, path, body)`, which acts as a phone sending that request and
 * gives back the TV's answer ({ status, headers, body }), or null when the TV closed the connection.
 */
import { useEffect, useState, type ReactNode } from 'react'
import type { PhoneRequest, PhoneResponse, PhoneSetup } from '../platform/Platform'
import { PhoneSetupContext } from '../setup/PhoneSetupView'
import { page, IptvForm, SubtitlesForm } from '../setup/SetupServer'
import { SyncRunning } from '../data/Sync'
import { useFlow } from '../kit/hooks'
import type { Benches } from '../workbench'
import { CatalogProgress, LoginScreen } from './Login'
import { useContainer } from './Components'

/** Says in the corner when the login was kept, which is what the screen's job is. */
function Saved(): JSX.Element | null {
  const c = useContainer()
  const source = useFlow(c.prefs.source)
  const [ready, setReady] = useState(false)
  useEffect(() => setReady(true), [])
  if (!ready || !source.isConfigured) return null
  return (
    <div data-testid="bench-source" style={{ position: 'absolute', right: 24, bottom: 24, color: '#9096B5', font: '24px monospace' }}>
      {'saved: ' + source.host + ' ' + source.username}
    </div>
  )
}

/** The made-up address of the bench's phone setup. */
export const BENCH_ADDRESS = 'http://192.168.1.23:8765'

/** A phone-setup server that lives in the page: the phone is `window.__phone`. */
function fakePhoneSetup(address: string | null): PhoneSetup {
  let answer: ((r: PhoneRequest) => PhoneResponse | null) | null = null
  const w = window as unknown as { __phone?: (method: string, path: string, body?: string) => PhoneResponse | null | 'not listening' }
  w.__phone = (method, path, body = '') => (answer ? answer({ method, path, body }) : 'not listening')
  return {
    async start(_port, a) {
      answer = a
      return address
    },
    stop() {
      answer = null
    },
  }
}

/**
 * [content] with the fake phone setup when the address asks for it: `qr=1` (the made-up address),
 * `qr=http://…` (that address: `qr=http://10.0.2.15:8765` is what the reference emulator shows), or
 * `qr=none` (a TV with a server but no network address).
 */
function withPhone(params: URLSearchParams, content: ReactNode): ReactNode {
  const qr = params.get('qr')
  if (qr === null) return content
  return <PhoneSetupContext.Provider value={fakePhoneSetup(qr === 'none' ? null : qr.indexOf('http') === 0 ? qr : BENCH_ADDRESS)}>{content}</PhoneSetupContext.Provider>
}

export const benches: Benches = {
  /** #bench/login?login=no: the first-run login. `&qr=1`: with the QR card and a fake phone. */
  login: (params) =>
    withPhone(
      params,
      <>
        <LoginScreen />
        <Saved />
      </>,
    ),
  /** #bench/login-add: "add a subscription" from Settings. */
  'login-add': (params) => withPhone(params, <LoginScreen add />),
  /**
   * #bench/phone-page?form=iptv|subtitles&message=…: the page the phone gets, at a phone's width, to look
   * at (the form does nothing here).
   */
  'phone-page': (params) => {
    const form = params.get('form') === 'subtitles' ? new SubtitlesForm(() => {}) : new IptvForm(() => {})
    return (
      <iframe
        title="phone"
        srcDoc={page(form, params.get('message') ?? '')}
        style={{ position: 'absolute', left: 40, top: 40, width: 390, height: 844, border: '2px solid #555', background: '#fff' }}
      />
    )
  },
  /** #bench/catalog-progress?p=0.4: the first catalog being built. */
  'catalog-progress': (params) => <CatalogProgress running={new SyncRunning(Number(params.get('p') ?? '0.4'), 'Reading the films', true)} />,
}
