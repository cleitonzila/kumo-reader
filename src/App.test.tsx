import { act, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import { emitEvent, listen, mockColorScheme, resetEvents } from './test/tauriMocks'
import * as client from './test/client'
import { book } from './test/fixtures'
import { useAppStore } from './state/appStore'

vi.mock('@tauri-apps/api/event', () => ({ listen }))
vi.mock('@tauri-apps/api/webview', () => ({
  getCurrentWebview: () => ({ onDragDropEvent: async () => () => {} }),
}))
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn() }))
vi.mock('@tauri-apps/api/core', () => ({ convertFileSrc: (p: string) => `kumo://localhost/${p}` }))
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({
    isFullscreen: async () => false,
    setFullscreen: async () => {},
    onCloseRequested: async () => () => {},
    onResized: async () => () => {},
  }),
}))
vi.mock('./ipc/client', () => import('./test/client'))

import App from './App'

beforeEach(() => {
  resetEvents()
  mockColorScheme(false)
  useAppStore.setState(useAppStore.getInitialState())
})

test('signals ui ready after subscribing to backend events', async () => {
  render(<App />)
  await waitFor(() => expect(client.uiReady).toHaveBeenCalled())
  const subscribed = listen.mock.calls.map((c) => c[0])
  expect(subscribed).toEqual(expect.arrayContaining(['book-opened', 'open-failed', 'books-added']))
})

test('a book-opened event switches to the reader', async () => {
  render(<App />)
  await waitFor(() => expect(client.uiReady).toHaveBeenCalled())
  act(() => emitEvent('book-opened', book({ title: 'Saga v02' })))
  expect(useAppStore.getState().screen.kind).toBe('reader')
  expect(await screen.findByRole('heading', { name: 'Saga v02' })).toBeInTheDocument()
})

test('a recovered database shows a notice', async () => {
  client.startupNotice.mockResolvedValue('DB_RECOVERED')
  render(<App />)
  expect(await screen.findByRole('status')).toHaveTextContent('The local library was damaged')
})

test('the home screen is the empty state', async () => {
  render(<App />)
  expect(await screen.findByText('Drag a .cbz file or a folder here')).toBeInTheDocument()
})

test('an unavailable database shows a notice', async () => {
  client.startupNotice.mockResolvedValue('DB_UNAVAILABLE')
  render(<App />)
  expect(await screen.findByRole('status')).toHaveTextContent(
    'The local library could not be opened',
  )
})
