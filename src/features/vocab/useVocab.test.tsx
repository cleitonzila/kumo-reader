import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { VocabPage } from '../../ipc/bindings/VocabPage'
import type { VocabStatus } from '../../ipc/bindings/VocabStatus'
import type { VocabTranslation } from '../../ipc/bindings/VocabTranslation'
import * as client from '../../test/client'
import { vocabPage, vocabStatus, vocabUi } from '../../test/fixtures'

vi.mock('../../ipc/client', () => import('../../test/client'))

import { PAGE_DELAY_MS, PREFETCH_DELAY_MS, useVocab } from './useVocab'
import { addName, removeName, toggleVocabPanel, useVocabStore } from './vocabStore'

const page = (n: number) => vocabPage([], { pageHash: `h${n}` })
const translation = (n: number, over: Partial<VocabTranslation> = {}): VocabTranslation => ({
  pageHash: `h${n}`,
  translations: { b0: `T${n}` },
  namesAdded: false,
  ...over,
})

function deferred<T>() {
  let resolve!: (v: T) => void
  const promise = new Promise<T>((r) => (resolve = r))
  return { promise, resolve }
}

type Props = { bookId: number; page: number }
const render = (p: Props) => renderHook((props: Props) => useVocab(props), { initialProps: p })

/** The pageHash of the result on screen. */
const shown = () => useVocabStore.getState().page?.result?.pageHash
/** Lets pending replies land and their effects run, without moving the clock. */
const settle = () => act(() => vi.advanceTimersByTimeAsync(0))
const pastDelays = () => act(() => vi.advanceTimersByTimeAsync(PREFETCH_DELAY_MS))

beforeEach(() => {
  useVocabStore.setState(useVocabStore.getInitialState())
  client.vocabGetUi.mockResolvedValue(vocabUi({ panelOpen: true }))
  client.vocabStatus.mockResolvedValue(vocabStatus({ translation: 'ready' }))
  client.vocabPage.mockImplementation(async (_id, n) => page(n))
  client.vocabTranslate.mockImplementation(async (_id, n) => translation(n))
})
afterEach(() => vi.useRealTimers())

test('does nothing while the panel is closed', async () => {
  vi.useFakeTimers()
  client.vocabGetUi.mockResolvedValueOnce(vocabUi({ panelOpen: false }))
  render({ bookId: 1, page: 3 })
  await settle()
  expect(useVocabStore.getState().ui).not.toBeNull()
  await pastDelays()
  expect(client.vocabPage).not.toHaveBeenCalled()
  expect(client.vocabPrefetch).not.toHaveBeenCalled()
})

test('requests the current page when open and ready', async () => {
  render({ bookId: 1, page: 3 })
  await waitFor(() => expect(shown()).toBe('h3'))
  expect(client.vocabPage).toHaveBeenCalledWith(1, 3)
})

test('drops stale page responses', async () => {
  const slow = deferred<VocabPage>()
  client.vocabPage.mockImplementation(async (_id, n) => (n === 3 ? slow.promise : page(n)))
  const h = render({ bookId: 1, page: 3 })
  await waitFor(() => expect(client.vocabPage).toHaveBeenCalledWith(1, 3))
  h.rerender({ bookId: 1, page: 4 })
  await waitFor(() => expect(shown()).toBe('h4'))
  await act(async () => slow.resolve(page(3)))
  expect(shown()).toBe('h4')
})

test('prefetch is debounced while turning fast', async () => {
  const h = render({ bookId: 1, page: 3 })
  await waitFor(() => expect(client.vocabPage).toHaveBeenCalled())
  vi.useFakeTimers()
  h.rerender({ bookId: 1, page: 4 })
  await act(async () => vi.advanceTimersByTime(PREFETCH_DELAY_MS / 3))
  h.rerender({ bookId: 1, page: 5 })
  await act(async () => vi.advanceTimersByTime(PREFETCH_DELAY_MS - 1))
  expect(client.vocabPrefetch).not.toHaveBeenCalled()
  await act(async () => vi.advanceTimersByTime(1))
  expect(client.vocabPrefetch).toHaveBeenCalledTimes(1)
  expect(client.vocabPrefetch).toHaveBeenCalledWith(1, 6, 5)
})

test('clears prefetch and ignores old book on switch', async () => {
  const slow = deferred<VocabPage>()
  client.vocabPage.mockImplementation(async (id, n) => (id === 1 ? slow.promise : page(n + 100)))
  const h = render({ bookId: 1, page: 3 })
  await waitFor(() => expect(client.vocabPage).toHaveBeenCalledWith(1, 3))
  h.rerender({ bookId: 2, page: 1 })
  await waitFor(() => expect(client.vocabClearPrefetch).toHaveBeenCalled())
  await waitFor(() => expect(shown()).toBe('h101'))
  await act(async () => slow.resolve(page(3)))
  expect(shown()).toBe('h101')
})

test('closing the panel clears prefetch and the page', async () => {
  render({ bookId: 1, page: 3 })
  await waitFor(() => expect(shown()).toBe('h3'))
  await act(async () => toggleVocabPanel())
  expect(client.vocabClearPrefetch).toHaveBeenCalled()
  expect(useVocabStore.getState().page).toBeNull()
  expect(client.vocabUpdateUi).toHaveBeenCalledWith({ panelOpen: false })
})

