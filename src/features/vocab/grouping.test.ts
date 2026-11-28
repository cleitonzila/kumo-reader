import { expect, test } from 'vitest'
import type { TokenKind } from '../../ipc/bindings/TokenKind'
import { balloon, token, vocabPage } from '../../test/fixtures'
import type { VocabFilters } from './filters'
import { groupByBalloon } from './grouping'

const tok = (surface: string, kind: TokenKind, jlpt: string | null = null) =>
  token(surface, { kind, jlpt })

const page = vocabPage([
  balloon('b0', '家がボンッ!', [
    tok('家', 'word', 'N5'),
    tok('が', 'grammar'),
    tok('ボンッ', 'sfx'),
    tok('!', 'punct'),
  ]),
  balloon('b1', '', []),
  balloon('b2', '雨', [tok('雨', 'word', 'N5')]),
])

const none = { hideJlptLevels: [], hideKinds: [] }

test('one group per balloon with text, in reading order', () => {
  expect(groupByBalloon(page, none).map((g) => g.balloon.id)).toEqual(['b0', 'b2'])
})

test('punctuation is neither listed nor counted', () => {
  const [g] = groupByBalloon(page, none)
  expect(g.tokens.map((t) => t.surface)).toEqual(['家', 'が', 'ボンッ'])
  expect(g.hidden).toBe(0)
})

test('segments cover the sentence, hidden ones flagged', () => {
  const [g] = groupByBalloon(page, { hideJlptLevels: [], hideKinds: ['grammar'] })
  expect(g.segments).toEqual([
    { surface: '家', kind: 'word', hidden: false, index: 0 },
    { surface: 'が', kind: 'grammar', hidden: true, index: 1 },
    { surface: 'ボンッ', kind: 'sfx', hidden: false, index: 2 },
    { surface: '!', kind: 'punct', hidden: false, index: 3 },
  ])
  expect(g.tokens.map((t) => t.surface)).toEqual(['家', 'ボンッ'])
  expect(g.hidden).toBe(1)
})

test('segments are null when tokens do not match the text', () => {
  const odd = vocabPage([balloon('b0', '家が', [tok('家', 'word')])])
  expect(groupByBalloon(odd, none)[0].segments).toBeNull()
})

test('everything hidden: no tokens, hidden counts all', () => {
  const all: VocabFilters = { hideJlptLevels: ['N5'], hideKinds: ['grammar', 'sfx', 'name'] }
  const [g0, g2] = groupByBalloon(page, all)
  expect(g0.tokens).toEqual([])
  expect(g0.hidden).toBe(3)
  expect(g2.hidden).toBe(1)
})

test('segments carry their position in the balloon tokens', () => {
  const b = balloon('b0', 'aいb', [tok('a', 'word'), tok('い', 'grammar'), tok('b', 'punct')])
  const [g] = groupByBalloon(vocabPage([b]), none)
  expect(g.segments?.map((s) => s.index)).toEqual([0, 1, 2])
})
