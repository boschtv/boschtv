/**
 * Makes this device's own tables and the household's items say the same.
 *
 * Next to the tables a copy is kept of every item as the server last had it ([Known]). Both are merged: where the
 * result is not what the tables say, the tables are changed; where it is not what the server has, the item is to be
 * sent. Nothing has to be remembered about what still has to be sent, so nothing is lost when the app is closed
 * halfway, the server is away for a month, or a change is made while another one is on its way.
 *
 * One title is done at a time and without waiting in between, so nobody else can change its rows meanwhile.
 */
import {
  idOf, merge, monthOf, type ChannelsItem, type Item, type Mark, type ProfileItem, type Seen, type TitleItem, type WatchedItem,
} from '../../../../sync/format/items'
import { compareBy, sorted, sortedWith } from '../../kit/collections'
import { TimeSlicer } from '../../kit/scope'
import {
  ContentIds, LIVE, minutesOf, newSyncId, ProfileEntity, SUGGESTED, type FavoriteEntity, type HiddenEntity, type MyListEntity, type ProgressEntity,
  type RatingEntity, type RemovedEntity, type RemovedKind, type UserDatabase, type WatchedEntity,
} from '../db/UserDatabase'
import type { Change } from '../db/Table'
import { Homes, namedByKey, type TitleLook } from './Homes'

/** An item as the server last had it. */
export interface Known {
  id: string
  rev: number
  /** Null: it could not be read. */
  item: Item | null
  /** Made by a newer app: never saved over. */
  newer: boolean
}

export interface ToSend { id: string; base: number; item: Item }

export interface Outcome {
  send: ToSend[]
  /** The tables were changed. */
  changed: boolean
  /** Series something was seen of on another device: `profileId` and title key, for their next episode. */
  series: Array<[number, string]>
}

const NUL = '\u0000'
const MINUTE = 60_000

/** The rows of one title of one profile. */
class Rows {
  progress: ProgressEntity[] = []
  list: MyListEntity | null = null
  rating: RatingEntity | null = null
  hidden: HiddenEntity | null = null
  noList: RemovedEntity | null = null
  noRating: RemovedEntity | null = null
}

/** A person of the household. */
export interface Other { profile: string; name: string }

/** A profile of this device, with [id], that may be one of [others]. */
export interface Someone { id: number; name: string; others: Other[] }

interface Group { profile: string; pid: number; home: string; keys: Set<string>; ids: string[] }

export class Reconciler {
  readonly known = new Map<string, Known>()
  private readonly homes: Homes
  /** What changed since the last time: "pid NUL key" of the tables, and ids of items. Null: look at everything. */
  private dirty: Set<string> | null = null
  private applying = false
  /** Profiles that were just joined with somebody of the household, by their id here: see [further]. */
  private readonly joined = new Set<number>()
  private index: Map<string, Rows> = new Map()
  private indexAt = ''
  private readonly stops: Array<() => void> = []

