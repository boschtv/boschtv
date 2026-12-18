import { describe, expect, it, vi } from 'vitest'
import { Key } from '../kit/keys'
import { createVidaa, VIDAA_KEYS, type VidaaEnv } from './vidaa'

function env(over: Partial<VidaaEnv> = {}): VidaaEnv {
  return {
    fetch: vi.fn(async () => new Response('direct')),
    hisense: () => ({}),
    document: () => ({ hidden: false, addEventListener() {}, removeEventListener() {} }),
    close: vi.fn(),
    userAgent: () => 'Mozilla/5.0 (Linux) VIDAA/4.0(Hisense;SmartTV;H55;MSD6886;UHD) Chrome/77',
    screenWidth: () => 1920,
    ...over,
  }
}

describe('VIDAA shell', () => {
  it('maps Backspace to Back', () => {
    expect(VIDAA_KEYS[8]).toBe(Key.BACK)
    expect(VIDAA_KEYS[463]).toBe(Key.MEDIA_PLAY_PAUSE)
  })

  it('calls the provider directly, with no way around', async () => {
    const e = env({
      fetch: vi.fn(async () => {
        throw new TypeError('Failed to fetch')
      }),
    })
    await expect(createVidaa(e).fetch('http://p.example/a')).rejects.toBeInstanceOf(TypeError)
    expect(e.fetch).toHaveBeenCalledTimes(1)
  })

  it('leaves with window.close', () => {
    const e = env()
    createVidaa(e).exit()
    expect(e.close).toHaveBeenCalled()
  })

  it('reads the device from the Hisense functions and the user agent', async () => {
    const e = env({
      hisense: () => ({ Hisense_GetModelName: () => 'H55A7', Hisense_Get4KSupport: () => true, Hisense_GetSupportForHDR: () => 3 }),
    })
    expect(await createVidaa(e).device()).toEqual({ model: 'H55A7', os: 'VIDAA 4.0', uhd: true, hdr: true })
    expect(await createVidaa(env()).device()).toEqual({ model: 'VIDAA TV', os: 'VIDAA 4.0', uhd: false, hdr: false })
  })
})

describe('VIDAA phone setup', () => {
  it('has none: a hosted page cannot listen for a phone, so the login screen shows no QR card', () => {
    expect(createVidaa(env()).phoneSetup).toBeNull()
  })
})
