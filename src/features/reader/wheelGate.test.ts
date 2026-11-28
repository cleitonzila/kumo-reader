import { expect, test } from 'vitest'
import { createWheelGate } from './wheelGate'

test('a swipe is one gesture until the wheel stream is idle for 150 ms', () => {
  const gate = createWheelGate()
  // momentum: events every 16 ms for over a second
  const fresh = Array.from({ length: 80 }, (_, i) => gate.isNewGesture(1000 + i * 16))
  expect(fresh.filter(Boolean)).toHaveLength(1)
  expect(fresh[0]).toBe(true)
  expect(gate.isNewGesture(1000 + 79 * 16 + 151)).toBe(true)
  expect(gate.isNewGesture(1000 + 79 * 16 + 160)).toBe(false)
})
