import { afterEach, describe, expect, it } from 'vitest'
import { Source } from '../data/xtream/Xtream'
import { Texts, t } from '../ui/Texts'
import { qrGrid, QUIET_ZONE } from './Qr'
import { esc, IptvForm, MAX_BODY, page, parseForm, SetupServer, SubtitlesForm } from './SetupServer'

afterEach(() => {
  Texts.init('en')
})

function iptv() {
  const sent: Source[] = []
  return { server: new SetupServer(new IptvForm((s) => sent.push(s))), sent }
}

const post = (body: string) => ({ method: 'POST', path: '/', body })

describe('SetupServer.handle', () => {
  it('answers every address with the page, as SetupServer.kt does', () => {
    const { server } = iptv()
    for (const path of ['/', '/favicon.ico', '/anything?x=1']) {
      const r = server.handle({ method: 'GET', path, body: '' })!
      expect(r.status).toBe(200)
      expect(r.headers['Content-Type']).toBe('text/html; charset=utf-8')
      expect(r.headers['Connection']).toBe('close')
      expect(r.body).toContain('<form method="post" action="/">')
      expect(r.body).toContain('<p class="msg"></p>')
    }
  })

  it('takes server, username and password and says it was sent', () => {
    const { server, sent } = iptv()
    const r = server.handle(post('link=&host=http%3A%2F%2Fexample.com%3A8080&user=me&pass=p%40ss+word'))!
    expect(sent).toHaveLength(1)
    expect(sent[0]!.host).toBe('http://example.com:8080')
    expect(sent[0]!.username).toBe('me')
    expect(sent[0]!.password).toBe('p@ss word')
    expect(r.body).toContain('<p class="msg">' + esc(t('setup_sent')) + '</p>')
  })

  it('reads a pasted link before the three fields', () => {
    const { server, sent } = iptv()
    const link = 'http://line.example.com:80/get.php?username=abc&password=def&type=m3u_plus'
    server.handle(post('link=' + encodeURIComponent(link) + '&host=http%3A%2F%2Fother.example&user=x&pass=y'))
    expect(sent[0]!.username).toBe('abc')
    expect(sent[0]!.password).toBe('def')
  })

  it('reads pasted "server / user / pass" text', () => {
    const { server, sent } = iptv()
    const text = 'Server: http://tv.example.org:8000\nUsername: alice\nPassword: secret'
    server.handle(post('link=' + encodeURIComponent(text)))
    expect(sent[0]!.host).toBe('http://tv.example.org:8000')
    expect(sent[0]!.username).toBe('alice')
  })

  it('asks for all three when something is missing, and sends nothing', () => {
    const { server, sent } = iptv()
    const r = server.handle(post('link=&host=&user=me&pass='))!
    expect(sent).toHaveLength(0)
    expect(r.body).toContain(esc(t('setup_fill')))
    // A POST without a body (no Content-Length on Android) is an empty form.
    expect(server.handle(post(''))!.body).toContain(esc(t('setup_fill')))
  })

  it('closes a request URLDecoder cannot read, without an answer', () => {
    const { server, sent } = iptv()
    expect(server.handle(post('host=%zz&user=a&pass=b'))).toBeNull()
    expect(sent).toHaveLength(0)
  })

  it('reads no more than 16 384 characters of a body', () => {
    const { server, sent } = iptv()
    const head = 'host=http%3A%2F%2Fa.example&user=u&pass='
    server.handle(post(head + 'x'.repeat(MAX_BODY * 2)))
    expect(sent[0]!.password.length).toBe(MAX_BODY - head.length)
  })

  it('does not read the body of anything but a POST', () => {
    const { server, sent } = iptv()
    server.handle({ method: 'GET', path: '/', body: 'host=http%3A%2F%2Fa.example&user=u&pass=p' })
    expect(sent).toHaveLength(0)
  })

  it('makes what a phone sends harmless in the page', () => {
    const { server } = iptv()
    const r = server.handle(post('host=%3Cscript%3E'))!
    expect(r.body).not.toContain('<script>')
  })
})

describe('parseForm', () => {
  it('splits like SetupServer.kt: parts without = are skipped, the last of two names wins, + is a space', () => {
    expect(parseForm('a=1&b&c=x+y&a=2&=z')).toEqual({ a: '2', c: 'x y', '': 'z' })
    expect(parseForm('')).toEqual({})
    expect(parseForm('k=%E2%82%AC')).toEqual({ k: '\u20ac' })
    expect(parseForm('k=50%')).toBeNull()
  })
})

