import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest'
import { installBrowserGuards } from '../../shell/browserGuards'
import { useAppStore } from '../../state/appStore'
import * as client from '../../test/client'
import { balloon, book, token, vocabPage, vocabUi } from '../../test/fixtures'
import { PREFETCH_DELAY_MS } from '../vocab/useVocab'
import { SAVE_DELAY_MS } from './progressSaver'
import { useVocabStore } from '../vocab/vocabStore'

vi.mock('@tauri-apps/api/core', () => ({
  convertFileSrc: (p: string, s: string) => `${s}://localhost/${p}`,
}))
const win = vi.hoisted(() => ({
  fullscreen: false,
  setFullscreen: vi.fn(async (v: boolean) => {
    win.fullscreen = v
  }),
  isFullscreen: vi.fn(async () => win.fullscreen),
  onCloseRequested: vi.fn(async () => () => {}),
  resized: null as null | (() => void),
  onResized: vi.fn(async (h: () => void) => {
    win.resized = h
    return () => {}
  }),
}))
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => win }))
vi.mock('../../ipc/client', () => import('../../test/client'))

import { Reader } from './Reader'

const pageImg = () => screen.getByTestId('page-image') as HTMLImageElement
const press = (key: string, init: KeyboardEventInit = {}) =>
  act(() => {
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key, cancelable: true, bubbles: true, ...init }),
    )
  })

beforeEach(() => {
  win.fullscreen = false
  useAppStore.setState(useAppStore.getInitialState())
  useVocabStore.setState(useVocabStore.getInitialState())
  globalThis.fetch = vi.fn(
    async () => new Response(null, { status: 404, headers: { 'X-Kumo-Error': 'PAGE_UNREADABLE' } }),
  )
})
afterEach(() => vi.useRealTimers())

test('opens at the resume page', () => {
  render(<Reader book={book()} />)
  expect(pageImg().src).toBe('kumo://localhost/page/7/fp/12')
  expect(screen.getByText('12 / 180')).toBeInTheDocument()
})

test('announces page changes to screen readers', () => {
  render(<Reader book={book()} />)
  press('ArrowRight')
  expect(screen.getByText('Página 13 de 180')).toBeInTheDocument()
  expect(screen.getByText('Página 13 de 180').closest('[aria-live]')).toHaveAttribute(
    'aria-live',
    'polite',
  )
})

test('progress is saved after a page change', async () => {
  vi.useFakeTimers()
  render(<Reader book={book()} />)
  press('ArrowRight')
  await act(async () => vi.advanceTimersByTime(SAVE_DELAY_MS))
  expect(client.setProgress).toHaveBeenCalledWith(7, 13)
})

test('past the last page the end panel appears; Enter goes home', async () => {
  useAppStore.getState().showReader(book({ pageCount: 3, resumePage: 3 }))
  render(<Reader book={book({ pageCount: 3, resumePage: 3 })} />)
  press('ArrowRight')
  expect(screen.getByText('Fim do livro')).toBeInTheDocument()
  const back = screen.getByTestId('end-panel').querySelector('button')!
  expect(back).toHaveTextContent('Voltar à biblioteca')
  expect(document.activeElement).toBe(back)
  await userEvent.keyboard('{Enter}')
  expect(useAppStore.getState().screen.kind).toBe('home')
})

test('an unreadable page shows a placeholder and reading continues', async () => {
  render(<Reader book={book({ pageCount: 10, resumePage: 4 })} />)
  fireEvent.error(pageImg())
  expect(await screen.findByText('Não foi possível exibir esta página')).toBeInTheDocument()
  expect(screen.getByText('004.png')).toBeInTheDocument()
  press('ArrowRight')
  expect(pageImg().src).toBe('kumo://localhost/page/7/fp/5')
})

test('a missing file while reading shows the error screen with its path, for retry', async () => {
  globalThis.fetch = vi.fn(
    async () => new Response(null, { status: 404, headers: { 'X-Kumo-Error': 'NOT_FOUND' } }),
  )
  render(<Reader book={book()} />)
  fireEvent.error(pageImg())
  await waitFor(() =>
    expect(useAppStore.getState().screen).toMatchObject({
      kind: 'error',
      error: { code: 'NOT_FOUND', path: '/m/Saga v01.cbz' },
    }),
  )
})

