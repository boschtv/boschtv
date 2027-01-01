import { Clock } from '../kit/clock'
import { compareBy, sortedWith } from '../kit/collections'
import { combineFlows, type StateFlow } from '../kit/flow'
import { orNull, type Scope } from '../kit/scope'
import { t } from '../ui/Texts'
import type { UserDatabase } from './db/UserDatabase'
import { ProfileEntity } from './db/UserDatabase'
import type { Prefs } from './Prefs'

/** The first picture in the picker, `Avatars.emoji[0]` of ui/Profiles.kt (kept here so this file needs nothing from the UI). */
const DEFAULT_AVATAR = 'art:bottts/01'

/** The people on this TV, and which of them is watching. There is always at least one. */
export class Profiles {
  static readonly MAX = 8
  static readonly MAX_NAME = 20

  private get dao() {
    return this.db.profiles()
  }

  /**
   * Every profile in the order they were put in, or else were made. Kotlin's is null until the database has answered; the
   * database is read before the app starts here, so this is a list from the first moment (empty until the
   * first profile is made on a first start).
   */
  readonly all: StateFlow<ProfileEntity[]>

  /** The one watching: the chosen profile, or the oldest one when that was never chosen or is gone (so another order never changes who is watching). */
  readonly active: StateFlow<ProfileEntity | null>

  constructor(
    private readonly db: UserDatabase,
    private readonly prefs: Prefs,
    scope: Scope,
    defaultAvatar: string = DEFAULT_AVATAR,
  ) {
    this.all = this.dao.observe()
    this.active = combineFlows(this.dao.observe(), prefs.profile, (list, id) => Profiles.watching(list, id))
    // Profile 1 is the one the data from before profiles belongs to.
    scope.launch(async () => {
      if ((await this.dao.count()) === 0) {
        await orNull(() => this.dao.insert(ProfileEntity({ id: 1, name: t('profile_default'), avatar: defaultAvatar, color: 0 })))
      }
    })
  }

  /** The active profile's id; waits for the database on a cold start. */
  id(): Promise<number> {
    return new Promise<number>((resolve) => {
      const now = this.active.value
      if (now) return resolve(now.id)
      const stop = this.active.subscribe((p) => {
        if (p) {
          stop()
          resolve(p.id)
        }
      })
    })
  }

  async ids(): Promise<number[]> {
    return this.dao.ids()
  }

  async select(id: number): Promise<void> {
    await this.prefs.saveProfile(id)
  }

  /** Saves [p] (a new one when its id is 0) and returns its id. */
  async save(p: ProfileEntity): Promise<number> {
    const clean = { ...p, name: p.name.trim().slice(0, Profiles.MAX_NAME), changedAt: Clock.after(p.changedAt) }
    if (clean.id === 0) return this.dao.insert(clean)
    await this.dao.update(clean)
    return clean.id
  }

  /** Puts a profile at [place] among the others, 1 being the first. The rest keeps its order, on every device of the household. */
  async move(id: number, place: number): Promise<void> {
    await this.db.withTransaction(async () => {
      const list = await this.dao.inOrder()
      // One time for all of them: of two orders made on two devices, the last one counts as a whole.
      const at = Clock.after(list.reduce((n, p) => Math.max(n, p.placedAt), 0))
      const order = Profiles.moved(list, id, place)
      for (let i = 0; i < order.length; i++) await this.dao.update({ ...order[i], place: i + 1, placedAt: at })
    })
  }

  /** The profile [id] of [list], or else the one made first, wherever it stands in the list. */
  static watching(list: ProfileEntity[], id: number | null): ProfileEntity | null {
    return list.find((p) => p.id === id) ?? sortedWith(list, compareBy<ProfileEntity>((p) => p.createdAt, (p) => p.id))[0] ?? null
  }

  /** [list] with the profile [id] at [place], 1 being the first. */
  static moved(list: ProfileEntity[], id: number, place: number): ProfileEntity[] {
    const me = list.find((p) => p.id === id)
    if (!me) return list
    const rest = list.filter((p) => p !== me)
    const at = Math.min(Math.max(place - 1, 0), rest.length)
    return rest.slice(0, at).concat([me], rest.slice(at))
  }

  /** [list] in the order of [ids]; a profile that is not in there (just made on another device) comes last. */
  static arranged(list: ProfileEntity[], ids: number[]): ProfileEntity[] {
    const known = ids.map((id) => list.find((p) => p.id === id)).filter((p): p is ProfileEntity => p !== undefined)
    return known.concat(list.filter((p) => ids.indexOf(p.id) < 0))
  }

  /** Removes a profile and everything it watched, saved and rated. The last profile cannot go. */
  async delete(id: number): Promise<void> {
    if ((await this.dao.count()) <= 1) return
    await this.db.withTransaction(async () => {
      const lib = this.db.library()
      const who = await this.dao.syncId(id)
      if (who !== null) await lib.noteRemoved({ profileId: 0, kind: 'profile', what: who, at: Clock.now() })
      await lib.clearRemoved(id)
      await lib.clearAllProgress(id)
      await lib.clearHidden(id)
      await lib.clearList(id)
      await lib.clearRatings(id)
      await lib.clearFavorites(id)
      await this.db.watched().clear(id)
      await this.dao.delete(id)
    })
  }
}