  constructor(
    private readonly user: UserDatabase,
    private readonly titles: TitleLook,
    private readonly ids: Uint8Array,
    /** Somebody changed something here. "finished": a film or an episode was seen to its end. */
    onLocalChange: (what: 'progress' | 'finished' | 'live' | 'other') => void = () => {},
  ) {
    this.homes = new Homes(titles)
    const u = user
    const watch = (table: { onChange(fn: (c: Change) => void): () => void }, what: 'progress' | 'other', name: (row: any) => string) =>
      this.stops.push(table.onChange((c) => {
        if (this.applying) return
        if (c.kind === 'clear') this.dirty = null
        else if (this.dirty) this.dirty.add(name(c.row))
        // The next episode put ready by the app itself is nobody's news.
        if (c.kind !== 'clear' && what === 'progress' && (c.row as ProgressEntity).changedAt === SUGGESTED) return
        onLocalChange(what === 'progress' && c.kind === 'put' && (c.row as ProgressEntity).finished ? 'finished' : what)
      }))
    const byTitle = (r: { profileId: number; titleKey: string }) => r.profileId + NUL + r.titleKey
    watch(u.profileTable, 'other', () => 'profiles')
    watch(u.progressTable, 'progress', byTitle)
    watch(u.myListTable, 'other', byTitle)
    watch(u.ratingTable, 'other', byTitle)
    watch(u.hiddenTable, 'other', byTitle)
    watch(u.favoriteTable, 'other', (r: FavoriteEntity) => 'channels' + NUL + r.profileId)
    this.stops.push(u.watchedTable.onChange((c) => {
      if (this.applying) return
      if (c.kind === 'clear') return void (this.dirty = null)
      const row = c.row as WatchedEntity
      if (this.dirty) this.dirty.add('watched' + NUL + row.profileId)
      // Of a film or a series the place somebody is at is saved as well, which passes this on.
      if (c.kind === 'put' && row.titleKey.startsWith(LIVE)) onLocalChange('live')
    }))
    watch(u.removedTable, 'other', (r: RemovedEntity) =>
      r.kind === 'favorite' ? 'channels' + NUL + r.profileId : r.kind === 'profile' ? 'profiles' : r.kind === 'history' ? 'history' : r.profileId + NUL + r.what)
  }

  close(): void {
    this.stops.forEach((f) => f())
  }

  /** The catalog has other titles than before. */
  catalogChanged(): void {
    this.homes.forget()
    this.dirty = null
  }

  /** What was to be sent did not arrive: look at everything again. */
  again(): void {
    this.dirty = null
  }

  /**
   * A TV that was only just set up has one profile that nobody made, with nothing in it. When it joins a household
   * it becomes that household's first profile, instead of a stranger next to it.
   */
  becomeFirst(isUntouched: (p: ProfileEntity) => boolean): void {
    const u = this.user
    const me = u.profileTable.values()[0]
    if (!me || u.profileTable.size !== 1 || !isUntouched(me)) return
    for (const t of [u.progressTable, u.myListTable, u.ratingTable, u.favoriteTable, u.hiddenTable, u.removedTable, u.watchedTable]) if (t.size > 0) return
    const it = this.people()[0]
    if (!it) return
    this.quietly(() => u.profileTable.set({ ...me, name: it.name, avatar: it.avatar, color: it.color, kids: it.kids, createdAt: it.createdAt, syncId: it.profile, changedAt: it.changed, place: it.place, placedAt: it.placed }))
    this.dirty = null
  }

  private people(): ProfileItem[] {
    const out: ProfileItem[] = []
    this.known.forEach((k) => {
      if (k.item && k.item.kind === 'profile' && !k.item.deleted) out.push(k.item)
    })
    // The order profiles are shown in.
    return sortedWith(out, compareBy<ProfileItem>((p) => (p.place === 0 ? 1 : 0), (p) => p.place, (p) => p.createdAt, (p) => p.profile))
  }

  /**
   * The next person of this TV who may be somebody the household has already; null: that is clear for everybody.
   * [answers]: what was said before, by profile id: who of the household it is, or null for somebody else.
   */
  unsure(answers: ReadonlyMap<number, string | null>): Someone | null {
    const people = this.people()
    const said = new Map<number, string | null>()
    answers.forEach((who, id) => {
      if (who === null || people.some((p) => p.profile === who)) said.set(id, who)
    })
    const taken = Array.from(said.values())
    const here = this.user.profileTable.values()
    const others = people.filter((p) => !here.some((h) => h.syncId === p.profile) && taken.indexOf(p.profile) < 0)
    const me = here.find((h) => !said.has(h.id) && !people.some((p) => p.profile === h.syncId))
    if (!me || others.length === 0) return null
    // Most likely the one with the same name.
    const plain = (name: string) => name.trim().toLowerCase()
    const same = others.filter((p) => plain(p.name) === plain(me.name))
    return { id: me.id, name: me.name, others: same.concat(others.filter((p) => same.indexOf(p) < 0)).map((p) => ({ profile: p.profile, name: p.name })) }
  }

