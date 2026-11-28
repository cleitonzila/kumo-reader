import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import type { TokenSource } from '../../ipc/bindings/TokenSource'
import type { VocabPage } from '../../ipc/bindings/VocabPage'
import type { VocabStatus } from '../../ipc/bindings/VocabStatus'
import * as client from '../../test/client'
import { balloon, token, vocabPage, vocabStatus, vocabUi } from '../../test/fixtures'

vi.mock('../../ipc/client', () => import('../../test/client'))

import { VocabSidebar } from './VocabSidebar'
import { useVocabStore } from './vocabStore'

const PAGE = vocabPage([
  balloon('b0', 'ご飯を食べて死ぬ', [
    token('ご飯', { reading: 'ごはん', meanings: ['cooked rice'] }),
    token('死ぬ', {
      reading: 'しぬ',
      meanings: ['to die', 'to pass away', 'to cease'],
      jlpt: 'N5',
    }),
  ]),
  balloon('b1', 'ピョロ', [token('ピョロ')]),
  balloon('b2', '……！？', [token('……！？', { kind: 'punct' })]),
])

const sentence = (text: string) => screen.findByRole('button', { name: new RegExp(`^${text}`) })
async function expand(text: string) {
  await userEvent.click(await sentence(text))
}

const Harness = ({ page = 1 }: { page?: number }) => <VocabSidebar bookId={1} page={page} />

async function show(status: VocabStatus, page?: VocabPage | Error) {
  client.vocabStatus.mockResolvedValue(status)
  client.vocabPage.mockImplementation(async () => {
    if (page instanceof Error) throw { code: 'analysis_failed', message: 'x' }
    return page ?? PAGE
  })
  const r = render(<Harness />)
  await waitFor(() => expect(useVocabStore.getState().ui).not.toBeNull())
  return r
}

const ready = vocabStatus()
const text = () => document.body.textContent ?? ''

beforeEach(() => {
  useVocabStore.setState(useVocabStore.getInitialState())
  client.vocabGetUi.mockResolvedValue(vocabUi({ panelOpen: true }))
})

test.each([
  [vocabStatus({ state: 'starting' }), 'Preparando o vocabulário'],
  [vocabStatus({ state: 'installing' }), 'Na primeira vez isso pode levar alguns minutos'],
  [vocabStatus({ state: 'downloading_models' }), 'Baixando os modelos de leitura'],
  [vocabStatus({ state: 'loading' }), 'Carregando os modelos'],
  [vocabStatus({ state: 'unavailable', reason: 'uv_missing' }), 'precisa do uv instalado'],
  [vocabStatus({ state: 'unavailable', reason: 'offline_first_run' }), 'Conecte-se à internet'],
  [
    vocabStatus({ state: 'unavailable', reason: 'install_failed' }),
    'Não foi possível preparar o vocabulário',
  ],
  [
    vocabStatus({ state: 'unavailable', reason: 'model_error' }),
    'Não foi possível preparar o vocabulário',
  ],
  [vocabStatus({ state: 'unavailable', reason: 'crashed' }), 'O serviço de vocabulário parou'],
  [
    vocabStatus({ state: 'unavailable', reason: 'unsupported_platform' }),
    'não funciona neste sistema',
  ],
  [vocabStatus({ state: 'unknown' }), 'Preparando o vocabulário'],
])('state %o shows its message', async (status, copy) => {
  await show(status)
  await waitFor(() => expect(text()).toContain(copy))
})

test('panel explains port_busy', async () => {
  await show(vocabStatus({ state: 'unavailable', reason: 'port_busy' }))
  await waitFor(() => expect(text()).toContain('A porta 8766 está em uso por outro programa'))
  expect(text()).toContain('/data/vocab/vocab-config.json')
  expect(text()).toContain('reinicie o Kumo Reader')
})

test('retry calls vocabRetry', async () => {
  await show(vocabStatus({ state: 'unavailable', reason: 'crashed' }))
  await userEvent.click(await screen.findByRole('button', { name: 'Tentar de novo' }))
  expect(client.vocabRetry).toHaveBeenCalledTimes(1)
})

