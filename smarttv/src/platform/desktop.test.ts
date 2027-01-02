import { afterEach, describe, expect, it, vi } from 'vitest'
import { desktop, RELAY, type DesktopBridge } from './desktop'
import type { DesktopUpdates } from './desktopUpdate'
import { UpdateRefused } from './Platform'

function withBridge(): DesktopBridge {
  const b: DesktopBridge = { os: 'macOS 15.2', model: 'Mac', keepAwake: vi.fn(), quit: vi.fn(), fullScreen: vi.fn() }
  vi.stubGlobal('window', { boschtvDesktop: b })
  return b
}

afterEach(() => vi.unstubAllGlobals())

describe('desktop platform: provider calls', () => {
  it('sends plain HTTP through the relay of the main process, https directly', () => {
    withBridge()
    const asked = 'http://provider.example:8080/player_api.php?username=a b&password=x'
    expect(desktop.url(asked)).toBe(RELAY + encodeURIComponent(asked))
    expect(desktop.url('https://api.themoviedb.org/3/x')).toBe('https://api.themoviedb.org/3/x')
  })

  it('gives back the address the relay was asked for', () => {
    withBridge()
    const asked = 'http://provider.example/live/a b/1.ts?x=1&y=2'
    expect(desktop.original!(desktop.url(asked))).toBe(asked)
    expect(desktop.original!('https://api.example/x')).toBe('https://api.example/x')
  })

  it('opened in a plain browser (no main process): asks directly, there is no relay to ask', () => {
    vi.stubGlobal('window', {})
    expect(desktop.url('http://provider.example/x')).toBe('http://provider.example/x')
  })
})

describe('desktop platform: the window', () => {
  it('keeps the computer awake and quits through the main process', () => {
    const b = withBridge()
    desktop.keepAwake(true)
    desktop.exit()
    expect(b.keepAwake).toHaveBeenCalledWith(true)
    expect(b.quit).toHaveBeenCalled()
  })

  it('has no phone setup yet', () => {
    expect(desktop.phoneSetup).toBeNull()
  })
})

describe('desktop platform: new versions', () => {
  const withUpdates = (update: Partial<DesktopUpdates>) => {
    vi.stubGlobal('window', { boschtvDesktop: { os: 'x', model: 'Mac', update } })
    return desktop.selfUpdate!
  }

  it('looks for none in a plain browser, or where the main process does not', () => {
    vi.stubGlobal('window', {})
    expect(desktop.selfUpdate).toBeNull()
    withBridge()
    expect(desktop.selfUpdate).toBeNull()
  })

  it('hands on what the main process found', async () => {
    expect(await withUpdates({ check: async () => ({ version: '2.50.0', notes: 'New' }) }).find!()).toEqual({ versionName: '2.50.0', notes: 'New' })
    expect(await withUpdates({ check: async () => null }).find!()).toBeNull()
  })

  it('tells how far it is, and keeps a failed download apart from a computer that refused', async () => {
    const seen: unknown[] = []
    const go = (wrong: { stage: 'download' | 'install'; message: string } | null) =>
      withUpdates({
        install: async (progress) => {
          progress(0.5)
          progress('installing')
          return wrong
        },
      }).install('', '', (p) => seen.push(p), () => seen.push('installing'))
    await go(null)
    expect(seen).toEqual([0.5, 'installing'])
    await expect(go({ stage: 'install', message: 'no' })).rejects.toBeInstanceOf(UpdateRefused)
    await expect(go({ stage: 'download', message: 'HTTP 500' })).rejects.not.toBeInstanceOf(UpdateRefused)
  })
})