  /**
   * Does what was answered to [unsure]. Somebody of the household gets its name and settings here as well; the rows
   * of both come together in [run].
   */
  unite(answers: ReadonlyMap<number, string | null>): void {
    const u = this.user
    this.quietly(() => {
      // Deleted here while it was not in the household: no reason to delete it there.
      u.removedTable.removeWhere((r) => r.kind === 'profile')
      answers.forEach((who, id) => {
        const me = u.profileTable.get(String(id))
        if (!me) return
        if (who === null) {
          // Deleted on the other devices, but wanted here.
          let gone = false
          this.known.forEach((k) => {
            if (k.item && k.item.kind === 'profile' && k.item.profile === me.syncId) gone = true
          })
          if (gone) u.profileTable.set({ ...me, syncId: newSyncId() })
          return
        }
        const it = this.people().find((p) => p.profile === who)
        if (!it) return
        // What was taken away or erased here was about this TV's own copy, not about what the others have.
        u.removedTable.removeWhere((r) => r.profileId === id)
        this.joined.add(id)
        u.profileTable.set({ ...me, name: it.name, avatar: it.avatar, color: it.color, kids: it.kids, createdAt: it.createdAt, syncId: it.profile, changedAt: it.changed, place: it.place, placedAt: it.placed })
      })
    })
    this.dirty = null
  }

  /**
   * Times from before this device knew what time it is. Everything moves along when its clock turns out wrong
   * ([offset]), unless that would put something in the future: then the clock was right when it was made.
   */
  correctTimes(offset: number, now: number): void {
    const u = this.user
    let latest = 0
    const see = (n: number) => { latest = Math.max(latest, n) }
    for (const p of u.progressTable.values()) see(p.updatedAt)
    for (const p of u.myListTable.values()) see(p.addedAt)
    for (const p of u.ratingTable.values()) see(p.at)
    for (const p of u.favoriteTable.values()) see(p.addedAt)
    for (const p of u.hiddenTable.values()) see(p.at)
    for (const p of u.removedTable.values()) see(p.at)
    for (const p of u.profileTable.values()) see(Math.max(p.changedAt, p.placedAt))
    for (const p of u.watchedTable.values()) see(p.start * MINUTE)
    const by = latest + offset <= now ? offset : 0
    if (by === 0 && latest <= now) return
    const fix = (n: number) => Math.min(n + by, now)
    this.quietly(() => {
      for (const p of u.progressTable.values()) u.progressTable.set({ ...p, updatedAt: fix(p.updatedAt), changedAt: p.changedAt === SUGGESTED ? SUGGESTED : fix(p.changedAt), markedAt: p.markedAt === 0 ? 0 : fix(p.markedAt) })
      for (const p of u.myListTable.values()) u.myListTable.set({ ...p, addedAt: fix(p.addedAt) })
      for (const p of u.ratingTable.values()) u.ratingTable.set({ ...p, at: fix(p.at) })
      for (const p of u.favoriteTable.values()) u.favoriteTable.set({ ...p, addedAt: fix(p.addedAt) })
      for (const p of u.hiddenTable.values()) u.hiddenTable.set({ ...p, at: fix(p.at) })
      for (const p of u.removedTable.values()) u.removedTable.set({ ...p, at: fix(p.at) })
      for (const p of u.profileTable.values()) u.profileTable.set({ ...p, createdAt: fix(p.createdAt), changedAt: fix(p.changedAt), placedAt: p.placedAt === 0 ? 0 : fix(p.placedAt) })
      const watched = u.watchedTable.values()
      u.watchedTable.clear()
      for (const p of watched) u.watchedTable.set({ ...p, start: Math.floor(fix(p.start * MINUTE) / MINUTE) })
    })
    this.dirty = null
  }

  /** The server has this now. */
  learn(k: Known): void {
    this.known.set(k.id, k)
    if (this.dirty) this.dirty.add(k.id)
  }

  /** The server does not have it (any more): it is sent again when there is something to send. */
  unlearn(id: string): void {
    this.known.delete(id)
    this.dirty = null
  }

