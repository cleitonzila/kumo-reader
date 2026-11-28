import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { useAutoHide } from './useAutoHide'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

test('controls hide 2.5 s after the last interaction', () => {
  const { result } = renderHook(() => useAutoHide())
  expect(result.current.visible).toBe(true)
  act(() => vi.advanceTimersByTime(2499))
  expect(result.current.visible).toBe(true)
  act(() => vi.advanceTimersByTime(1))
  expect(result.current.visible).toBe(false)
  act(() => result.current.poke())
  expect(result.current.visible).toBe(true)
  act(() => vi.advanceTimersByTime(2500))
  expect(result.current.visible).toBe(false)
})

test('pinned controls stay visible, and hide 2.5 s after unpinning', () => {
  const { result } = renderHook(() => useAutoHide())
  act(() => result.current.pin(true))
  act(() => vi.advanceTimersByTime(10000))
  expect(result.current.visible).toBe(true)
  act(() => result.current.pin(false))
  act(() => vi.advanceTimersByTime(2500))
  expect(result.current.visible).toBe(false)
})

test('toggle hides at once and shows again', () => {
  const { result } = renderHook(() => useAutoHide())
  act(() => result.current.toggle())
  expect(result.current.visible).toBe(false)
  act(() => result.current.toggle())
  expect(result.current.visible).toBe(true)
})
