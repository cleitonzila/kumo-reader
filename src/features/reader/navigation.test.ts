import { describe, expect, test } from 'vitest'
import { clickZone, keyToCommand, navReducer, type NavState } from './navigation'

const at = (page: number, pageCount = 10, atEnd = false): NavState => ({ page, pageCount, atEnd })

describe('navReducer', () => {
  test('next and prev move one page', () => {
    expect(navReducer(at(3), { type: 'next' })).toEqual(at(4))
    expect(navReducer(at(3), { type: 'prev' })).toEqual(at(2))
    expect(navReducer(at(1), { type: 'prev' })).toEqual(at(1))
  })

  test('next on the last page shows the end panel; prev hides it', () => {
    const end = navReducer(at(10), { type: 'next' })
    expect(end).toEqual(at(10, 10, true))
    expect(navReducer(end, { type: 'next' })).toEqual(end)
    expect(navReducer(end, { type: 'prev' })).toEqual(at(10))
  })

  test('first, last and goto clamp and clear the end panel', () => {
    expect(navReducer(at(10, 10, true), { type: 'first' })).toEqual(at(1))
    expect(navReducer(at(3), { type: 'last' })).toEqual(at(10))
    expect(navReducer(at(3), { type: 'goto', page: 0 })).toEqual(at(1))
    expect(navReducer(at(3), { type: 'goto', page: 999 })).toEqual(at(10))
    expect(navReducer(at(3), { type: 'goto', page: 7 })).toEqual(at(7))
  })

  test('clamps at bounds under repeated next', () => {
    let s = at(1)
    for (let i = 0; i < 50; i++) s = navReducer(s, { type: 'next' })
    expect(s).toEqual(at(10, 10, true))
  })
})

describe('clickZone', () => {
  test('thirds in ltr', () => {
    expect(clickZone(90, 100, 'ltr')).toBe('forward')
    expect(clickZone(10, 100, 'ltr')).toBe('back')
    expect(clickZone(50, 100, 'ltr')).toBe('center')
  })
  test('mirrored in rtl', () => {
    expect(clickZone(90, 100, 'rtl')).toBe('back')
    expect(clickZone(10, 100, 'rtl')).toBe('forward')
  })
})

describe('keyToCommand', () => {
  const k = (
    key: string,
    mods: Partial<{
      shiftKey: boolean
      metaKey: boolean
      ctrlKey: boolean
      inTextField: boolean
    }> = {},
  ) => ({
    key,
    shiftKey: false,
    metaKey: false,
    ctrlKey: false,
    inTextField: false,
    ...mods,
  })

  test('arrows follow the reading direction', () => {
    expect(keyToCommand(k('ArrowRight'), 'ltr', false)).toEqual({ type: 'next' })
    expect(keyToCommand(k('ArrowLeft'), 'ltr', false)).toEqual({ type: 'prev' })
    expect(keyToCommand(k('ArrowLeft'), 'rtl', false)).toEqual({ type: 'next' })
    expect(keyToCommand(k('ArrowRight'), 'rtl', false)).toEqual({ type: 'prev' })
  })

  test('space, page keys, home and end', () => {
    expect(keyToCommand(k(' '), 'ltr', false)).toBe('scrollForward')
    expect(keyToCommand(k(' ', { shiftKey: true }), 'ltr', false)).toBe('scrollBack')
    expect(keyToCommand(k('PageDown'), 'rtl', false)).toEqual({ type: 'next' })
    expect(keyToCommand(k('PageUp'), 'rtl', false)).toEqual({ type: 'prev' })
    expect(keyToCommand(k('Home'), 'ltr', false)).toEqual({ type: 'first' })
    expect(keyToCommand(k('End'), 'ltr', false)).toEqual({ type: 'last' })
  })

  test('fullscreen, escape, fit, direction', () => {
    expect(keyToCommand(k('f'), 'ltr', false)).toBe('toggleFullscreen')
    expect(keyToCommand(k('F11'), 'ltr', false)).toBe('toggleFullscreen')
    expect(keyToCommand(k('f', { ctrlKey: true, metaKey: true }), 'ltr', true)).toBe(
      'toggleFullscreen',
    )
    expect(keyToCommand(k('Escape'), 'ltr', false)).toBe('escape')
    expect(keyToCommand(k('a'), 'ltr', false)).toBe('cycleFit')
    expect(keyToCommand(k('r'), 'ltr', false)).toBe('toggleDirection')
  })

  test('platform modifier shortcuts', () => {
    expect(keyToCommand(k('g', { ctrlKey: true }), 'ltr', false)).toBe('gotoDialog')
    expect(keyToCommand(k('g', { metaKey: true }), 'ltr', true)).toBe('gotoDialog')
    expect(keyToCommand(k('g', { ctrlKey: true }), 'ltr', true)).toBeNull()
    expect(keyToCommand(k('=', { ctrlKey: true }), 'ltr', false)).toBe('zoomIn')
    expect(keyToCommand(k('+', { metaKey: true }), 'ltr', true)).toBe('zoomIn')
    expect(keyToCommand(k('-', { ctrlKey: true }), 'ltr', false)).toBe('zoomOut')
    expect(keyToCommand(k('0', { metaKey: true }), 'ltr', true)).toBe('zoomReset')
  })

  test('single keys with a modifier, or inside a text field, do nothing', () => {
    expect(keyToCommand(k('a', { ctrlKey: true }), 'ltr', false)).toBeNull()
    expect(keyToCommand(k('r', { metaKey: true }), 'ltr', true)).toBeNull()
    expect(keyToCommand(k('ArrowRight', { inTextField: true }), 'ltr', false)).toBeNull()
    expect(keyToCommand(k('f', { inTextField: true }), 'ltr', false)).toBeNull()
    expect(keyToCommand(k('Escape', { inTextField: true }), 'ltr', false)).toBe('escape')
    expect(keyToCommand(k('x'), 'ltr', false)).toBeNull()
  })
})

test('v toggles vocab', () => {
  const k = (over: Partial<Parameters<typeof keyToCommand>[0]> = {}) =>
    keyToCommand(
      { key: 'v', shiftKey: false, metaKey: false, ctrlKey: false, inTextField: false, ...over },
      'ltr',
      true,
    )
  expect(k()).toBe('toggleVocab')
  expect(k({ key: 'V', shiftKey: true })).toBe('toggleVocab')
  expect(k({ metaKey: true })).toBeNull()
  expect(k({ ctrlKey: true })).toBeNull()
  expect(k({ inTextField: true })).toBeNull()
})
