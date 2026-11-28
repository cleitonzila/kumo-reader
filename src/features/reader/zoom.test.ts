import { expect, test } from 'vitest'
import { clampZoom, fitScale, scrollOrTurn, zoomAt } from './zoom'

const page = { w: 1600, h: 2400 }
const view = { w: 1920, h: 1080 }

test('fitScale for each fit', () => {
  expect(fitScale(page, view, 'window', 1)).toBeCloseTo(1080 / 2400)
  expect(fitScale(page, view, 'width', 1)).toBeCloseTo(1920 / 1600)
  expect(fitScale(page, view, 'height', 1)).toBeCloseTo(1080 / 2400)
  expect(fitScale(page, view, 'original', 1)).toBe(1)
  expect(fitScale(page, view, 'original', 2)).toBe(0.5)
})

test('fitScale of a wide page in a tall view fits the width', () => {
  expect(fitScale({ w: 3000, h: 1000 }, { w: 1000, h: 1000 }, 'window', 1)).toBeCloseTo(1 / 3)
})

test('zoom is clamped to 25%..800% of the fit', () => {
  expect(clampZoom(0.1)).toBe(0.25)
  expect(clampZoom(9)).toBe(8)
  expect(clampZoom(1.5)).toBe(1.5)
})

test('zoomAt keeps the point under the pointer fixed', () => {
  const pan = { x: 100, y: 40 }
  const pointer = { x: 300, y: 200 }
  const next = zoomAt(1, 2, pan, pointer)
  const before = { x: (pan.x + pointer.x) / 1, y: (pan.y + pointer.y) / 1 }
  const after = { x: (next.x + pointer.x) / 2, y: (next.y + pointer.y) / 2 }
  expect(after.x).toBeCloseTo(before.x)
  expect(after.y).toBeCloseTo(before.y)
})

test('scrollOrTurn scrolls until the edge, then turns', () => {
  expect(scrollOrTurn(200, 800, 100)).toBe('scroll')
  expect(scrollOrTurn(800, 800, 100)).toBe('turn')
  expect(scrollOrTurn(0, 800, -100)).toBe('turn')
  expect(scrollOrTurn(0, 800, 100)).toBe('scroll')
  expect(scrollOrTurn(0, 0, 100)).toBe('turn')
})
