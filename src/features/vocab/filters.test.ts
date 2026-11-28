import { expect, test } from 'vitest'
import type { TokenKind } from '../../ipc/bindings/TokenKind'
import { token } from '../../test/fixtures'
import { isHidden, type VocabFilters } from './filters'

const tok = (kind: TokenKind, jlpt: string | null = null) => token('x', { kind, jlpt })

const none = { hideJlptLevels: [], hideKinds: [] }

test('nothing hidden by default', () => {
  expect(isHidden(tok('word', 'N5'), none)).toBe(false)
  expect(isHidden(tok('grammar'), none)).toBe(false)
})

test('hides a kind', () => {
  const f: VocabFilters = { hideJlptLevels: [], hideKinds: ['grammar'] }
  expect(isHidden(tok('grammar'), f)).toBe(true)
  expect(isHidden(tok('word'), f)).toBe(false)
})

test('levels hide words with that level only', () => {
  const f = { hideJlptLevels: ['N5'], hideKinds: [] }
  expect(isHidden(tok('word', 'N5'), f)).toBe(true)
  expect(isHidden(tok('word', 'N3'), f)).toBe(false)
  expect(isHidden(tok('word', null), f)).toBe(false)
  expect(isHidden(tok('grammar', 'N5'), f)).toBe(false)
})
