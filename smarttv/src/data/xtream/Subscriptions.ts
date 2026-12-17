import { lines } from '../../kit/strings'
import { urlDecode } from './CredentialParser'
import { Source } from './Xtream'

/** One IPTV subscription kept on this TV. [id] also names the catalog that was built for it. */
export class Subscription {
  constructor(
    readonly id: number,
    readonly source: Source,
  ) {}

  /** "example.com · john": how it is shown in Settings. */
  get label(): string {
    return this.source.host.replace(/^http:\/\//, '').replace(/^https:\/\//, '') + ' · ' + this.source.username
  }

  copy(change: { source?: Source }): Subscription {
    return new Subscription(this.id, change.source ?? this.source)
  }
}

/** Java's URLEncoder: letters, digits and . - * _ stay, a space is +, everything else is %XX of its UTF-8 bytes. */
function enc(s: string): string {
  return encodeURIComponent(s)
    .replace(/%20/g, '+')
    .replace(/[!'()~]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase())
}

/** The saved subscriptions as one text (a line each), the way they are kept in the settings store. */
export const Subscriptions = {
  encode(list: readonly Subscription[]): string {
    return list.map((it) => `${it.id} ${enc(it.source.host)} ${enc(it.source.username)} ${enc(it.source.password)}`).join('\n')
  },

  decode(text: string | null | undefined): Subscription[] {
    const out: Subscription[] = []
    lines(text ?? '').forEach((line) => {
      const p = line.split(' ')
      if (p.length !== 4) return
      if (!/^[+-]?\d+$/.test(p[0])) return
      out.push(new Subscription(Number(p[0]) | 0, new Source(urlDecode(p[1]), urlDecode(p[2]), urlDecode(p[3]))))
    })
    return out
  },

  /** [list] with [src] in it: the same server and user keeps its place (new password), anything else is added. Returns the list and the id. */
  with(list: readonly Subscription[], src: Source): [Subscription[], number] {
    const same = list.find((it) => it.source.host === src.host && it.source.username === src.username)
    if (same) return [list.map((it) => (it.id === same.id ? it.copy({ source: src }) : it)), same.id]
    let max = -1
    list.forEach((it) => {
      if (it.id > max) max = it.id
    })
    const id = max + 1
    return [[...list, new Subscription(id, src)], id]
  },
}