test('waits for ready', async () => {
  vi.useFakeTimers()
  client.vocabStatus.mockResolvedValueOnce(vocabStatus({ state: 'loading' }))
  render({ bookId: 1, page: 3 })
  await settle()
  expect(useVocabStore.getState().status.state).toBe('loading')
  await pastDelays()
  expect(client.vocabPage).not.toHaveBeenCalled()
  await act(async () => client.emitVocabStatus(vocabStatus()))
  await act(() => vi.advanceTimersByTimeAsync(PAGE_DELAY_MS))
  expect(client.vocabPage).toHaveBeenCalledWith(1, 3)
})

test('fast page turns ask the service only for the page where the reader stops', async () => {
  const h = render({ bookId: 1, page: 3 })
  await waitFor(() => expect(client.vocabPage).toHaveBeenCalledTimes(1))
  vi.useFakeTimers()
  h.rerender({ bookId: 1, page: 4 })
  await act(async () => vi.advanceTimersByTime(PAGE_DELAY_MS / 3))
  h.rerender({ bookId: 1, page: 5 })
  await act(async () => vi.advanceTimersByTime(PAGE_DELAY_MS / 3))
  h.rerender({ bookId: 1, page: 6 })
  await act(async () => vi.advanceTimersByTime(PAGE_DELAY_MS + 50))
  expect(client.vocabPage).toHaveBeenCalledTimes(2)
  expect(client.vocabPage).toHaveBeenLastCalledWith(1, 6)
})

test('a status event that arrives before the first status reply wins', async () => {
  const slowStatus = deferred<VocabStatus>()
  client.vocabStatus.mockImplementationOnce(() => slowStatus.promise)
  client.onVocabStatus.mockImplementationOnce(async (cb) => {
    cb(vocabStatus())
    return () => {}
  })
  render({ bookId: 1, page: 3 })
  await waitFor(() => expect(useVocabStore.getState().status.state).toBe('ready'))
  await act(async () => slowStatus.resolve(vocabStatus({ state: 'loading' })))
  expect(useVocabStore.getState().status.state).toBe('ready')
})

const texts = () => useVocabStore.getState().translation?.texts

test('asks for the translation only after the page result', async () => {
  const slow = deferred<VocabPage>()
  client.vocabPage.mockImplementation(async () => slow.promise)
  render({ bookId: 1, page: 3 })
  await waitFor(() => expect(client.vocabPage).toHaveBeenCalled())
  await act(async () => {})
  expect(client.vocabTranslate).not.toHaveBeenCalled()
  await act(async () => slow.resolve(page(3)))
  await waitFor(() => expect(texts()).toEqual({ b0: 'T3' }))
  expect(client.vocabTranslate).toHaveBeenCalledWith(1, 3)
  expect(useVocabStore.getState().translation).toMatchObject({ bookId: 1, page: 3 })
})

test('drops a translation for a page already left', async () => {
  const slow = deferred<VocabTranslation>()
  client.vocabTranslate.mockImplementation(async (_id, n) =>
    n === 3 ? slow.promise : translation(n),
  )
  const h = render({ bookId: 1, page: 3 })
  await waitFor(() => expect(client.vocabTranslate).toHaveBeenCalledWith(1, 3))
  h.rerender({ bookId: 1, page: 4 })
  await waitFor(() => expect(texts()).toEqual({ b0: 'T4' }))
  await act(async () => slow.resolve(translation(3)))
  expect(texts()).toEqual({ b0: 'T4' })
})

test('no translation request while translation is not ready', async () => {
  client.vocabStatus.mockResolvedValueOnce(vocabStatus({ translation: 'loading' }))
  render({ bookId: 1, page: 3 })
  await waitFor(() => expect(shown()).toBe('h3'))
  await act(async () => {})
  expect(client.vocabTranslate).not.toHaveBeenCalled()
})

test('refreshes the page when the translation added names', async () => {
  client.vocabTranslate.mockResolvedValue(translation(3, { namesAdded: true }))
  render({ bookId: 1, page: 3 })
  await waitFor(() => expect(client.vocabPage).toHaveBeenCalledTimes(2))
  expect(client.vocabPage).toHaveBeenLastCalledWith(1, 3)
  expect(texts()).toEqual({ b0: 'T3' })
  expect(useVocabStore.getState().page?.loading).toBe(false)
})

test('no refresh when no names were added', async () => {
  client.vocabTranslate.mockResolvedValue(translation(3))
  render({ bookId: 1, page: 3 })
  await waitFor(() => expect(texts()).toEqual({ b0: 'T3' }))
  await act(async () => {})
  expect(client.vocabPage).toHaveBeenCalledTimes(1)
})

test('removeName calls the service and refreshes', async () => {
  render({ bookId: 1, page: 3 })
  await waitFor(() => expect(shown()).toBe('h3'))
  await act(async () => removeName('ふにふら'))
  expect(client.vocabRemoveName).toHaveBeenCalledWith('ふにふら')
  expect(client.vocabPage).toHaveBeenCalledTimes(2)
})

test('addName calls the service and refreshes', async () => {
  render({ bookId: 1, page: 3 })
  await waitFor(() => expect(shown()).toBe('h3'))
  await act(async () => addName('ふにふら'))
  expect(client.vocabAddName).toHaveBeenCalledWith('ふにふら')
  expect(client.vocabPage).toHaveBeenCalledTimes(2)
})
