// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { Key } from '../kit/keys'
import { createTitanos, readAgent, TITANOS_KEYS, type TitanosEnv } from './titanos'

// From docs.titanos.tv, "User Agent".
const PHILIPS =
  'Mozilla/5.0 (Linux armv7l) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.4147.62 Safari/537.36 OPR/46.0.2207.0 OMI/4.24, TV_NT72690_2025_4K /051.002.075.001 (Philips, 55PUS8510/12, wired) CE-HTML/1.0 NETTV/4.6.0.8 SignOn/2.0 SmartTvA/5.0.0 TitanOS/3.0 en Ginga'
const JVC =
  'Mozilla/5.0 (Linux ) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.6261.128 Safari/537.36 OMI/4.24.3.93.MIKE.227 Model/Vestel-MB190 VSTVB MB100 FVC/9.0 (VESTEL; MB190; ) HbbTV/1.7.1 (+DRM; VESTEL; MB190; 0.9.0.0; ; _TV__2025;) TitanOS/3.0 (Vestel MB190 VESTEL) SmartTvA/3.0.0'
const SHARP =
  'Mozilla/5.0 (Linux armv7l) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/112.0.4147.62 Safari/537.36 OPR/46.0.2207.0 OMI/4.24, TV_NT72690_2025_2K/051.002.075.001 (Sharp, 2T-C40JF2x55E, wireless) CE-HTML/1.0 NETTV/4.6.0.8 SignOn/2.0 SmartTvA/5.0.0 WhaleTV/2.0 TitanOS/3.0 en Ginga'
const SAPHI = 'Mozilla/5.0 (Linux armv7l) Chrome/84.0.4147.62 Safari/537.36, TV_NT72671_2021/051.002 (Philips, 50PUS7506/12, wireless) SmartTvA/5.0.0 en'

function env(over: Partial<TitanosEnv> = {}): TitanosEnv {
  return {
    fetch: vi.fn(async () => new Response('direct')),
    tvExit: () => undefined,
    document: () => ({ hidden: false, addEventListener() {}, removeEventListener() {} }),
    close: vi.fn(),
    userAgent: () => PHILIPS,
    screenWidth: () => 1920,
    highRange: () => false,
    ...over,
  }
}

describe('Titan OS shell', () => {
  it('takes Back from a Philips and from a JVC, and the channel keys', () => {
    expect(TITANOS_KEYS[8]).toBe(Key.BACK)
    expect(TITANOS_KEYS[461]).toBe(Key.BACK)
    expect(TITANOS_KEYS[33]).toBe(Key.CHANNEL_UP)
    expect(TITANOS_KEYS[34]).toBe(Key.CHANNEL_DOWN)
  })

  it('calls the provider directly, with no way around', async () => {
    const e = env({
      fetch: vi.fn(async () => {
        throw new TypeError('Failed to fetch')
      }),
    })
    await expect(createTitanos(e).fetch('http://p.example/a')).rejects.toBeInstanceOf(TypeError)
    expect(e.fetch).toHaveBeenCalledTimes(1)
  })

  it("leaves with the TV's own exit, and with window.close where there is none", () => {
    const exit = vi.fn()
    const tv = env({ tvExit: () => exit })
    createTitanos(tv).exit()
    expect(exit).toHaveBeenCalledTimes(1)
    expect(tv.close).not.toHaveBeenCalled()
    const without = env()
    createTitanos(without).exit()
    expect(without.close).toHaveBeenCalledTimes(1)
  })

  it('reads the TV from the user agent', () => {
    expect(readAgent(PHILIPS)).toEqual({ model: 'Philips 55PUS8510/12', os: 'Titan OS 3.0', uhd: true })
    expect(readAgent(JVC)).toEqual({ model: 'JVC MB190', os: 'Titan OS 3.0', uhd: true })
    expect(readAgent(JVC.replace(/MB190/g, 'MB191')).uhd).toBe(false)
    expect(readAgent(SHARP)).toEqual({ model: 'Sharp 2T-C40JF2x55E', os: 'Titan OS 3.0', uhd: false })
    expect(readAgent(SAPHI)).toEqual({ model: 'Philips 50PUS7506/12', os: 'Saphi', uhd: null })
    expect(readAgent('Mozilla/5.0 Chrome/122')).toEqual({ model: 'Titan OS TV', os: 'Titan OS', uhd: null })
  })

  it('asks the browser for what the user agent leaves out', async () => {
    const said = await createTitanos(env({ userAgent: () => SAPHI, screenWidth: () => 3840, highRange: () => true })).device()
    expect(said).toEqual({ model: 'Philips 50PUS7506/12', os: 'Saphi', uhd: true, hdr: true })
    expect((await createTitanos(env({ userAgent: () => SAPHI })).device()).uhd).toBe(false)
  })

  it('tells when the app goes away and comes back, until it is stopped', () => {
    const listeners = new Set<() => void>()
    const page = { hidden: false, addEventListener: (_: string, l: () => void) => listeners.add(l), removeEventListener: (_: string, l: () => void) => listeners.delete(l) }
    const heard: boolean[] = []
    const stop = createTitanos(env({ document: () => page as unknown as Document })).onVisibility((v) => heard.push(v))
    page.hidden = true
    listeners.forEach((l) => l())
    page.hidden = false
    listeners.forEach((l) => l())
    expect(heard).toEqual([false, true])
    stop()
    expect(listeners.size).toBe(0)
  })

  it('has no phone setup: a hosted page cannot listen for a phone', () => {
    expect(createTitanos(env()).phoneSetup).toBeNull()
  })

  it('does not count on subtitles inside a stream', () => {
    const engine = createTitanos(env()).createEngine()
    expect(engine.capabilities.embeddedText).toEqual([])
    engine.release()
  })
})
