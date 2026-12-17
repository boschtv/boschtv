/**
 * What a profile keeps from live TV (LiveLibrary.kt): programmes to watch later, shows it follows, reminders,
 * and what it watched (for "Continue watching" and "Your shows"). Kept in the [UserDatabase], by channel name
 * and programme title, so it survives updates, logging out and another provider.
 *
 * Differences from Kotlin: `saved` and `reminders` are StateFlows that are empty until a profile is active
 * (Kotlin's Flow emits nothing until then); `ProgrammeEntity.on(ch)` is the function [on].
 */
import { compareByDescending, groupBy, maxOfOrNull, sortedWith, sumOf, take, distinctBy } from '../kit/collections'
import { MutableStateFlow, type StateFlow } from '../kit/flow'
import { equalsIgnoreCase } from '../kit/strings'
import type { Airing, ProgrammeEntity } from './db/Entities'
import type { LiveHistoryEntity, LiveSavedEntity, ReminderEntity } from './db/LiveUser'
import type { ProfileEntity, UserDatabase } from './db/UserDatabase'
import type { LiveChannel } from './LiveChannels'
import type { Profiles } from './Profiles'

/** A programme with its channel, from the guide of one channel: the form the Live TV page's actions take. */
export function on(p: ProgrammeEntity, ch: LiveChannel): Airing {
  return {
    channelId: ch.main.id, channelName: ch.name, logo: ch.logo, family: ch.family, start: p.start, stop: p.stop, title: p.title,
    description: p.description, subtitle: p.subtitle, categories: p.categories, genres: p.genres, episode: p.episode, image: p.image, year: p.year,
  }
}

/** Kotlin's `active.filterNotNull().flatMapLatest { inner(it) }`, as a StateFlow: [empty] while nobody is active. */
function followActive<R>(active: StateFlow<ProfileEntity | null>, inner: (profile: number) => StateFlow<R>, empty: R): StateFlow<R> {
  const read = (): R => {
    const p = active.value
    return p === null ? empty : inner(p.id).value
  }
  return {
    get value(): R {
      return read()
    },
    subscribe(fn: (value: R) => void): () => void {
      let last = read()
      let stopInner = (): void => {}
      const attach = (): void => {
        stopInner()
        const p = active.value
        stopInner = p === null ? () => {} : inner(p.id).subscribe((v) => {
          last = v
          fn(v)
        })
      }
      attach()
      const stopActive = active.subscribe(() => {
        attach()
        const v = read()
        if (!Object.is(v, last)) {
          last = v
          fn(v)
        }
      })
      return () => {
        stopActive()
        stopInner()
      }
    },
  }
}

export class LiveLibrary {
  private get dao() {
    return this.user.live()
  }

  /** Changes whenever something is saved, followed or reminded: screens showing it read again. */
  readonly version = new MutableStateFlow(0)

  changed(): void {
    this.version.value++
  }

  readonly saved: StateFlow<LiveSavedEntity[]>
  readonly reminders: StateFlow<ReminderEntity[]>

  constructor(private readonly user: UserDatabase, private readonly profiles: Profiles) {
    this.saved = followActive(profiles.active, (id) => this.dao.observeSaved(id), [])
    this.reminders = followActive(profiles.active, (id) => this.dao.observeReminders(id), [])
  }

  private pid(): Promise<number> {
    return this.profiles.id()
  }

  /** Saved to watch later ([LiveSavedEntity.start] > 0), and followed shows ([LiveSavedEntity.start] 0). */
  async savedNow(): Promise<LiveSavedEntity[]> {
    return this.dao.saved(await this.pid())
  }

  isLater(saved: readonly LiveSavedEntity[], a: Airing): boolean {
    return saved.some((it) => it.start === a.start && it.family === a.family && it.title === a.title)
  }

  isFollowed(saved: readonly LiveSavedEntity[], title: string): boolean {
    return saved.some((it) => it.start === 0 && equalsIgnoreCase(it.title, title))
  }