  /** Not in a household any more. */
  forgetAll(): void {
    this.known.clear()
    this.dirty = null
  }

  async run(slicer: TimeSlicer = new TimeSlicer()): Promise<Outcome> {
    const out: Outcome = { send: [], changed: false, series: [] }
    const before = this.dirty
    this.dirty = new Set()
    // "Clear watch history" is about every title.
    const all = before === null || before.has('history') || this.newlyCleared(before)
    const isDirty = (name: string) => all || before!.has(name)

    this.quietly(() => this.profiles(out))
    const people = new Map<string, number>()
    for (const p of this.user.profileTable.values()) people.set(p.syncId, p.id)

    for (const g of this.groups(people)) {
      if (!all && !g.ids.some((id) => before!.has(id)) && !Array.from(g.keys).some((k) => before!.has(g.pid + NUL + k))) continue
      if (slicer.due()) await slicer.rest()
      if (!this.user.profileTable.has(String(g.pid))) continue
      this.quietly(() => this.title(g, out))
    }
    for (const [profile, pid] of Array.from(people)) {
      const id = idOf(this.ids, { kind: 'channels', profile, channels: [] })
      if (isDirty(id) || isDirty('channels' + NUL + pid)) this.quietly(() => this.channels(profile, pid, id, out))
    }
    const other = new Set<string>()
    if (!all) before!.forEach((id) => {
      const item = this.known.get(id)?.item
      if (item && item.kind === 'watched') other.add(item.profile)
    })
    for (const [profile, pid] of Array.from(people)) {
      if (other.has(profile) || isDirty('watched' + NUL + pid)) this.quietly(() => this.watched(profile, pid, out))
    }
    this.joined.clear()
    return out
  }

  private quietly(fn: () => void): void {
    this.applying = true
    try { fn() } finally { this.applying = false }
  }

  /** A profile item that came in may say that its history was cleared. */
  private newlyCleared(dirty: Set<string>): boolean {
    let found = false
    dirty.forEach((id) => {
      const k = this.known.get(id)
      if (k && k.item && k.item.kind === 'profile' && k.item.cleared > this.clearedAt(this.pidOf(k.item.profile))) found = true
    })
    return found
  }

  private pidOf(profile: string): number {
    const p = this.user.profileTable.values().find((it) => it.syncId === profile)
    return p ? p.id : -1
  }

  private clearedAt(pid: number): number {
    return this.user.removedTable.get(pid + NUL + 'history' + NUL)?.at ?? 0
  }

  // ---- Profiles

  private profiles(out: Outcome): void {
    const table = this.user.profileTable
    const everyone = new Map<string, ProfileItem | null>()
    for (const p of table.values()) everyone.set(p.syncId, null)
    this.known.forEach((k) => {
      if (k.item && k.item.kind === 'profile') everyone.set(k.item.profile, k.item)
    })
    const gone: ProfileEntity[] = []
    everyone.forEach((server, profile) => {
      const here = table.values().find((p) => p.syncId === profile)
      const removed = this.user.removedTable.get('0' + NUL + 'profile' + NUL + profile)
      let merged: ProfileItem | null = server
      const mix = (mine: ProfileItem) => { merged = merge(merged ?? mine, mine) as ProfileItem }
      if (here) {
        mix({
          kind: 'profile', profile, name: here.name, avatar: here.avatar, color: here.color, kids: here.kids,
          createdAt: here.createdAt, changed: here.changedAt, deleted: false, cleared: this.clearedAt(here.id), place: here.place, placed: here.placedAt,
        })
      }
      if (removed && server) mix({ ...server, deleted: true })
      const now = merged as ProfileItem | null
      if (now === null) return
      if (now.deleted) {
        if (here) gone.push(here)
      } else {
        const row: ProfileEntity = {
          id: here ? here.id : 0, name: now.name, avatar: now.avatar, color: now.color, kids: now.kids, createdAt: now.createdAt, changedAt: now.changed, syncId: profile, place: now.place, placedAt: now.placed,
        }
        let pid = row.id
        if (!here) {
          pid = this.user.nextProfileId()
          table.set({ ...row, id: pid })
          out.changed = true
        } else if (!same(profileAs(here), profileAs(row))) {
          table.set(row)
          out.changed = true
        }
        if (now.cleared > this.clearedAt(pid)) this.user.removedTable.replace({ profileId: pid, kind: 'history', what: '', at: now.cleared })
      }
      this.offer(out, now, server)
    })
    // After the new ones are in. The last one never goes: when all were deleted, on different devices, it goes on
    // as somebody new.
    for (const p of gone) {
      out.changed = true
      if (table.size > 1) this.forgetPerson(p.id)
      else table.set({ ...p, syncId: newSyncId() })
    }
    // That somebody new is to be sent too. From the start: an item may be sent only once at a time.
    if (table.values().some((p) => !everyone.has(p.syncId))) {
      out.send = []
      this.profiles(out)
    }
  }

