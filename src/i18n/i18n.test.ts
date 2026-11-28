import { expect, test } from 'vitest'
import { t } from '.'
import ptBR from './pt-BR.json'

const strings = (o: object): string[] =>
  Object.values(o).flatMap((v) => (typeof v === 'string' ? [v] : strings(v)))

test('no UI copy uses emoji (icons come from lucide)', () => {
  for (const s of strings(ptBR)) expect(s).not.toMatch(/\p{Extended_Pictographic}/u)
})

test('counters agree in number for zero, one and many', () => {
  expect(t('vocab.items', { count: 0 })).toBe('0 itens')
  expect(t('vocab.items', { count: 1 })).toBe('1 item')
  expect(t('vocab.items', { count: 2 })).toBe('2 itens')
  expect(t('vocab.hiddenItems', { count: 0 })).toBe('0 ocultos')
  expect(t('vocab.hiddenItems', { count: 1 })).toBe('1 oculto')
  expect(t('vocab.hiddenItems', { count: 3 })).toBe('3 ocultos')
  expect(t('open.booksAdded', { count: 1 })).toBe('1 livro adicionado')
  expect(t('open.booksAdded', { count: 3 })).toBe('3 livros adicionados')
})