test('word item shows reading, meanings and level', async () => {
  await show(ready)
  await expand('ご飯を食べて死ぬ')
  await expand('ピョロ')
  const item = await screen.findByTestId('vocab-word-死ぬ')
  expect(item).toHaveTextContent('しぬ')
  expect(item).toHaveTextContent('to die; to pass away')
  expect(item).not.toHaveTextContent('to cease')
  expect(item).toHaveTextContent('N5')
  expect(item.querySelector('[lang="ja"]')).not.toBeNull()
  expect(screen.getByTestId('vocab-word-ピョロ')).toHaveTextContent('Sem significado no dicionário')
})

test('counter shows hidden words', async () => {
  await show(ready)
  await sentence('ご飯を食べて死ぬ')
  expect(screen.getByTestId('vocab-count')).toHaveTextContent('3 itens · 0 ocultos')
})

test('filter change is instant and does not call the service', async () => {
  await show(ready)
  await expand('ご飯を食べて死ぬ')
  await screen.findByTestId('vocab-word-死ぬ')
  const calls = client.vocabPage.mock.calls.length
  await userEvent.click(screen.getByRole('button', { name: 'Ocultar N5' }))
  expect(screen.queryByTestId('vocab-word-死ぬ')).toBeNull()
  expect(screen.getByTestId('vocab-count')).toHaveTextContent('2 itens · 1 oculto')
  expect(screen.getByRole('button', { name: 'Ocultar N5' })).toHaveAttribute('aria-pressed', 'true')
  expect(client.vocabPage.mock.calls.length).toBe(calls)
  expect(client.vocabUpdateUi).toHaveBeenCalledTimes(1)
  expect(client.vocabUpdateUi).toHaveBeenCalledWith({ hideJlptLevels: ['N5'] })
})

test('a page without text says so', async () => {
  await show(ready, vocabPage([]))
  await waitFor(() => expect(text()).toContain('Nenhum texto encontrado nesta página'))
})

test('panel shows page error and recovers on next page', async () => {
  client.vocabStatus.mockResolvedValue(ready)
  client.vocabPage.mockRejectedValueOnce({ code: 'analysis_failed', message: 'x' })
  client.vocabPage.mockImplementation(async () => PAGE)
  const r = render(<Harness page={1} />)
  await waitFor(() => expect(text()).toContain('Não foi possível analisar esta página'))
  r.rerender(<Harness page={2} />)
  await sentence('ご飯を食べて死ぬ')
})

test('the resize handle changes and persists the width', async () => {
  await show(ready)
  const handle = screen.getByRole('separator', { name: 'Largura do painel' })
  expect(handle).toHaveAttribute('aria-valuenow', '360')
  fireEvent.keyDown(handle, { key: 'ArrowLeft' })
  expect(handle).toHaveAttribute('aria-valuenow', '376')
  expect(client.vocabUpdateUi).toHaveBeenLastCalledWith({ panelWidth: 376 })
  fireEvent.keyDown(handle, { key: 'ArrowRight' })
  fireEvent.keyDown(handle, { key: 'ArrowRight' })
  expect(handle).toHaveAttribute('aria-valuenow', '344')
})

test('dragging the handle follows the pointer and saves once, on release', async () => {
  await show(ready)
  const handle = screen.getByRole('separator', { name: 'Largura do painel' })
  fireEvent.pointerDown(handle, { clientX: 500 })
  fireEvent.pointerMove(handle, { clientX: 450 })
  fireEvent.pointerMove(handle, { clientX: 400 })
  expect(handle).toHaveAttribute('aria-valuenow', '460')
  expect(client.vocabUpdateUi).not.toHaveBeenCalled()
  fireEvent.pointerMove(handle, { clientX: 0 })
  expect(handle).toHaveAttribute('aria-valuenow', '560')
  fireEvent.pointerUp(handle)
  expect(client.vocabUpdateUi).toHaveBeenCalledTimes(1)
  expect(client.vocabUpdateUi).toHaveBeenCalledWith({ panelWidth: 560 })
  expect(handle).toHaveAttribute('aria-valuenow', '560')
})