  /** A profile and everything of it, without telling the household (which knows, or never knew it). */
  forgetPerson(pid: number): void {
    const u = this.user
    for (const t of [u.progressTable, u.myListTable, u.ratingTable, u.favoriteTable, u.hiddenTable, u.removedTable, u.watchedTable]) {
      ;(t as { removeWhere(test: (r: { profileId: number }) => boolean): number }).removeWhere((r) => r.profileId === pid)
    }
    u.profileTable.remove(String(pid))
  }

  // ---- Titles

  private groups(people: Map<string, number>): Group[] {
    const groups = new Map<string, Group>()
    const group = (profile: string, pid: number, home: string): Group => {
      const k = profile + NUL + home
      let g = groups.get(k)
      if (!g) groups.set(k, (g = { profile, pid, home, keys: new Set([home]), ids: [] }))
      return g
    }
    this.known.forEach((k) => {
      if (!k.item || k.item.kind !== 'title') return
      const pid = people.get(k.item.profile)
      if (pid === undefined) return
      const g = group(k.item.profile, pid, this.homes.of(k.item))
      g.ids.push(k.id)
      g.keys.add(k.item.key)
    })
    const profileOf = new Map<number, string>()
    people.forEach((pid, profile) => profileOf.set(pid, profile))
    this.rows().forEach((_, name) => {
      const at = name.indexOf(NUL)
      const pid = Number(name.slice(0, at))
      const key = name.slice(at + 1)
      const profile = profileOf.get(pid)
      if (profile !== undefined) group(profile, pid, this.homes.of(namedByKey(key))).keys.add(key)
    })
    return Array.from(groups.values())
  }

  /** Every title with something about it, made again only after the tables changed. */
  private rows(): Map<string, Rows> {
    const u = this.user
    const at = [u.progressTable, u.myListTable, u.ratingTable, u.hiddenTable, u.removedTable].map((t) => t.version).join()
    if (at === this.indexAt) return this.index
    const index = new Map<string, Rows>()
    const of = (pid: number, key: string): Rows => {
      const k = pid + NUL + key
      let r = index.get(k)
      if (!r) index.set(k, (r = new Rows()))
      return r
    }
    for (const p of u.progressTable.values()) of(p.profileId, p.titleKey).progress.push(p)
    for (const p of u.myListTable.values()) of(p.profileId, p.titleKey).list = p
    for (const p of u.ratingTable.values()) of(p.profileId, p.titleKey).rating = p
    for (const p of u.hiddenTable.values()) of(p.profileId, p.titleKey).hidden = p
    for (const p of u.removedTable.values()) {
      if (p.kind === 'list') of(p.profileId, p.what).noList = p
      else if (p.kind === 'rating') of(p.profileId, p.what).noRating = p
    }
    this.index = index
    this.indexAt = at
    return index
  }

