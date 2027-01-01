// LiveActivity's keys per state (LiveActivity.kt's dispatchKeyEvent): what OK, Back, the arrows, the
// numbers and the media keys do with nothing open, with the playback bar up, behind live, in the guide,
// in a panel and while a clip plays. The session is a stand-in that records what it was asked.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '../App'
import { LiveChannel } from '../data/LiveChannels'
import { Key, type KeyEvent } from '../kit/keys'
import { GROUP_ALL, LiveState } from './LiveSession'
import { LiveActivity, LiveNote, LivePanel, SettingsPage } from './LiveActivity'

const channels = [1, 2, 3, 4].map((n) => new LiveChannel('f' + n, 'Channel ' + n, null, [], n, []))

let session: ReturnType<typeof fakeSession>

function fakeSession() {
  const state = new LiveState()
  state.zapList.value = channels
  state.current.value = channels[1] as LiveChannel
  return {
    state,
    tune: vi.fn((ch: LiveChannel) => {
      state.current.value = ch
    }),
    togglePause: vi.fn(),
    resume: vi.fn(),
    skip: vi.fn(),
    goLive: vi.fn(),
    toggleSubtitles: vi.fn(),
    nextAudio: vi.fn(),
    channelsOf: vi.fn(async () => channels),
    picture: vi.fn(),
    mute: vi.fn(),
    release: vi.fn(),
  }
}

function make(): LiveActivity {
  const a = new LiveActivity()
  vi.spyOn(a, 'finish').mockImplementation(() => {})
  return a
}

const ev = (key: Key, action: 'down' | 'up' = 'down', repeatCount = 0): KeyEvent => ({ key, action, repeatCount, eventTime: 0, keyCode: 0 , native: null})

/** A press and its release. */
function press(a: LiveActivity, key: Key): void {
  a.dispatchKeyEvent(ev(key))
  a.dispatchKeyEvent(ev(key, 'up'))
}

beforeEach(() => {
  vi.useFakeTimers()
  session = fakeSession()
  App.container = { liveSession: session, library: { toggleFavorite: vi.fn(async () => {}) } } as unknown as typeof App.container
})

afterEach(() => {
  vi.useRealTimers()
})