test('lists the sentences of the page, closed', async () => {
  await show(ready)
  const first = await sentence('ご飯を食べて死ぬ')
  expect(first).toHaveAttribute('aria-expanded', 'false')
  expect(first.querySelector('[lang="ja"]')).not.toBeNull()
  const names = screen
    .getAllByRole('button', { expanded: false })
    .map((b) => b.getAttribute('data-balloon'))
    .filter(Boolean)
  expect(names).toEqual(['b0', 'b1', 'b2'])
  expect(screen.queryByTestId('vocab-word-死ぬ')).toBeNull()
})

test('clicking a sentence shows its words in the order they appear, and hides them again', async () => {
  await show(ready)
  await expand('ご飯を食べて死ぬ')
  expect(await sentence('ご飯を食べて死ぬ')).toHaveAttribute('aria-expanded', 'true')
  const items = screen.getAllByTestId(/^vocab-word-/).map((e) => e.dataset.testid)
  expect(items).toEqual(['vocab-word-ご飯', 'vocab-word-死ぬ'])
  await expand('ご飯を食べて死ぬ')
  expect(screen.queryByTestId('vocab-word-死ぬ')).toBeNull()
})

test('a sentence without words says so', async () => {
  await show(ready)
  await expand('……！？')
  expect(text()).toContain('Nenhuma palavra nesta fala')
})

test('changing page closes the open sentences', async () => {
  client.vocabStatus.mockResolvedValue(ready)
  client.vocabPage.mockImplementation(async () => PAGE)
  const r = render(<Harness page={1} />)
  await expand('ご飯を食べて死ぬ')
  await screen.findByTestId('vocab-word-死ぬ')
  r.rerender(<Harness page={2} />)
  expect(await sentence('ご飯を食べて死ぬ')).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByTestId('vocab-word-死ぬ')).toBeNull()
})

test('sentences are numbered and the open one is marked', async () => {
  await show(ready)
  const first = await sentence('ご飯を食べて死ぬ')
  expect(first).toHaveTextContent('01')
  expect(first.closest('li')).not.toHaveAttribute('data-open')
  await expand('ご飯を食べて死ぬ')
  expect((await sentence('ご飯を食べて死ぬ')).closest('li')).toHaveAttribute('data-open', 'true')
})

test('a word shows its reading as furigana and its level as a stamp', async () => {
  await show(ready)
  await expand('ご飯を食べて死ぬ')
  const item = await screen.findByTestId('vocab-word-死ぬ')
  const ruby = item.querySelector('ruby')!
  expect(ruby).toHaveAttribute('lang', 'ja')
  expect(ruby.querySelector('rt')).toHaveTextContent('しぬ')
  expect(item.querySelector('[data-stamp]')).toHaveTextContent('N5')
  expect(item.querySelector('[data-stamp]')).toHaveAttribute('title', 'JLPT N5')
})

test('a word without a level gets an empty stamp', async () => {
  await show(ready)
  await expand('ピョロ')
  const stamp = (await screen.findByTestId('vocab-word-ピョロ')).querySelector('[data-stamp]')!
  expect(stamp).toHaveAttribute('title', 'Sem nível JLPT')
})

test('a word whose reading equals its spelling has no furigana', async () => {
  await show(ready, {
    ...PAGE,
    balloons: [{ ...PAGE.balloons[0], tokens: [token('もう', { reading: 'もう' })] }],
  })
  await expand('ご飯を食べて死ぬ')
  expect((await screen.findByTestId('vocab-word-もう')).querySelector('rt')).toBeNull()
})