  private title(g: Group, out: Outcome): void {
    const rows = this.rows()
    const mine: Array<[string, Rows]> = []
    g.keys.forEach((key) => {
      const r = rows.get(g.pid + NUL + key)
      if (r) mine.push([key, r])
    })
    let server: TitleItem | null = null
    for (const id of g.ids) {
      const item = { ...(this.known.get(id)!.item as TitleItem), key: g.home }
      server = merge(server ?? item, item) as TitleItem
    }
    const entity = this.titles.get(g.home)
    const named = server ?? (entity ? { name: entity.name, year: entity.year, tmdb: namedByKey(g.home).tmdb } : namedByKey(g.home))
    const cleared = this.clearedAt(g.pid)
    // Two histories of one person become one.
    const theirs = this.joined.has(g.pid) && server ? server : null
    const joining = (s: Seen): Seen => {
      const other = theirs?.seen.find((o) => o.season === s.season && o.number === s.number)
      return theirs && other && Math.min(s.changed, other.changed) > Math.max(theirs.cleared, cleared) ? further(s, other) : s
    }
    let merged: TitleItem | null = server
    for (const [, r] of mine) {
      const item: TitleItem = {
        kind: 'title', profile: g.profile, key: g.home, name: named.name, year: named.year, tmdb: named.tmdb,
        seen: r.progress.filter((p) => p.changedAt !== SUGGESTED).map((p) => joining(seenOf(p))),
        list: mark(r.list ? { value: 1, changed: r.list.addedAt } : null, r.noList),
        thumb: mark(r.rating ? { value: r.rating.liked ? 1 : -1, changed: r.rating.at } : null, r.noRating),
        hidden: r.hidden?.at ?? 0, cleared: 0,
      }
      merged = merge(merged ?? item, item) as TitleItem
    }
    if (merged === null) return
    if (merged.seen.some((s) => s.changed <= cleared)) {
      merged = { ...merged, cleared: Math.max(merged.cleared, cleared) }
      merged = merge(merged, merged) as TitleItem
    }
    this.applyTitle(g, merged, Math.max(merged.cleared, cleared), mine, out)

    if (server === null && merged.seen.length === 0 && !merged.list && !merged.thumb && merged.hidden === 0) return
    if (server !== null && same(merged, server)) return
    // Into the item of this device's own key, or the one there is.
    const ids = sorted(g.ids)
    const own = ids.find((id) => (this.known.get(id)!.item as TitleItem).key === g.home) ?? ids[0]
    const key = own === undefined ? g.home : (this.known.get(own)!.item as TitleItem).key
    this.offer(out, { ...merged, key }, null)
  }