describe('with nothing open, watching live', () => {
  it('Down is the next channel, Up the one before, round the ends', () => {
    const a = make()
    press(a, Key.DPAD_DOWN)
    expect(session.tune).toHaveBeenLastCalledWith(channels[2])
    expect(a.ui.banner.value).toBe(true)
    press(a, Key.DPAD_UP)
    press(a, Key.DPAD_UP)
    expect(session.tune).toHaveBeenLastCalledWith(channels[0])
    press(a, Key.DPAD_UP)
    expect(session.tune).toHaveBeenLastCalledWith(channels[3])
    press(a, Key.CHANNEL_UP)
    expect(session.tune).toHaveBeenLastCalledWith(channels[0])
  })

  it('a short OK brings up the bar on release; held, it opens the settings and the bar stays away', () => {
    const a = make()
    a.dispatchKeyEvent(ev(Key.DPAD_CENTER))
    expect(a.ui.bar.value).toBe(false)
    a.dispatchKeyEvent(ev(Key.DPAD_CENTER, 'up'))
    expect(a.ui.bar.value).toBe(true)
    expect(a.barOnPlay).toBe(true)

    const b = make()
    b.dispatchKeyEvent(ev(Key.DPAD_CENTER))
    vi.advanceTimersByTime(600)
    expect(b.ui.panel.value).toBe(LivePanel.SETTINGS)
    // The held OK's repeats and release are not for the settings.
    expect(b.dispatchKeyEvent(ev(Key.DPAD_CENTER, 'down', 5))).toBe(true)
    b.dispatchKeyEvent(ev(Key.DPAD_CENTER, 'up'))
    expect(b.ui.bar.value).toBe(false)
    expect(b.ui.panel.value).toBe(LivePanel.SETTINGS)
  })

  it('a held OK that repeats opens the settings without waiting', () => {
    const a = make()
    a.dispatchKeyEvent(ev(Key.DPAD_CENTER))
    a.dispatchKeyEvent(ev(Key.DPAD_CENTER, 'down', 1))
    expect(a.ui.panel.value).toBe(LivePanel.NONE)
    a.dispatchKeyEvent(ev(Key.DPAD_CENTER, 'down', 2))
    expect(a.ui.panel.value).toBe(LivePanel.SETTINGS)
  })

  it('Left opens the channel list, Right the guide on the channel playing', () => {
    const a = make()
    press(a, Key.DPAD_LEFT)
    expect(a.ui.panel.value).toBe(LivePanel.CHANNELS)
    press(a, Key.BACK)
    expect(a.ui.panel.value).toBe(LivePanel.NONE)
    press(a, Key.DPAD_RIGHT)
    expect(a.ui.panel.value).toBe(LivePanel.GUIDE)
    expect(a.ui.grid.row.value).toBe(1)
  })

  it('Back hides the banner first, then leaves; its release does nothing', () => {
    const a = make()
    a.ui.banner.value = true
    a.dispatchKeyEvent(ev(Key.BACK))
    expect(a.ui.banner.value).toBe(false)
    expect(a.dispatchKeyEvent(ev(Key.BACK, 'up'))).toBe(true)
    expect(a.finish).not.toHaveBeenCalled()
    press(a, Key.BACK)
    expect(a.finish).toHaveBeenCalledTimes(1)
  })

  it('number keys gather for 1.4 seconds, then tune the channel with that number', async () => {
    const a = make()
    press(a, Key.NUM_3)
    expect(a.ui.digits.value).toBe('3')
    vi.advanceTimersByTime(1300)
    press(a, Key.NUM_1)
    expect(a.ui.digits.value).toBe('31')
    await vi.advanceTimersByTimeAsync(1500)
    // No channel 31: nothing changes.
    expect(session.tune).not.toHaveBeenCalled()
    expect(a.ui.digits.value).toBe('')
    press(a, Key.NUM_4)
    await vi.advanceTimersByTimeAsync(1500)
    expect(session.tune).toHaveBeenLastCalledWith(channels[3], true)
  })

  it('a number outside the list zapped switches the list to all channels', async () => {
    const a = make()
    session.state.zapGroup.value = 'films'
    session.state.zapList.value = [channels[1] as LiveChannel]
    press(a, Key.NUM_1)
    await vi.advanceTimersByTimeAsync(1500)
    expect(session.state.zapGroup.value).toBe(GROUP_ALL)
    expect(session.state.zapList.value).toEqual(channels)
  })

  it('play/pause pauses and shows the bar; rewind skips back; fast forward does nothing at live', () => {
    const a = make()
    press(a, Key.MEDIA_PLAY_PAUSE)
    expect(session.togglePause).toHaveBeenCalledTimes(1)
    expect(a.ui.bar.value).toBe(true)
    a.ui.bar.value = false
    press(a, Key.MEDIA_FAST_FORWARD)
    expect(session.skip).not.toHaveBeenCalled()
    press(a, Key.MEDIA_REWIND)
    expect(session.skip).toHaveBeenCalledWith(-30_000)
  })

  it('keys that do the same everywhere: info, guide, menu, the colour keys, last channel, stop', () => {
    const a = make()
    press(a, Key.INFO)
    expect(a.ui.panel.value).toBe(LivePanel.INFO)
    press(a, Key.INFO)
    expect(a.ui.panel.value).toBe(LivePanel.NONE)
    press(a, Key.GUIDE)
    expect(a.ui.panel.value).toBe(LivePanel.GUIDE)
    press(a, Key.MENU)
    expect(a.ui.panel.value).toBe(LivePanel.SETTINGS)
    press(a, Key.PROG_YELLOW)
    expect(a.ui.page.value).toBe(SettingsPage.SOUND)
    press(a, Key.PROG_BLUE)
    expect(a.ui.page.value).toBe(SettingsPage.SIZE)
    press(a, Key.CAPTIONS)
    expect(session.toggleSubtitles).toHaveBeenCalled()
    session.state.previous.value = channels[0] as LiveChannel
    press(a, Key.LAST_CHANNEL)
    expect(session.tune).toHaveBeenLastCalledWith(channels[0], true)
    press(a, Key.MEDIA_STOP)
    expect(a.finish).toHaveBeenCalled()
  })
})

describe('behind live or in a replay', () => {
  it('Left and Right skip 30 seconds instead of opening lists, Up and Down do not zap, Back goes live', () => {
    const a = make()
    session.state.behind.value = true
    press(a, Key.DPAD_LEFT)
    expect(session.skip).toHaveBeenLastCalledWith(-30_000)
    press(a, Key.DPAD_RIGHT)
    expect(session.skip).toHaveBeenLastCalledWith(30_000)
    expect(a.ui.panel.value).toBe(LivePanel.NONE)
    a.ui.bar.value = false
    press(a, Key.DPAD_DOWN)
    expect(session.tune).not.toHaveBeenCalled()
    press(a, Key.BACK)
    expect(session.goLive).toHaveBeenCalledTimes(1)
    expect(a.finish).not.toHaveBeenCalled()
  })
})