describe('the page', () => {
  it('is SetupServer.kt\'s HTML: leading line break, language, title, styles, the send button', () => {
    Texts.init('nl')
    const html = page(new IptvForm(() => {}), 'hi & <bye>')
    expect(html.charAt(0)).toBe('\n')
    expect(html).toContain('<!doctype html><html lang="nl"><meta charset="utf-8">')
    expect(html).toContain('<title>' + esc(t('setup_title')) + '</title>')
    expect(html).toContain('body{font-family:system-ui,sans-serif;background:#0A0A24;color:#F2F5FC;margin:0;padding:24px;max-width:480px;margin:auto}')
    expect(html).toContain('button{margin-top:24px;width:100%;padding:16px;border:0;border-radius:28px;background:#2979FF;color:#fff;font-size:17px;font-weight:700}')
    expect(html).toContain('<p class="msg">hi &amp; &lt;bye&gt;</p>')
    expect(html).toContain('<button type="submit">' + esc(t('setup_send')) + '</button></form></html>')
    expect(html).toContain('<textarea id="link" name="link" rows="3" autocapitalize="off"></textarea>')
    expect(html).toContain('placeholder="' + esc(t('setup_example')) + '"')
  })

  it('is there in every language of the app', () => {
    for (const lang of ['en', 'nl', 'de', 'fr', 'es', 'tr']) {
      Texts.init(lang)
      const html = page(new IptvForm(() => {}), '')
      expect(html).toContain(`lang="${lang}"`)
      expect(html).toContain(esc(t('setup_link')))
    }
  })

  it('esc makes < > & " harmless', () => {
    expect(esc('<a href="x">&</a>')).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;')
  })
})

describe('SubtitlesForm', () => {
  function subs() {
    const sent: Array<[string, string]> = []
    return { server: new SetupServer(new SubtitlesForm((u, p) => sent.push([u, p]))), sent }
  }

  it('asks for both, refuses an email address, sends a trimmed username', () => {
    const { server, sent } = subs()
    expect(server.handle(post('user=&pass=x'))!.body).toContain(esc(t('os_phone_fill')))
    expect(server.handle(post('user=a%40b.example&pass=x'))!.body).toContain(esc(t('os_no_email')))
    expect(sent).toHaveLength(0)
    expect(server.handle(post('user=+me+&pass=pw'))!.body).toContain(esc(t('setup_sent')))
    expect(sent).toEqual([['me', 'pw']])
  })

  it('has its own title and fields', () => {
    const html = page(new SubtitlesForm(() => {}), '')
    expect(html).toContain('<title>' + esc(t('os_phone_title')) + '</title>')
    expect(html).toContain('autocomplete="current-password"')
  })
})

describe('SetupServer.start', () => {
  it('gives no address where the TV has no server', async () => {
    expect(await iptv().server.start()).toBeNull()
  })

  it('starts the TV\'s server on 8765 and passes requests to handle', async () => {
    let asked: ((r: { method: string; path: string; body: string }) => unknown) | null = null
    let stopped = 0
    const server = new SetupServer(new IptvForm(() => {}), {
      async start(port, answer) {
        expect(port).toBe(8765)
        asked = answer
        return 'http://192.168.1.2:8765'
      },
      stop() {
        stopped++
      },
    })
    expect(await server.start()).toBe('http://192.168.1.2:8765')
    expect(asked).not.toBeNull()
    server.stop()
    server.stop()
    expect(stopped).toBe(1)
  })
})

describe('qrGrid', () => {
  // Read from the Android app's own picture of http://10.0.2.15:8765 (ZXing): version 2, mask 0.
  const ANDROID = [
    '#######..#..##.##.#######',
    '#.....#...####.#..#.....#',
    '#.###.#.###.#.###.#.###.#',
    '#.###.#..###....#.#.###.#',
    '#.###.#...#....##.#.###.#',
    '#.....#..#....###.#.....#',
    '#######.#.#.#.#.#.#######',
    '........###.#####........',
    '###.#####.##.##..##...#..',
    '#..#...##.##.##..###....#',
    '.###.##.##...#...#..#.###',
    '#.#.#...#..#.#.#.###...#.',
    '##..###.#...###...##.#.##',
    '.#####.###.####...##.#..#',
    '#..##.#..####...#.###.###',
    '.##....#....###.##.#.#.#.',
    '#..#..#...##..########...',
    '........#.##...##...#####',
    '#######.#....#.##.#.#..##',
    '#.....#.#.##...##...##...',
    '#.###.#.#...#...#####..##',
    '#.###.#..#.###.###..#.#..',
    '#.###.#.#..##.#.#...##..#',
    '#.....#.#...###.#.#.##.#.',
    '#######.##.#..#.#..#...##',
  ]

  it('is module for module the code the Android app shows, with a quiet zone of 4', () => {
    const grid = qrGrid('http://10.0.2.15:8765')
    expect(grid.length).toBe(25 + 2 * QUIET_ZONE)
    expect(grid.every((row) => row.length === grid.length)).toBe(true)
    expect(grid[0]!.some(Boolean)).toBe(false)
    const inner = grid.slice(QUIET_ZONE, QUIET_ZONE + 25).map((row) =>
      row
        .slice(QUIET_ZONE, QUIET_ZONE + 25)
        .map((d) => (d ? '#' : '.'))
        .join(''),
    )
    expect(inner).toEqual(ANDROID)
  })

  it('grows with the text, like ZXing (version 1 holds 17 bytes at level L)', () => {
    expect(qrGrid('http://1.2.3.4:87').length).toBe(21 + 8)
    expect(qrGrid('http://192.168.100.200:8765').length).toBe(25 + 8)
  })
})
