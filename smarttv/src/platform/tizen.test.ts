import { describe, expect, it, vi } from 'vitest'
import { Key } from '../kit/keys'
import { createTizen, TIZEN_KEYS, type DownloadListener, type TizenApi, type TizenEnv, type WebApis } from './tizen'

/** A fake Download API that "downloads" from a table of address -> text, and a fake file system. */
function fakeTizen(table: Record<string, string>) {
  const files: Record<string, string> = {}
  const deleted: string[] = []
  const requests: Array<{ url: string; headers?: Record<string, string> }> = []
  const registered: string[] = []
  let exited = false
  const api: TizenApi = {
    tvinputdevice: {
      getSupportedKeys: () => [{ name: 'MediaPlay', code: 415 }, { name: 'ColorF0Red', code: 403 }],
      registerKey: (n) => registered.push(n),
    },
    application: { getCurrentApplication: () => ({ exit: () => (exited = true) }) },
    systeminfo: { getCapability: () => '5.0' },
    DownloadRequest: class {
      constructor(public url: string, public destination: string, public fileName: string, public net: string, public headers?: Record<string, string>) {}
    } as TizenApi['DownloadRequest'],
    download: {
      start(request: unknown, listener: DownloadListener) {
        const r = request as { url: string; fileName: string; headers?: Record<string, string> }
        requests.push({ url: r.url, headers: r.headers })
        setTimeout(() => {
          if (table[r.url] === undefined) return listener.onfailed?.(1, 'network')
          files['downloads/' + r.fileName] = table[r.url]!
          listener.oncompleted?.(1, 'downloads/' + r.fileName)
        }, 0)
        return 1
      },
      cancel: vi.fn(),
    },
    filesystem: {
      resolve(path, ok) {
        ok({
          fullPath: path,
          openStream(_m, okStream) {
            const text = files[path]!
            okStream({ bytesAvailable: text.length, read: () => text, close: () => {} })
          },
          deleteFile: (p, done) => (deleted.push(p), done()),
        })
      },
    },
  }
  return { api, files, deleted, requests, registered, exited: () => exited }
}

function env(api: TizenApi | null, over: Partial<TizenEnv> = {}, webapis: WebApis | null = null): TizenEnv {
  let n = 0
  return {
    tizen: () => api,
    webapis: () => webapis,
    fetch: vi.fn(async () => {
      throw new TypeError('Failed to fetch')
    }),
    online: () => true,
    unique: () => 'u' + n++,
    document: () => ({ hidden: false, addEventListener() {}, removeEventListener() {} }),
    userAgent: () => 'Mozilla/5.0 (SMART-TV; Linux; Tizen 5.5) Chrome/69',
    screenWidth: () => 1920,
    ...over,
  }
}

describe('Tizen shell', () => {
  it('maps Back, Exit and the media keys', () => {
    expect(TIZEN_KEYS[10009]).toBe(Key.BACK)
    expect(TIZEN_KEYS[10182]).toBe(Key.EXIT)
  })

  it('registers only the buttons this TV supports', async () => {
    const t = fakeTizen({})
    await createTizen(env(t.api)).init()
    expect(t.registered).toEqual(['MediaPlay', 'ColorF0Red'])
  })

  it('carries on when the TV has no Tizen API (a desktop browser)', async () => {
    const p = createTizen(env(null))
    await p.init()
    p.exit()
    expect((await p.device()).os).toBe('Tizen 5.5')
  })

  it('reads a blocked provider call through the Download API', async () => {
    const t = fakeTizen({ 'http://p.example/player_api.php?x=1': '{"user_info":{}}' })
    const p = createTizen(env(t.api))
    const r = await p.fetch('http://p.example/player_api.php?x=1', { headers: { Accept: 'application/json' } })
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ user_info: {} })
    expect(t.requests[0]!.headers).toEqual({ Accept: 'application/json' })
    expect(t.deleted).toHaveLength(1)
  })

  it('does not use the Download API when the direct call works', async () => {
    const t = fakeTizen({})
    const p = createTizen(env(t.api, { fetch: vi.fn(async () => new Response('direct')) }))
    expect(await (await p.fetch('http://p.example/a')).text()).toBe('direct')
    expect(t.requests).toHaveLength(0)
  })

  it('does not send a POST through the Download API', async () => {
    const t = fakeTizen({ 'http://p.example/a': 'x' })
    await expect(createTizen(env(t.api)).fetch('http://p.example/a', { method: 'POST', body: 'a=b' })).rejects.toBeInstanceOf(TypeError)
    expect(t.requests).toHaveLength(0)
  })

  it('shows the direct error when the download fails', async () => {
    const t = fakeTizen({})
    await expect(createTizen(env(t.api)).fetch('http://p.example/missing')).rejects.toBeInstanceOf(TypeError)
  })

  it('stops a download when the call is cancelled', async () => {
    const t = fakeTizen({ 'http://p.example/a': 'x' })
    const abort = new AbortController()
    const direct = vi.fn(async () => {
      throw new TypeError('blocked')
    })
    const p = createTizen(env(t.api, { fetch: direct }))
    const result = p.fetch('http://p.example/a', { signal: abort.signal }).catch((e) => e)
    abort.abort()
    const e = await result
    // Either the direct call or the download saw the cancel: no answer comes back.
    expect(e).toBeInstanceOf(Error)
  })

  it('leaves through the application, and turns the screensaver off while playing', () => {
    const t = fakeTizen({})
    const calls: number[] = []
    const web: WebApis = {
      appcommon: { setScreenSaver: (s) => calls.push(s), AppCommonScreenSaverState: { SCREEN_SAVER_ON: 1, SCREEN_SAVER_OFF: 0 } },
    }
    const p = createTizen(env(t.api, {}, web))
    p.exit()
    expect(t.exited()).toBe(true)
    p.keepAwake(true)
    p.keepAwake(false)
    expect(calls).toEqual([0, 1])
  })

  it('reads the device', async () => {
    const t = fakeTizen({})
    const web: WebApis = {
      productinfo: { getRealModel: () => 'QE55Q80', getFirmware: () => 'x', isUdPanelSupported: () => true },
      avinfo: { isHdrTvSupport: () => true },
    }
    expect(await createTizen(env(t.api, {}, web)).device()).toEqual({ model: 'QE55Q80', os: 'Tizen 5.0', uhd: true, hdr: true })
  })
})

describe('Tizen phone setup', () => {
  it('has none yet: a web service that listens for a phone was never tried on a Samsung TV', () => {
    expect(createTizen(env(null)).phoneSetup).toBeNull()
  })
})
