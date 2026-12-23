/**
 * #bench/free-guide: downloads the free TV guide of one country the app's own way and counts what is in
 * it. Asks the real guide server, so it proves on each TV engine what a test cannot: that the file is
 * reached (it sends no CORS headers), comes in as bytes and unpacks.
 *
 *   #bench/free-guide               the Dutch file, unpacked the way this engine would in the app
 *   #bench/free-guide?way=library   unpacked with the library, as on a TV older than Chromium 80
 *   #bench/free-guide?code=UK1      another country's file
 */
import { useEffect, useState } from 'react'
import type { AppContainer } from '../App'
import { Country } from '../core/Country'
import { ExtraGuide, Guide, gunzipText, libraryGunzip, setGunzip } from '../data/ExtraGuide'
import { MemoryKeyValue } from '../data/KeyValue'
import type { Benches } from '../workbench'
import { fontSize } from '../kit/text'

interface Found {
  packed: number
  chars: number
  channels: number
  programmes: number
  downloadMs: number
  unpackMs: number
}

async function load(c: AppContainer, code: string, library: boolean): Promise<Found | null> {
  const t0 = Date.now()
  // A store of its own, empty: the file is asked for anew every time.
  const file = await new ExtraGuide(c.http, new MemoryKeyValue()).fetch(new Guide(code, Country.NETHERLANDS))
  if (file === null) return null
  const t1 = Date.now()
  let chars = 0
  let channels = 0
  let programmes = 0
  // The end of the last piece, for a tag cut in two between pieces.
  let tail = ''
  if (library) setGunzip((bytes) => libraryGunzip(bytes))
  try {
    for await (const piece of gunzipText(file.bytes)) {
      chars += piece.length
      const text = tail + piece
      channels += count(text, '<channel ')
      programmes += count(text, '<programme ')
      tail = text.slice(-12).split('<channel ').join('').split('<programme ').join('')
    }
  } finally {
    if (library) setGunzip(null)
  }
  return { packed: file.bytes.length, chars, channels, programmes, downloadMs: t1 - t0, unpackMs: Date.now() - t1 }
}

function count(text: string, word: string): number {
  let n = 0
  for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + word.length)) n++
  return n
}

function FreeGuide(p: { c: AppContainer; code: string; library: boolean }): JSX.Element {
  const [found, setFound] = useState<Found | null>(null)
  const [note, setNote] = useState('Downloading the guide of ' + p.code + '…')
  useEffect(() => {
    let shown = true
    load(p.c, p.code, p.library).then(
      (f) => {
        if (!shown) return
        if (f) setFound(f)
        else setNote('The guide server was not reached.')
      },
      (e) => shown && setNote('Failed: ' + String(e)),
    )
    return () => {
      shown = false
    }
  }, [p.c, p.code, p.library])
  const lines = found
    ? [
        'Free guide ' + p.code + (p.library ? ', unpacked with the library' : ''),
        found.programmes + ' programmes on ' + found.channels + ' channels',
        Math.round(found.packed / 1024) + ' KB packed, ' + Math.round(found.chars / 1024 / 1024) + ' MB of text',
        'download ' + found.downloadMs + ' ms, unpack ' + found.unpackMs + ' ms',
      ]
    : [note]
  return (
    <div
      data-testid="free-guide"
      data-programmes={found ? found.programmes : undefined}
      data-channels={found ? found.channels : undefined}
      style={{ position: 'absolute', left: 96, top: 160, ...fontSize(20), lineHeight: '64px' }}
    >
      {lines.map((l) => (
        <div key={l}>{l}</div>
      ))}
    </div>
  )
}

export const benches: Benches = {
  'free-guide': (params, c) => <FreeGuide c={c} code={params.get('code') || 'NL1'} library={params.get('way') === 'library'} />,
}