  private applyTitle(g: Group, merged: TitleItem, cleared: number, mine: Array<[string, Rows]>, out: Outcome): void {
    const u = this.user
    const pid = g.pid
    const at = pid + NUL + g.home
    const had = new Map<string, ProgressEntity>()
    for (const [key, r] of mine) {
      for (const p of r.progress) {
        const k = `${p.season ?? -1}:${p.number ?? -1}`
        if (key === g.home || !had.has(k)) had.set(k, p)
        const erased = (p.changedAt === SUGGESTED ? p.updatedAt : p.changedAt) <= cleared
        if (key !== g.home || erased) {
          u.progressTable.remove(pid + NUL + p.contentId)
          out.changed = true
        }
      }
      if (key === g.home) continue
      // The same title under another key, from before this catalog had it.
      out.changed = true
      u.myListTable.remove(pid + NUL + key)
      u.ratingTable.remove(pid + NUL + key)
      u.hiddenTable.remove(pid + NUL + key)
      u.removedTable.remove(pid + NUL + 'list' + NUL + key)
      u.removedTable.remove(pid + NUL + 'rating' + NUL + key)
    }
    let news = false
    for (const s of merged.seen) {
      const film = s.season < 0
      const contentId = film ? ContentIds.movie(g.home) : ContentIds.episode(g.home, s.season, s.number)
      const here = u.progressTable.get(pid + NUL + contentId)
      if (here && here.changedAt !== SUGGESTED && same(seenOf(here), s)) continue
      const old = here ?? had.get(`${s.season}:${s.number}`)
      u.progressTable.replace({
        profileId: pid, contentId, titleKey: g.home, season: film ? null : s.season, number: film ? null : s.number,
        // "New episode" is no longer what it is; an episode without a name gets one from the library.
        label: old && old.changedAt !== SUGGESTED ? old.label : null,
        image: old?.image ?? null, streamId: old?.streamId ?? null, container: old?.container ?? null,
        positionMs: s.positionMs, durationMs: s.durationMs, finished: s.finished, updatedAt: s.at, changedAt: s.changed, markedAt: s.marked,
      })
      news = true
    }
    if (news) {
      out.changed = true
      if (g.home[0] === 's') out.series.push([pid, g.home])
    }

    const note = (kind: RemovedKind, m: Mark) => {
      const k = pid + NUL + kind + NUL + g.home
      if (m.value === 0) {
        if (u.removedTable.get(k)?.at !== m.changed) u.removedTable.replace({ profileId: pid, kind, what: g.home, at: m.changed })
      } else u.removedTable.remove(k)
    }
    if (merged.list) {
      const row = u.myListTable.get(at)
      if (merged.list.value === 0) out.changed = u.myListTable.remove(at) !== undefined || out.changed
      else if (row?.addedAt !== merged.list.changed) {
        u.myListTable.replace({ profileId: pid, titleKey: g.home, addedAt: merged.list.changed })
        out.changed = true
      }
      note('list', merged.list)
    }
    if (merged.thumb) {
      const row = u.ratingTable.get(at)
      const liked = merged.thumb.value > 0
      if (merged.thumb.value === 0) out.changed = u.ratingTable.remove(at) !== undefined || out.changed
      else if (row?.at !== merged.thumb.changed || row.liked !== liked) {
        u.ratingTable.replace({ profileId: pid, titleKey: g.home, liked, at: merged.thumb.changed })
        out.changed = true
      }
      note('rating', merged.thumb)
    }
    const hidden = merged.hidden > cleared ? merged.hidden : 0
    if ((u.hiddenTable.get(at)?.at ?? 0) !== hidden) {
      if (hidden === 0) u.hiddenTable.remove(at)
      else u.hiddenTable.replace({ profileId: pid, titleKey: g.home, at: hidden })
      out.changed = true
    }
  }

  // ---- Favourite channels

  private channels(profile: string, pid: number, id: string, out: Outcome): void {
    const u = this.user
    const mine: ChannelsItem = { kind: 'channels', profile, channels: [] }
    const stars = u.favoriteTable.values().filter((f) => f.profileId === pid)
    for (const f of stars) mine.channels.push({ channel: f.channel, epgId: f.epgId, on: true, at: f.addedAt, changed: f.addedAt })
    for (const r of u.removedTable.values()) {
      if (r.profileId !== pid || r.kind !== 'favorite') continue
      const old = this.known.get(id)?.item as ChannelsItem | null | undefined
      const epgId = old?.channels.find((c) => c.channel === r.what)?.epgId ?? null
      mine.channels.push({ channel: r.what, epgId, on: false, at: r.at, changed: r.at })
    }
    const known = this.known.get(id)?.item as ChannelsItem | null | undefined
    const server = known ? (merge(known, known) as ChannelsItem) : null
    const merged = merge(server ?? mine, mine) as ChannelsItem
    for (const c of merged.channels) {
      const at = pid + NUL + c.channel
      const row = u.favoriteTable.get(at)
      const noted = pid + NUL + 'favorite' + NUL + c.channel
      if (c.on) {
        if (!row || !same(starOf(row), starOf({ epgId: c.epgId, addedAt: c.at }))) {
          u.favoriteTable.replace({ profileId: pid, channel: c.channel, epgId: c.epgId, addedAt: c.at })
          out.changed = true
        }
        u.removedTable.remove(noted)
      } else {
        if (u.favoriteTable.remove(at)) out.changed = true
        if (u.removedTable.get(noted)?.at !== c.changed) u.removedTable.replace({ profileId: pid, kind: 'favorite', what: c.channel, at: c.changed })
      }
    }
    if (merged.channels.length > 0) this.offer(out, merged, server)
  }

