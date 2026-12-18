import { describe, expect, it } from 'vitest'
import { web } from './web'

describe('web platform: original is the inverse of url', () => {
  it('gives back the address the proxy was asked for, also behind an origin', () => {
    const asked = 'http://provider.example/live/a b/1.m3u8?x=1&y=2'
    expect(web.original!(web.url(asked))).toBe(asked)
    expect(web.original!('http://localhost:5184' + web.url(asked))).toBe(asked)
  })

  it('leaves an address that never went through the proxy alone', () => {
    expect(web.original!('https://api.example/x')).toBe('https://api.example/x')
    expect(web.original!('/__proxy?url=%E0%A4%A')).toBe('/__proxy?url=%E0%A4%A')
  })
})

describe('web platform: phone setup', () => {
  it('has none: a browser page cannot listen for a phone (the workbench fakes one with qr=1)', () => {
    expect(web.phoneSetup).toBeNull()
  })
})
