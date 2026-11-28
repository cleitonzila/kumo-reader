import { afterEach, beforeEach, expect, test } from 'vitest'
import { installBrowserGuards } from './browserGuards'

let uninstall: () => void
beforeEach(() => {
  uninstall = installBrowserGuards(window)
})
afterEach(() => uninstall())

function key(init: KeyboardEventInit): KeyboardEvent {
  const e = new KeyboardEvent('keydown', { ...init, cancelable: true, bubbles: true })
  document.body.dispatchEvent(e)
  return e
}

test.each([
  ['F5 reload', { key: 'F5' }],
  ['ctrl+r reload', { key: 'r', ctrlKey: true }],
  ['cmd+r reload', { key: 'r', metaKey: true }],
  ['print', { key: 'p', ctrlKey: true }],
  ['find in page', { key: 'f', metaKey: true }],
  ['page zoom in', { key: '=', ctrlKey: true }],
  ['page zoom out', { key: '-', metaKey: true }],
  ['page zoom reset', { key: '0', ctrlKey: true }],
])('blocks the browser default for %s', (_name, init) => {
  expect(key(init).defaultPrevented).toBe(true)
})

test('leaves ordinary keys alone', () => {
  expect(key({ key: 'ArrowRight' }).defaultPrevented).toBe(false)
  expect(key({ key: 'f' }).defaultPrevented).toBe(false)
})

test('blocks the default context menu', () => {
  const e = new MouseEvent('contextmenu', { cancelable: true, bubbles: true })
  document.body.dispatchEvent(e)
  expect(e.defaultPrevented).toBe(true)
})

test('blocks ctrl+wheel page zoom', () => {
  const e = new WheelEvent('wheel', { ctrlKey: true, cancelable: true, bubbles: true })
  document.body.dispatchEvent(e)
  expect(e.defaultPrevented).toBe(true)
})
