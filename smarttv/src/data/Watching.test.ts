import { describe, it, expect } from 'vitest'
import { CatalogUpdate, Watching, catalogUpdate } from './Watching'

/** The Watching and catalogUpdate parts of LighterSyncTest.kt (the fingerprint is tested with the database rows). */
describe('LighterSyncTest', () => {
  it('watchingCountsEveryOpenPlayer', () => {
    expect(Watching.active).toBe(false)
    Watching.started()
    Watching.started()
    expect(Watching.active).toBe(true)
    Watching.stopped()
    expect(Watching.active).toBe(true)
    Watching.stopped()
    expect(Watching.active).toBe(false)
    Watching.stopped() // never below zero: a stray stop does not hide the next player
    Watching.started()
    expect(Watching.active).toBe(true)
    Watching.stopped()
  })

  it('interruptsOnlyWhileWatching', () => {
    Watching.interruptIfActive() // nothing plays: no-op
    Watching.started()
    try {
      expect(() => Watching.interruptIfActive()).toThrow(Watching.Started)
    } finally {
      Watching.stopped()
    }
  })

  const hour = 3600_000
  const plan = (ageH: number, o: { reformat?: boolean; unfinished?: boolean; watching?: boolean; justOpened?: boolean } = {}) =>
    catalogUpdate(ageH * hour, o.reformat ?? false, o.unfinished ?? false, o.watching ?? false, o.justOpened ?? false)

  it('freshCatalogIsLeftAlone', () => {
    expect(plan(1)).toBe(CatalogUpdate.NOT_DUE)
    expect(plan(5, { justOpened: true })).toBe(CatalogUpdate.NOT_DUE)
    expect(plan(5, { watching: true })).toBe(CatalogUpdate.NOT_DUE)
  })

  it('dueCatalogWaitsForWatchingAndStart', () => {
    expect(plan(7)).toBe(CatalogUpdate.NOW)
    expect(plan(7, { watching: true })).toBe(CatalogUpdate.LATER)
    // The background job that was postponed in standby runs when the TV wakes, as the app opens.
    expect(plan(7, { justOpened: true })).toBe(CatalogUpdate.LATER)
    expect(plan(1, { reformat: true, justOpened: true })).toBe(CatalogUpdate.LATER)
    expect(plan(1, { reformat: true })).toBe(CatalogUpdate.NOW)
    expect(plan(1, { unfinished: true })).toBe(CatalogUpdate.NOW)
  })

  it('daysOldCatalogIsUpdatedAnyway', () => {
    // Live TV on for days without the app restarting: the catalog still gets updated.
    expect(plan(72, { watching: true })).toBe(CatalogUpdate.NOW_ANYWAY)
    expect(plan(100, { justOpened: true })).toBe(CatalogUpdate.NOW_ANYWAY)
    expect(plan(71, { watching: true })).toBe(CatalogUpdate.LATER)
  })

  // Not in the Kotlin tests: the waiting and the grace period are what the downloads rely on.
  it('awaitIdleReturnsAtOnceWhenNothingPlaysAndWaitsOtherwise', async () => {
    await Watching.awaitIdle()
    Watching.started()
    let released = false
    const waiting = Watching.awaitIdle().then(() => {
      released = true
    })
    await Promise.resolve()
    expect(released).toBe(false)
    Watching.stopped()
    await waiting
    expect(released).toBe(true)
  })

  it('justOpenedLastsOneMinute', () => {
    Watching.opened()
    expect(Watching.justOpened()).toBe(true)
    expect(Watching.justOpened(Watching.openedAt + Watching.START_GRACE_MS - 1)).toBe(true)
    expect(Watching.justOpened(Watching.openedAt + Watching.START_GRACE_MS)).toBe(false)
  })
})
