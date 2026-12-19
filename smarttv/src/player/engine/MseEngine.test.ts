import { describe, expect, it } from 'vitest'
import { hlsErrorKind, tsErrorKind, unproxied } from './MseEngine'

describe('MseEngine error kinds', () => {
  it('hls.js: HTTP status, network, a live piece that is gone, codecs', () => {
    expect(hlsErrorKind({ type: 'networkError', details: 'manifestLoadError', response: { code: 403 } }, false)).toMatchObject({ kind: 'http', status: 403 })
    expect(hlsErrorKind({ type: 'networkError', details: 'fragLoadTimeOut' }, false).kind).toBe('network')
    expect(hlsErrorKind({ type: 'networkError', details: 'fragLoadError', response: { code: 404 } }, true).kind).toBe('behindLiveWindow')
    expect(hlsErrorKind({ type: 'networkError', details: 'fragLoadError', response: { code: 404 } }, false).kind).toBe('http')
    expect(hlsErrorKind({ type: 'mediaError', details: 'manifestIncompatibleCodecsError' }, false).kind).toBe('format')
    expect(hlsErrorKind({ type: 'mediaError', details: 'bufferAppendError' }, false).kind).toBe('decoder')
  })

  it('mpegts.js: HTTP status, network, format', () => {
    expect(tsErrorKind('NetworkError', 'HttpStatusCodeInvalid', { code: 509 })).toMatchObject({ kind: 'http', status: 509 })
    expect(tsErrorKind('NetworkError', 'Exception', {}).kind).toBe('network')
    expect(tsErrorKind('MediaError', 'MediaFormatUnsupported').kind).toBe('format')
    expect(tsErrorKind('MediaError', 'MediaMSEError').kind).toBe('decoder')
  })

  it('finds the provider address inside a proxy address', () => {
    expect(unproxied('http://127.0.0.1:5184/__proxy?url=' + encodeURIComponent('http://h/a/index.m3u8?x=1'), 'f')).toBe('http://h/a/index.m3u8?x=1')
    expect(unproxied('http://h/b.m3u8', 'f')).toBe('http://h/b.m3u8')
    expect(unproxied('boschtv-relay://fetch/?url=' + encodeURIComponent('http://h/c/index.m3u8?y=2'), 'f')).toBe('http://h/c/index.m3u8?y=2')
    expect(unproxied('', 'f')).toBe('f')
  })
})