test('first-run download lists its steps', async () => {
  await show(vocabStatus({ state: 'downloading_models' }))
  await waitFor(() => expect(text()).toContain('Cerca de 500 MB, só desta vez'))
  const steps = screen.getByRole('list', { name: 'Etapas da preparação' })
  expect(steps).toHaveTextContent('Ambiente Python instalado')
  expect(steps).toHaveTextContent('Modelos de leitura')
  expect(steps).toHaveTextContent('Carregar os modelos')
})

// ---- v2: sentence structure, translation and kind filters ----

const SEG = vocabPage([
  balloon('b0', '家がボンッ!', [
    token('家', { reading: 'いえ', meanings: ['house'], jlpt: 'N5' }),
    token('が', { kind: 'grammar', pos: '助詞', meanings: ['indicates the subject'] }),
    token('ボンッ', { kind: 'sfx' }),
    token('!', { kind: 'punct' }),
  ]),
])

const withTranslation = (translation: VocabStatus['translation']) =>
  vocabStatus({
    translation,
    translationReason: translation === 'unavailable' ? 'unsupported_platform' : null,
  })

test('the open sentence is cut into its pieces, colored by kind', async () => {
  await show(ready, SEG)
  await expand('家がボンッ!')
  const button = await sentence('家がボンッ!')
  const kinds = [...button.querySelectorAll('[data-kind]')].map((e) => e.getAttribute('data-kind'))
  expect(kinds).toEqual(['word', 'grammar', 'sfx', 'punct'])
})

test('falls back to plain text when the pieces do not spell the sentence', async () => {
  await show(ready)
  await expand('ご飯を食べて死ぬ')
  const button = await sentence('ご飯を食べて死ぬ')
  expect(button.querySelector('[data-kind]')).toBeNull()
  expect(button).toHaveTextContent('ご飯を食べて死ぬ')
})

test('shows the English translation of the open sentence', async () => {
  client.vocabTranslate.mockResolvedValue({
    pageHash: 'h',
    translations: { b0: 'The house went boom!' },
    namesAdded: false,
  })
  await show(withTranslation('ready'), SEG)
  await expand('家がボンッ!')
  await waitFor(() => expect(text()).toContain('The house went boom!'))
  expect(text()).toContain('Tradução automática')
})

test('says it is translating while the translation is on its way', async () => {
  client.vocabTranslate.mockImplementation(() => new Promise(() => {}))
  await show(withTranslation('ready'), SEG)
  await expand('家がボンッ!')
  await waitFor(() => expect(text()).toContain('Traduzindo…'))
})

test('says when translation is unavailable', async () => {
  await show(withTranslation('unavailable'), SEG)
  await expand('家がボンッ!')
  expect(text()).toContain('Tradução indisponível')
  expect(client.vocabTranslate).not.toHaveBeenCalled()
})

test('grammar and sound effects show their kind', async () => {
  await show(ready, SEG)
  await expand('家がボンッ!')
  expect(await screen.findByTestId('vocab-word-が')).toHaveTextContent('gramática')
  expect(screen.getByTestId('vocab-word-ボンッ')).toHaveTextContent('onomatopeia')
  expect(screen.getByTestId('vocab-word-家').querySelector('[data-stamp]')).toHaveTextContent('N5')
})

test('a kind chip hides that kind at once', async () => {
  await show(ready, SEG)
  await expand('家がボンッ!')
  await screen.findByTestId('vocab-word-が')
  const chip = screen.getByRole('button', { name: 'Ocultar gramática' })
  await userEvent.click(chip)
  expect(chip).toHaveAttribute('aria-pressed', 'true')
  expect(screen.queryByTestId('vocab-word-が')).toBeNull()
  expect(client.vocabUpdateUi).toHaveBeenCalledWith({ hideKinds: ['grammar'] })
  expect(screen.getByTestId('vocab-count')).toHaveTextContent('2 itens · 1 oculto')
})