test('reaching the end panel records the book as finished at once', async () => {
  render(<Reader book={book({ pageCount: 3, resumePage: 3 })} />)
  press('ArrowRight')
  await waitFor(() => expect(client.closeBook).toHaveBeenCalledWith(7, 3))
})

test('leaving the reader exits fullscreen', async () => {
  const { unmount } = render(<Reader book={book()} />)
  press('f')
  await waitFor(() => expect(win.fullscreen).toBe(true))
  unmount()
  await waitFor(() => expect(win.fullscreen).toBe(false))
})

test('leaving fullscreen through the OS updates the top bar', async () => {
  render(<Reader book={book()} />)
  press('f')
  expect(await screen.findByRole('button', { name: 'Sair da tela cheia' })).toBeInTheDocument()
  win.fullscreen = false
  await act(async () => win.resized!())
  expect(screen.getByRole('button', { name: 'Tela cheia' })).toBeInTheDocument()
})

test('clicking a control does not pin the controls; keyboard focus does', () => {
  vi.useFakeTimers()
  render(<Reader book={book()} />)
  const top = screen.getByTestId('reader-top')
  const btn = screen.getByRole('button', { name: /^Tela cheia/ })
  fireEvent.pointerDown(btn)
  act(() => btn.focus())
  act(() => vi.advanceTimersByTime(2500))
  expect(top.className).toContain('opacity-0')
  act(() => btn.blur())
  fireEvent.keyDown(window, { key: 'Tab' })
  act(() => btn.focus())
  act(() => vi.advanceTimersByTime(5000))
  expect(top.className).toContain('opacity-100')
})

test('Escape closes go-to, then exits fullscreen, then goes home', async () => {
  useAppStore.getState().showReader(book())
  render(<Reader book={book()} />)
  press('g', { ctrlKey: true })
  expect(screen.getByRole('dialog', { name: 'Ir para a página' })).toBeInTheDocument()
  press('Escape')
  expect(screen.queryByRole('dialog')).toBeNull()
  press('f')
  await waitFor(() => expect(win.setFullscreen).toHaveBeenCalledWith(true))
  press('Escape')
  await waitFor(() => expect(win.setFullscreen).toHaveBeenLastCalledWith(false))
  press('Escape')
  await waitFor(() => expect(useAppStore.getState().screen.kind).toBe('home'))
})

