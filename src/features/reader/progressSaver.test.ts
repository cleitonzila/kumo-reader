import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createProgressSaver } from './progressSaver'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

test('saver coalesces rapid changes into one save after 1 s', () => {
  const save = vi.fn(async (_page: number) => {})
  const s = createProgressSaver(save)
  for (const p of [2, 3, 4, 5]) {
    s.onPage(p)
    vi.advanceTimersByTime(75)
  }
  expect(save).not.toHaveBeenCalled()
  vi.advanceTimersByTime(1000)
  expect(save).toHaveBeenCalledTimes(1)
  expect(save).toHaveBeenCalledWith(5)
})

test('flush saves the pending page immediately, once', async () => {
  const save = vi.fn(async (_page: number) => {})
  const s = createProgressSaver(save)
  s.onPage(8)
  await s.flush()
  expect(save).toHaveBeenCalledWith(8)
  vi.advanceTimersByTime(2000)
  await s.flush()
  expect(save).toHaveBeenCalledTimes(1)
})

test('continuous turns still save within 1 s of the first change', () => {
  const save = vi.fn(async (_page: number) => {})
  const s = createProgressSaver(save)
  for (let p = 2; p <= 20; p++) {
    s.onPage(p)
    vi.advanceTimersByTime(100)
  }
  expect(save).toHaveBeenCalled()
  expect(save.mock.calls[0][0]).toBeLessThanOrEqual(11)
})
