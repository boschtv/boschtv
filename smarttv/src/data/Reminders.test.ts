import 'fake-indexeddb/auto'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { IDBFactory } from 'fake-indexeddb'
import { Scope } from '../kit/scope'
import { Texts } from '../ui/Texts'
import { AppDatabase } from './db/AppDatabase'
import { ChannelEntity } from './db/Entities'
import { UserDatabase } from './db/UserDatabase'
import { LiveChannels } from './LiveChannels'
import { LiveLibrary } from './LiveLibrary'
import { Notices } from './Notices'
import { MemoryStorage, Prefs } from './Prefs'
import { Profiles } from './Profiles'
import { Reminders } from './Reminders'

vi.mock('../player/Timeline', () => ({ hm: (ms: number) => 'at ' + ms }))

beforeAll(() => Texts.init('en'))
const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms))

async function make() {
  ;(globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory()
  const db = await AppDatabase.create(900, { saveDelayMs: 0 })
  const user = await UserDatabase.create()
  await db.channels().insertChannels([ChannelEntity({ id: 1, name: 'NPO 1', search: 'npo 1', logo: null, groupId: 'g', epgId: null, num: 1, sort: 1, archive: false, gen: 1, family: '0/npo1' })])
  const prefs = new Prefs(new MemoryStorage())
  const scope = new Scope()
  const profiles = new Profiles(user, prefs, scope)
  const library = new LiveLibrary(user, profiles)
  const live = new LiveChannels(db, user, prefs)
  const notices = new Notices(prefs, scope)
  const reminders = new Reminders(library, live, scope, notices)
  return { library, reminders, notices, scope }
}

const airing = (family: string, start: number) => ({
  channelId: 1, channelName: 'NPO 1', logo: null, family, start, stop: start + 3600_000, title: 'Journaal', description: null, subtitle: null,
  categories: null, genres: 0, episode: null, image: null, year: null,
})

describe('Reminders', () => {
  it('brings a reminder up when it is due, tells the notices, and does not bring it back once done', async () => {
    const { library, reminders, notices, scope } = await make()
    await tick()
    await library.toggleReminder(airing('0/npo1', Date.now() + 30_000))
    reminders.start()
    await tick()
    const due = reminders.due.value!
    expect(due.reminder.title).toBe('Journaal')
    expect(due.channel.name).toBe('NPO 1')
    expect(notices.list.value.map((n) => [n.title, n.line, n.family])).toEqual([['Journaal', expect.stringContaining('NPO 1 · at '), '0/npo1']])
    reminders.done()
    expect(reminders.due.value).toBeNull()
    await tick()
    expect(await library.reminded()).toEqual([])
    scope.cancel()
  })

  it('drops a reminder for a channel that is gone, and leaves one that is far off', async () => {
    const { library, reminders, scope } = await make()
    await tick()
    await library.toggleReminder(airing('0/gone', Date.now() + 10_000))
    await library.toggleReminder(airing('0/npo1', Date.now() + 3600_000))
    reminders.start()
    await tick()
    expect(reminders.due.value).toBeNull()
    expect((await library.reminded()).map((r) => r.family)).toEqual(['0/npo1'])
    scope.cancel()
  })
})