test('a sentence the translation came back without says unavailable, not translating', async () => {
  client.vocabTranslate.mockResolvedValue({
    pageHash: 'h',
    translations: { b9: 'Other' },
    namesAdded: false,
  })
  await show(withTranslation('ready'), SEG)
  await expand('家がボンッ!')
  await waitFor(() => expect(text()).toContain('Tradução indisponível'))
  expect(text()).not.toContain('Traduzindo…')
})

test('a failed translation keeps the words and says unavailable', async () => {
  client.vocabTranslate.mockRejectedValue({ code: 'translation_not_ready', message: 'x' })
  await show(withTranslation('ready'), SEG)
  await expand('家がボンッ!')
  await waitFor(() => expect(text()).toContain('Tradução indisponível'))
  expect(screen.getByTestId('vocab-word-家')).toBeInTheDocument()
})

const nameToken = (source: TokenSource | null) =>
  token('ふにふら', { kind: 'name', reading: 'ふにふら', meanings: ['Funifura'], source })
const named = (source: TokenSource | null) =>
  vocabPage([
    balloon('b0', 'ふにふらよ', [
      nameToken(source),
      token('よ', { kind: 'grammar', meanings: ['hey'] }),
    ]),
  ])

test('auto name row shows tag and undo', async () => {
  await show(ready, named('auto'))
  await expand('ふにふらよ')
  const row = await screen.findByTestId('vocab-word-ふにふら')
  expect(row).toHaveTextContent('detectado')
  expect(row).toHaveTextContent('Funifura')
  await userEvent.click(screen.getByRole('button', { name: 'Não é nome' }))
  expect(client.vocabRemoveName).toHaveBeenCalledWith('ふにふら')
})

test('user name row offers remove', async () => {
  await show(ready, named('user'))
  await expand('ふにふらよ')
  const row = await screen.findByTestId('vocab-word-ふにふら')
  expect(row).not.toHaveTextContent('detectado')
  await userEvent.click(screen.getByRole('button', { name: 'Remover nome' }))
  expect(client.vocabRemoveName).toHaveBeenCalledWith('ふにふら')
})

test('tokenizer name has neither', async () => {
  await show(ready, named(null))
  await expand('ふにふらよ')
  const row = await screen.findByTestId('vocab-word-ふにふら')
  expect(row).not.toHaveTextContent('detectado')
  expect(screen.queryByRole('button', { name: /^(Não é nome|Remover nome)$/ })).toBeNull()
})

const PIECES = vocabPage([
  balloon('b0', 'ふにふらよ', [
    token('ふ', { meanings: ['two'] }),
    token('に', { kind: 'grammar' }),
    token('ふら'),
    token('よ', { kind: 'grammar' }),
  ]),
])

const piece = (n: number) => screen.getByRole('button', { name: new RegExp(`^Pedaço ${n + 1}:`) })

test('marks a name from two segments', async () => {
  await show(ready, PIECES)
  await expand('ふにふらよ')
  await userEvent.click(await screen.findByRole('button', { name: 'Marcar nome' }))
  expect(text()).toContain('Toque no primeiro e no último pedaço do nome')
  await userEvent.click(piece(2))
  await userEvent.click(piece(0))
  expect(piece(1)).toHaveAttribute('aria-pressed', 'true')
  await userEvent.click(screen.getByRole('button', { name: 'Salvar nome' }))
  expect(client.vocabAddName).toHaveBeenCalledWith('ふにふら')
  expect(screen.queryByRole('button', { name: 'Salvar nome' })).toBeNull()
})

test('save is disabled for a single one-character segment, and Escape cancels', async () => {
  await show(ready, PIECES)
  await expand('ふにふらよ')
  await userEvent.click(await screen.findByRole('button', { name: 'Marcar nome' }))
  await userEvent.click(piece(1))
  await userEvent.click(piece(1))
  expect(screen.getByRole('button', { name: 'Salvar nome' })).toBeDisabled()
  await userEvent.keyboard('{Escape}')
  expect(screen.queryByRole('button', { name: 'Salvar nome' })).toBeNull()
  expect(client.vocabAddName).not.toHaveBeenCalled()
})
