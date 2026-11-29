import { expect, test } from 'vitest'
import { t } from '.'
import en from './en.json'

const strings = (o: object): string[] =>
  Object.values(o).flatMap((v) => (typeof v === 'string' ? [v] : strings(v)))

test('no UI copy uses emoji (icons come from lucide)', () => {
  for (const s of strings(en)) expect(s).not.toMatch(/\p{Extended_Pictographic}/u)
})

test('counters agree in number for zero, one and many', () => {
  expect(t('vocab.items', { count: 0 })).toBe('0 items')
  expect(t('vocab.items', { count: 1 })).toBe('1 item')
  expect(t('vocab.items', { count: 2 })).toBe('2 items')
  expect(t('vocab.hiddenItems', { count: 0 })).toBe('0 hidden')
  expect(t('vocab.hiddenItems', { count: 1 })).toBe('1 hidden')
  expect(t('vocab.hiddenItems', { count: 3 })).toBe('3 hidden')
  expect(t('open.booksAdded', { count: 1 })).toBe('1 book added')
  expect(t('open.booksAdded', { count: 3 })).toBe('3 books added')
})
