import { useState } from 'react'
import type { Asking, Details, HouseholdState, OwnDevice } from '../../data/household/Household'
import { useFlow, useLaunched, useLatest, useScope } from '../../kit/hooks'
import { useContainer } from '../Components'
import { t } from '../Texts'

/** "Your devices" in Settings, without its looks: the TV and the phone each draw it in their own way. */
export interface DevicesModel {
  state: HouseholdState
  /** Null: not read yet, or no connection. */
  details: Details | null
  asking: Asking[]
  /** The code just made: shown once. */
  code: string | null
  /** What went wrong with the last button. */
  note: string | null
  allow(a: Asking): void
  refuse(a: Asking): void
  remove(d: OwnDevice): void
  makeCode(): void
  stop(): void
  erase(): void
}

export function useDevices(): DevicesModel {
  const { household } = useContainer()
  const scope = useScope()
  const state = useFlow(household.state)
  const asking = useFlow(household.asking)
  const [details, setDetails] = useState<Details | null>(null)
  const [code, setCode] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const on = state.on
  const read = async () => {
    const d = await household.details().catch(() => null)
    if (d) setDetails(d)
  }
  const latest = useLatest(read)
  useLaunched(async (s) => {
    setDetails(null)
    setCode(null)
    if (!on) return
    household.watchAsking(s)
    await latest.current()
  }, [on])
  const act = (fn: () => Promise<unknown>) => {
    setNote(null)
    scope.launch(async () => {
      try {
        await fn()
      } catch (e) {
        // Out of the household by now: the page says so itself.
        if (household.on) setNote(t('devices_offline'))
      }
    })
  }
  return {
    state, details, asking, code, note,
    allow: (a) =>
      act(async () => {
        await household.approve(a)
        // It fetches its key within a few seconds, and is on the list from then on.
        scope.launch(async (s) => {
          for (const wait of [1_000, 3_000, 5_000]) {
            await s.delay(wait)
            if (household.on) await latest.current()
          }
        })
      }),
    refuse: (a) => act(() => household.refuse(a)),
    remove: (d) =>
      act(async () => {
        await household.remove(d.id)
        await latest.current()
      }),
    makeCode: () => act(async () => setCode(await household.newRecoveryCode())),
    stop: () => act(() => household.stop()),
    erase: () => act(() => household.erase()),
  }
}

/** How it is going, in one line. */
export function stateText(s: HouseholdState, time: (ms: number) => string): string | null {
  if (!s.on) return s.removed ? t('devices_removed') : null
  if (s.problem === 'full') return t('devices_full')
  if (s.problem === 'offline') return t('devices_waiting')
  return s.syncedAt > 0 ? t('devices_synced', time(s.syncedAt)) : t('devices_loading')
}
