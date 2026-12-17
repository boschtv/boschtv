import 'fake-indexeddb/auto'
import { beforeAll, describe, expect, it } from 'vitest'
import { IDBFactory } from 'fake-indexeddb'
import { Scope } from '../kit/scope'
import { Texts } from '../ui/Texts'
import { ProfileEntity, UserDatabase } from './db/UserDatabase'
import { LiveChannel } from './LiveChannels'
import { LiveLibrary, on } from './LiveLibrary'
import { MemoryStorage, Prefs } from './Prefs'
import { Profiles } from './Profiles'
import { ChannelEntity, ProgrammeEntity } from './db/Entities'

beforeAll(() => Texts.init('en'))
const tick = () => new Promise((r) => setTimeout(r, 5))
const DAY = 86_400_000

async function make() {
  ;(globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory()
  const user = await UserDatabase.create()
  const prefs = new Prefs(new MemoryStorage())
  const profiles = new Profiles(user, prefs, new Scope())
  await tick()
  return { user, prefs, profiles, library: new LiveLibrary(user, profiles) }
}

const airing = (title: string, start = 1000, family = '0/npo1') => ({
  channelId: 1, channelName: 'NPO 1', logo: null, family, start, stop: start + 600, title, description: 'd', subtitle: 's',
  categories: null, genres: 0, episode: null, image: null, year: null,
})

describe('LiveLibrary', () => {
  it('turns a programme of one channel into an airing', () => {
    const copy = ChannelEntity({ id: 4, name: 'NPO 1 HD', search: 'npo 1 hd', logo: null, groupId: 'g', epgId: null, num: 1, sort: 1, archive: false, gen: 1 })
    const ch = new LiveChannel('0/npo1', 'NPO 1', 'logo.png', [copy], 1, [])
    const p = ProgrammeEntity({ channelId: 4, start: 5, stop: 9, title: 'Nieuws', description: 'x', genres: 8 })
    expect(on(p, ch)).toMatchObject({ channelId: 4, channelName: 'NPO 1', logo: 'logo.png', family: '0/npo1', start: 5, stop: 9, title: 'Nieuws', description: 'x', genres: 8 })
  })

  it('saves a programme to watch later and takes it away again', async () => {
    const { library } = await make()
    const a = airing('Film')
    await library.toggleLater(a)
    expect(library.isLater(await library.savedNow(), a)).toBe(true)
    expect(library.version.value).toBe(1)
    await library.toggleLater(a)
    expect(library.isLater(await library.savedNow(), a)).toBe(false)
  })

  it('follows a show by its title on every channel, ignoring case', async () => {
    const { library } = await make()
    await library.toggleFollow(airing('Pauw'))
    const saved = await library.savedNow()
    expect(library.isFollowed(saved, 'PAUW')).toBe(true)
    expect(library.isFollowed(saved, 'Other')).toBe(false)
    expect(saved[0]!.family).toBe('')
    await library.toggleFollow(airing('pauw', 5))
    expect(await library.savedNow()).toEqual([])
  })

  it('switches a reminder on and off, brings up the ones due and puts a dismissed one back', async () => {
    const { library } = await make()
    const now = Date.now()
    expect(await library.toggleReminder(airing('Soon', now + 30_000))).toBe(true)
    await library.toggleReminder(airing('Later', now + 3 * 3600_000))
    await library.toggleReminder(airing('Long gone', now - 20 * 60_000))
    const due = await library.dueReminders(60_000)
    expect(due.map((r) => r.title)).toEqual(['Soon'])
    // The one that started 20 minutes ago was pruned.
    expect((await library.reminded()).map((r) => r.title).sort()).toEqual(['Later', 'Soon'])
    await library.dismissReminder(due[0]!)
    expect((await library.reminded()).map((r) => r.title)).toEqual(['Later'])
    await library.restoreReminder(due[0]!)
    expect((await library.reminded()).length).toBe(2)
    expect(await library.toggleReminder(airing('Soon', now + 30_000))).toBe(false)
  })

  it('keeps each profile its own', async () => {
    const { library, profiles } = await make()
    await library.toggleLater(airing('Mine'))
    const other = await profiles.save(ProfileEntity({ name: 'Kid', avatar: 'k', color: 0 }))
    await profiles.select(other)
    expect(await library.savedNow()).toEqual([])
    expect(library.saved.value).toEqual([])
  })

  it('follows the active profile in its saved list', async () => {
    const { library, profiles } = await make()
    const seen: number[] = []
    const stop = library.saved.subscribe((l) => seen.push(l.length))
    await library.toggleLater(airing('A'))
    await tick()
    const other = await profiles.save(ProfileEntity({ name: 'Kid', avatar: 'k', color: 0 }))
    await profiles.select(other)
    await tick()
    stop()
    expect(seen[0]).toBe(1)
    expect(seen[seen.length - 1]).toBe(0)
  })

  it('lists the channels watched last once each, how long each was watched, and the shows watched for a while', async () => {
    const { library, user } = await make()
    const live = user.live()
    const now = Date.now()
    const watch = (family: string, title: string | null, start: number, minutes: number, updatedAt: number) =>
      live.saveWatch({ profileId: 1, family, channelName: family, title, start, watchedMs: minutes * 60_000, updatedAt })
    await watch('a', 'Serie', 100, 25, now - 3000)
    await watch('a', 'Serie', 200, 20, now - 2000)
    await watch('b', 'Nieuws', 300, 3, now - 1000)
    await watch('c', null, 0, 50, now - 5000)
    await watch('old', 'Old', 400, 90, now - 90 * DAY)
    expect((await library.recentChannels()).map((h) => h.family)).toEqual(['b', 'a', 'c'])
    expect((await library.recentChannels(2)).length).toBe(2)
    expect(await library.channelMinutes()).toEqual(new Map([['a', 45], ['b', 3], ['c', 50]]))
    expect(await library.watchedTitles()).toEqual(['Serie'])
    expect(await library.watchedTitles(21, 1)).toEqual(['Nieuws', 'Serie'])
    await library.forgetChannel('a')
    expect((await library.recentChannels()).map((h) => h.family)).toEqual(['b', 'c'])
  })

  it('drops saved programmes a week after they ended, never a followed show', async () => {
    const { library } = await make()
    const now = Date.now()
    await library.toggleLater({ ...airing('Old', now - 20 * DAY), stop: now - 19 * DAY })
    await library.toggleLater({ ...airing('Recent', now - 2 * DAY), stop: now - DAY })
    await library.toggleFollow(airing('Show'))
    await library.prune()
    expect((await library.savedNow()).map((s) => s.title).sort()).toEqual(['Recent', 'Show'])
  })
})