  // ---- What was watched, a month at a time

  private watched(profile: string, pid: number, out: Outcome): void {
    const table = this.user.watchedTable
    const cleared = this.clearedAt(pid)
    const had = new Map<number, WatchedItem>()
    this.known.forEach((k) => {
      if (k.item && k.item.kind === 'watched' && k.item.profile === profile) had.set(k.item.month, k.item)
    })
    table.removeWhere((w) => w.profileId === pid && w.start * MINUTE <= cleared)
    const here = new Map<number, WatchedEntity[]>()
    for (const w of table.values()) {
      // Less than a minute is no watching; it may still grow.
      if (w.profileId !== pid || (minutesOf(w) === 0 && w.done === 0)) continue
      const month = monthOf(w.start)
      here.set(month, (here.get(month) ?? []).concat(w))
    }
    for (const month of Array.from(new Set(Array.from(had.keys()).concat(Array.from(here.keys()))))) {
      const mine: WatchedItem = {
        kind: 'watched', profile, month, sittings: (here.get(month) ?? []).map((w) => ({ key: w.titleKey, start: w.start, minutes: minutesOf(w), done: w.done })),
      }
      const server = had.get(month) ?? null
      const merged = merge(server ?? mine, mine) as WatchedItem
      merged.sittings = merged.sittings.filter((s) => s.start * MINUTE > cleared)
      for (const s of merged.sittings) {
        const row = table.get(pid + NUL + s.key + NUL + s.start)
        if (row && minutesOf(row) >= s.minutes && row.done >= s.done) continue
        table.set({ profileId: pid, titleKey: s.key, start: s.start, ms: Math.max(s.minutes * MINUTE, row ? row.ms : 0), done: s.done, here: row !== undefined && row.here })
        out.changed = true
      }
      if (server !== null || merged.sittings.length > 0) this.offer(out, merged, server)
    }
  }

  /** To be sent, unless it is what the server has, or something only a newer app can read. */
  private offer(out: Outcome, item: Item, server: Item | null): void {
    if (server !== null && same(item, server)) return
    const id = idOf(this.ids, item)
    const known = this.known.get(id)
    if (known && known.newer) return
    out.send.push({ id, base: known ? known.rev : 0, item })
  }
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const profileAs = (p: ProfileEntity) => [p.name, p.avatar, p.color, p.kids, p.createdAt, p.changedAt, p.place, p.placedAt]
const starOf = (f: Pick<FavoriteEntity, 'epgId' | 'addedAt'>) => [f.epgId, f.addedAt]

/** In the order the format has them, to be compared as text. */
function seenOf(p: ProgressEntity): Seen {
  return {
    season: p.season ?? -1, number: p.number ?? -1, positionMs: p.positionMs, durationMs: p.durationMs, finished: p.finished, at: p.updatedAt, changed: p.changedAt,
    marked: p.markedAt,
  }
}

/**
 * [mine] as it goes into the household when somebody's history here is joined with the one there: of what both have,
 * the one that is finished counts, or else the furthest place. Only then: after this the newest counts, or nobody
 * could ever go back in a film.
 */
function further(mine: Seen, theirs: Seen): Seen {
  if (mine.finished === theirs.finished && (mine.finished || mine.positionMs === theirs.positionMs)) return mine
  const ahead = mine.finished !== theirs.finished ? mine.finished : mine.positionMs > theirs.positionMs
  const [first, other] = ahead ? [mine, theirs] : [theirs, mine]
  if (first.changed > other.changed && first.marked >= other.marked) return mine
  const changed = Math.max(mine.changed, theirs.changed) + 1
  return { ...first, at: Math.max(mine.at, theirs.at), changed, marked: first.finished ? changed : Math.max(mine.marked, theirs.marked) }
}

/** On, or taken away: whichever was last. */
function mark(on: Mark | null, removed: RemovedEntity | null): Mark | null {
  if (removed === null || (on !== null && on.changed >= removed.at)) return on
  return { value: 0, changed: removed.at }
}
