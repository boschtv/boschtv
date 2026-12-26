import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { afterStep, dropStep, finishStep } from './afterStep'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => {
  finishStep()
  vi.useRealTimers()
})

test('the work waits, and is done once by itself', () => {
  const job = vi.fn()
  afterStep('a', job)
  expect(job).not.toHaveBeenCalled()
  vi.runAllTimers()
  expect(job).toHaveBeenCalledTimes(1)
})

test('the next key finds it done', () => {
  const job = vi.fn()
  afterStep('a', job)
  finishStep()
  expect(job).toHaveBeenCalledTimes(1)
  vi.runAllTimers()
  expect(job).toHaveBeenCalledTimes(1)
})

test('a later job of the same owner takes the place of the one that waits; others stay', () => {
  const said: string[] = []
  afterStep('a', () => said.push('a1'))
  afterStep('b', () => said.push('b'))
  afterStep('a', () => said.push('a2'))
  vi.runAllTimers()
  expect(said).toEqual(['b', 'a2'])
})

test('nothing is done for an owner that is gone, and the next work still runs', () => {
  const gone = vi.fn()
  const next = vi.fn()
  afterStep('a', gone)
  dropStep('a')
  afterStep('b', next)
  vi.runAllTimers()
  expect(gone).not.toHaveBeenCalled()
  expect(next).toHaveBeenCalledTimes(1)
})

test('work asked for while the work runs gets a turn of its own', () => {
  const second = vi.fn()
  afterStep('a', () => afterStep('a', second))
  finishStep()
  expect(second).not.toHaveBeenCalled()
  vi.runAllTimers()
  expect(second).toHaveBeenCalledTimes(1)
})