  async toggleLater(a: Airing): Promise<void> {
    const p = await this.pid()
    if (this.isLater(await this.dao.saved(p), a)) await this.dao.unsave(p, a.family, a.start, a.title)
    else await this.dao.save({ profileId: p, family: a.family, start: a.start, title: a.title, stop: a.stop, channelName: a.channelName, subtitle: a.subtitle, description: a.description, image: a.image, savedAt: Date.now() })
    this.version.value++
  }

  async toggleFollow(a: Airing): Promise<void> {
    const p = await this.pid()
    const had = (await this.dao.saved(p)).filter((it) => it.start === 0 && equalsIgnoreCase(it.title, a.title))
    if (had.length > 0) for (const it of had) await this.dao.unsave(p, it.family, 0, it.title)
    else await this.dao.save({ profileId: p, family: '', start: 0, title: a.title, stop: 0, channelName: a.channelName, subtitle: null, description: a.description, image: a.image, savedAt: Date.now() })
    this.version.value++
  }

  async toggleReminder(a: Airing): Promise<boolean> {
    const p = await this.pid()
    const isOn = (await this.dao.allReminders()).some((it) => it.profileId === p && it.family === a.family && it.start === a.start)
    if (isOn) await this.dao.unremind(p, a.family, a.start)
    else await this.dao.remind({ profileId: p, family: a.family, start: a.start, title: a.title, channelName: a.channelName })
    this.version.value++
    return !isOn
  }

  async reminded(): Promise<ReminderEntity[]> {
    const p = await this.pid()
    return (await this.dao.allReminders()).filter((it) => it.profileId === p)
  }

  /** Reminders of every profile that start within [withinMs] (or started a moment ago): to bring up now. */
  async dueReminders(withinMs: number): Promise<ReminderEntity[]> {
    const now = Date.now()
    await this.dao.pruneReminders(now - 10 * 60_000)
    return (await this.dao.allReminders()).filter((it) => it.start - now >= -5 * 60_000 && it.start - now <= withinMs)
  }

  /** A reminder switched off from the list of notifications, switched on again. */
  async restoreReminder(r: ReminderEntity): Promise<void> {
    await this.dao.remind(r)
    this.version.value++
  }

  async dismissReminder(r: ReminderEntity): Promise<void> {
    await this.dao.unremind(r.profileId, r.family, r.start)
    this.version.value++
  }

  /** The channels watched last, each once, most recent first. */
  async recentChannels(limit: number = 12): Promise<LiveHistoryEntity[]> {
    await this.dao.pruneHistory(Date.now() - 60 * 86_400_000)
    return take(distinctBy(await this.dao.recent(await this.pid(), 200), (it) => it.family), limit)
  }

  /** How long each channel was watched over the last weeks: what "popular" means for this profile. */
  async channelMinutes(days: number = 30): Promise<Map<string, number>> {
    const out = new Map<string, number>()
    groupBy(await this.dao.since(await this.pid(), Date.now() - days * 86_400_000), (it) => it.family).forEach((l, family) => {
      out.set(family, Math.trunc(sumOf(l, (it) => it.watchedMs) / 60_000))
    })
    return out
  }

  /**
   * Programmes this profile watched for a while in the last weeks, by title: a series watched this week is
   * likely wanted next week. The news and other daily fare are left to the caller to leave out.
   */
  async watchedTitles(days: number = 21, minMinutes: number = 10): Promise<string[]> {
    const since = await this.dao.since(await this.pid(), Date.now() - days * 86_400_000)
    const byTitle = groupBy(since.filter((it) => it.title !== null && it.start > 0), (it) => it.title as string)
    const kept: Array<[string, LiveHistoryEntity[]]> = []
    byTitle.forEach((l, title) => {
      if (sumOf(l, (it) => it.watchedMs) >= minMinutes * 60_000) kept.push([title, l])
    })
    return sortedWith(kept, compareByDescending<[string, LiveHistoryEntity[]]>((e) => maxOfOrNull(e[1], (it) => it.updatedAt) as number)).map((e) => e[0])
  }

  async forgetChannel(family: string): Promise<void> {
    await this.dao.forget(await this.pid(), family)
    this.version.value++
  }

  async prune(): Promise<void> {
    // Saved programmes the archive no longer holds go after a week past their end.
    await this.dao.pruneSaved(Date.now() - 8 * 86_400_000)
  }
}