describe('the playback bar', () => {
  it('on Play, Left and Right skip; Back closes it, and paused behind live goes live too', () => {
    const a = make()
    a.ui.bar.value = true
    a.barOnPlay = true
    press(a, Key.DPAD_LEFT)
    expect(session.skip).toHaveBeenLastCalledWith(-30_000)
    press(a, Key.BACK)
    expect(a.ui.bar.value).toBe(false)
    expect(session.goLive).not.toHaveBeenCalled()
    session.state.paused.value = true
    session.state.behind.value = true
    a.ui.bar.value = true
    press(a, Key.BACK)
    expect(a.ui.bar.value).toBe(false)
    expect(session.goLive).toHaveBeenCalledTimes(1)
  })

  it('playing behind live, Back only puts it away; the next Back goes live', () => {
    const a = make()
    session.state.behind.value = true
    a.ui.bar.value = true
    press(a, Key.BACK)
    expect(a.ui.bar.value).toBe(false)
    expect(session.goLive).not.toHaveBeenCalled()
    press(a, Key.BACK)
    expect(session.goLive).toHaveBeenCalledTimes(1)
    expect(a.finish).not.toHaveBeenCalled()
  })

  it('goes away by itself behind live too, and stays while paused', async () => {
    const a = make()
    session.state.behind.value = true
    press(a, Key.DPAD_LEFT)
    expect(a.ui.bar.value).toBe(true)
    await vi.advanceTimersByTimeAsync(6_100)
    expect(a.ui.bar.value).toBe(false)
    session.state.paused.value = true
    a.showBar()
    await vi.advanceTimersByTimeAsync(30_000)
    expect(a.ui.bar.value).toBe(true)
  })

  it('channel keys behind live are swallowed: zapping would lose your place', () => {
    const a = make()
    session.state.behind.value = true
    a.ui.bar.value = true
    expect(a.dispatchKeyEvent(ev(Key.CHANNEL_UP))).toBe(true)
    expect(session.tune).not.toHaveBeenCalled()
    expect(a.ui.bar.value).toBe(true)
  })
})

describe('the guide', () => {
  it('arrows move the selection, Back closes it', () => {
    const a = make()
    press(a, Key.GUIDE)
    const g = a.ui.grid
    press(a, Key.DPAD_DOWN)
    expect(g.row.value).toBe(2)
    press(a, Key.CHANNEL_DOWN)
    expect(g.row.value).toBe(0)
    const before = g.cursor.value
    press(a, Key.DPAD_RIGHT)
    expect(g.cursor.value).toBeGreaterThan(before)
    press(a, Key.BACK)
    expect(a.ui.panel.value).toBe(LivePanel.NONE)
    expect(a.finish).not.toHaveBeenCalled()
  })

  it('OK on what is on now (or an empty guide) tunes that row and closes the guide', () => {
    const a = make()
    press(a, Key.GUIDE)
    press(a, Key.DPAD_DOWN)
    press(a, Key.DPAD_CENTER)
    expect(a.ui.panel.value).toBe(LivePanel.NONE)
    expect(session.tune).toHaveBeenLastCalledWith(channels[2], true)
  })

  it('OK on what is coming opens what can be done with it; Back closes only that', () => {
    const a = make()
    press(a, Key.GUIDE)
    const g = a.ui.grid
    const now = Date.now()
    g.put('f2', [{ channelId: 2, start: now + 3_600_000, stop: now + 7_200_000, title: 'Later', description: null, subtitle: null, categories: null, genres: 0, episode: null, image: null, year: null, source: 0 }])
    g.cursor.value = now + 3_700_000
    press(a, Key.DPAD_CENTER)
    expect(a.ui.actions.value?.[1].title).toBe('Later')
    press(a, Key.BACK)
    expect(a.ui.actions.value).toBeNull()
    expect(a.ui.panel.value).toBe(LivePanel.GUIDE)
  })
})

describe('panels', () => {
  it('Back on a settings page goes to the main page first, then closes', () => {
    const a = make()
    a.open(LivePanel.SETTINGS, SettingsPage.VERSION)
    press(a, Key.BACK)
    expect(a.ui.panel.value).toBe(LivePanel.SETTINGS)
    expect(a.ui.page.value).toBe(SettingsPage.MAIN)
    press(a, Key.BACK)
    expect(a.ui.panel.value).toBe(LivePanel.NONE)
  })

  it('a note with something to do takes OK on release; Back closes it', () => {
    const a = make()
    const action = vi.fn()
    a.ui.note.value = new LiveNote('Saved', '2 moments', action)
    a.dispatchKeyEvent(ev(Key.DPAD_CENTER))
    expect(action).not.toHaveBeenCalled()
    a.dispatchKeyEvent(ev(Key.DPAD_CENTER, 'up'))
    expect(action).toHaveBeenCalledTimes(1)
    expect(a.ui.note.value).toBeNull()
    expect(a.ui.bar.value).toBe(false)
    a.ui.note.value = new LiveNote('Saved', '', action)
    press(a, Key.BACK)
    expect(a.ui.note.value).toBeNull()
    expect(a.finish).not.toHaveBeenCalled()
  })
})