test('go-to dialog jumps to the typed page', async () => {
  render(<Reader book={book()} />)
  press('g', { ctrlKey: true })
  expect(document.activeElement).toBe(screen.getByLabelText('Número da página'))
  await userEvent.keyboard('90{Enter}')
  expect(pageImg().src).toBe('kumo://localhost/page/7/fp/90')
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('leaving flushes progress, then closes the book at the current page', async () => {
  const { unmount } = render(<Reader book={book()} />)
  press('ArrowRight')
  unmount()
  await waitFor(() => expect(client.closeBook).toHaveBeenCalledWith(7, 13))
  const order = [
    client.setProgress.mock.invocationCallOrder[0],
    client.closeBook.mock.invocationCallOrder[0],
  ]
  expect(order[0]).toBeLessThan(order[1])
})

test('the progress bar is a slider that previews and jumps', () => {
  render(<Reader book={book()} />)
  const slider = screen.getByRole('slider', { name: 'Progresso de leitura' })
  expect(slider).toHaveAttribute('min', '1')
  expect(slider).toHaveAttribute('max', '180')
  expect(slider).toHaveValue('12')
  fireEvent.change(slider, { target: { value: '50' } })
  expect(screen.getByText('50 / 180')).toBeInTheDocument()
  expect(pageImg().src).toBe('kumo://localhost/page/7/fp/12')
  fireEvent.pointerUp(slider)
  expect(pageImg().src).toBe('kumo://localhost/page/7/fp/50')
})

test('changing the fit is remembered for the book', async () => {
  render(<Reader book={book()} />)
  await userEvent.click(screen.getByRole('button', { name: /^Ajuste/ }))
  expect(client.setBookSettings).toHaveBeenCalledWith(7, { fit: 'width' })
})

test('rtl swaps the arrow keys', () => {
  render(
    <Reader
      book={book({
        resumePage: 1,
        settings: { mode: 'single', direction: 'rtl', fit: 'window', coverAlone: true },
      })}
    />,
  )
  press('ArrowLeft')
  expect(pageImg().src).toBe('kumo://localhost/page/7/fp/2')
})

test('top bar buttons have accessible names', () => {
  render(<Reader book={book()} />)
  for (const name of [
    /^Voltar à biblioteca/,
    /^Ajuste/,
    /^Sentido de leitura/,
    /^Tela cheia/,
    /^Vocabulário \(V\)/,
  ]) {
    expect(screen.getByRole('button', { name })).toBeInTheDocument()
  }
})

test('Space turns a page that fits, Shift+Space turns back', () => {
  render(<Reader book={book()} />)
  press(' ')
  expect(pageImg().src).toBe('kumo://localhost/page/7/fp/13')
  press(' ', { shiftKey: true })
  expect(pageImg().src).toBe('kumo://localhost/page/7/fp/12')
})

test('zoom keys still reach the reader with the browser guards on', () => {
  onTestFinished(installBrowserGuards(window))
  render(<Reader book={book()} />)
  press('=', { ctrlKey: true })
  expect(screen.getByTestId('page-view').dataset.zoom).toBe('1.25')
})

test('a page change resets zoom to the fit', () => {
  render(<Reader book={book()} />)
  press('=', { ctrlKey: true })
  expect(screen.getByTestId('page-view').dataset.zoom).toBe('1.25')
  press('ArrowRight')
  expect(screen.getByTestId('page-view').dataset.zoom).toBe('1')
})

const panel = () => screen.queryByRole('complementary', { name: 'Vocabulário' })

test('V opens and closes the panel and persists it', async () => {
  render(<Reader book={book()} />)
  await waitFor(() => expect(useVocabStore.getState().ui).not.toBeNull())
  expect(panel()).toBeNull()
  press('v')
  expect(panel()).not.toBeNull()
  expect(client.vocabUpdateUi).toHaveBeenLastCalledWith({ panelOpen: true })
  const button = screen.getByRole('button', { name: 'Vocabulário (V)' })
  expect(button).toHaveTextContent('Vocabulário')
  expect(button).toHaveAttribute('aria-pressed', 'true')
  press('v')
  expect(panel()).toBeNull()
  expect(client.vocabUpdateUi).toHaveBeenLastCalledWith({ panelOpen: false })
})

test('navigation works while the vocab call is pending', async () => {
  client.vocabGetUi.mockResolvedValueOnce(vocabUi({ panelOpen: true }))
  render(<Reader book={book()} />)
  await waitFor(() => expect(client.vocabPage).toHaveBeenCalledWith(7, 12))
  press('ArrowRight')
  expect(pageImg().src).toBe('kumo://localhost/page/7/fp/13')
  press('ArrowRight')
  expect(pageImg().src).toBe('kumo://localhost/page/7/fp/14')
})

test('panel closed: no vocab calls', async () => {
  vi.useFakeTimers()
  render(<Reader book={book()} />)
  await act(() => vi.advanceTimersByTimeAsync(0))
  expect(useVocabStore.getState().ui).not.toBeNull()
  press('ArrowRight')
  press('ArrowRight')
  await act(() => vi.advanceTimersByTimeAsync(PREFETCH_DELAY_MS))
  expect(client.vocabPage).not.toHaveBeenCalled()
  expect(client.vocabPrefetch).not.toHaveBeenCalled()
})

test('keys a vocab widget uses do not reach the reader', async () => {
  useAppStore.getState().showReader(book())
  client.vocabGetUi.mockResolvedValueOnce(vocabUi({ panelOpen: true }))
  client.vocabPage.mockResolvedValue(vocabPage([balloon('b0', 'ふら', [token('ふ'), token('ら')])]))
  render(<Reader book={book()} />)
  const handle = await screen.findByRole('separator', { name: 'Largura do painel' })
  fireEvent.keyDown(handle, { key: 'ArrowLeft' })
  expect(screen.getByText('12 / 180')).toBeInTheDocument()
  expect(client.vocabUpdateUi).toHaveBeenLastCalledWith({ panelWidth: expect.any(Number) })

  await userEvent.click(await screen.findByRole('button', { name: /^ふら/ }))
  await userEvent.click(await screen.findByRole('button', { name: 'Marcar nome' }))
  fireEvent.keyDown(screen.getByRole('button', { name: 'Salvar nome' }), { key: 'Escape' })
  expect(screen.queryByRole('button', { name: 'Salvar nome' })).toBeNull()
  await act(async () => {})
  expect(useAppStore.getState().screen.kind).toBe('reader')
})
