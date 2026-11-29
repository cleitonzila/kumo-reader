import { act, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import type { OpenIntent } from '../../ipc/bindings/OpenIntent'
import { useAppStore } from '../../state/appStore'
import * as client from '../../test/client'
import { book } from '../../test/fixtures'

type DragEvent = { payload: { type: string; paths?: string[]; position?: unknown } }
const drag = vi.hoisted(() => ({ handler: null as null | ((e: DragEvent) => void) }))
vi.mock('@tauri-apps/api/webview', () => ({
  getCurrentWebview: () => ({
    onDragDropEvent: async (h: (e: DragEvent) => void) => {
      drag.handler = h
      return () => {}
    },
  }),
}))
vi.mock('../../ipc/client', () => import('../../test/client'))

import { DropZone } from './DropZone'

const fire = (payload: DragEvent['payload']) => act(async () => drag.handler!({ payload }))
beforeEach(() => {
  useAppStore.setState(useAppStore.getInitialState())
})

async function mounted() {
  render(<DropZone />)
  await waitFor(() => expect(drag.handler).not.toBeNull())
}

test('shows "Drop to open" with the file name for one cbz', async () => {
  await mounted()
  await fire({ type: 'enter', paths: ['/m/Saga v01.cbz'] })
  expect(screen.getByText('Drop to open')).toBeInTheDocument()
  expect(screen.getByText('Saga v01.cbz')).toBeInTheDocument()
})

test('shows the cbz-only message for other files', async () => {
  client.classifyPaths.mockResolvedValue('reject')
  await mounted()
  await fire({ type: 'enter', paths: ['/m/notas.pdf'] })
  expect(screen.getByText('Mamedanuki opens .cbz files')).toBeInTheDocument()
})

test('shows a neutral message when enter carries no paths', async () => {
  await mounted()
  await fire({ type: 'enter' })
  expect(screen.getByText('Drop to open or add')).toBeInTheDocument()
})

test('a classification that resolves after leave does not re-show the overlay', async () => {
  let resolve!: (v: OpenIntent) => void
  client.classifyPaths.mockImplementationOnce(() => new Promise((r) => (resolve = r)))
  await mounted()
  const entering = fire({ type: 'enter', paths: ['/m/a.cbz'] })
  await fire({ type: 'leave' })
  await act(async () => resolve('open'))
  await entering
  expect(screen.queryByText('Drop to open')).toBeNull()
})

test('hides after leave', async () => {
  await mounted()
  await fire({ type: 'enter', paths: ['/m/a.cbz'] })
  await fire({ type: 'leave' })
  expect(screen.queryByText('Drop to open')).toBeNull()
})

test('dropping one cbz opens it in the reader and reports what was ignored', async () => {
  const opened = book()
  client.openPaths.mockResolvedValue({ opened, added: 0, ignored: 1 })
  await mounted()
  await fire({ type: 'enter', paths: ['/m/Saga v01.cbz', '/m/notas.pdf'] })
  await fire({ type: 'drop', paths: ['/m/Saga v01.cbz', '/m/notas.pdf'] })
  expect(client.openPaths).toHaveBeenCalledWith(['/m/Saga v01.cbz', '/m/notas.pdf'])
  expect(screen.queryByText('Drop to open')).toBeNull()
  expect(useAppStore.getState().screen).toEqual({ kind: 'reader', book: opened })
  expect(useAppStore.getState().toasts.map((t) => t.message)).toEqual(['1 item ignored'])
})

test('a folder says folders come later, on the overlay and on drop', async () => {
  client.classifyPaths.mockResolvedValue('foldersUnsupported')
  await mounted()
  await fire({ type: 'enter', paths: ['/m/Saga'] })
  expect(screen.getByText('Folders in the library are coming soon.')).toBeInTheDocument()
  await fire({ type: 'drop', paths: ['/m/Saga'] })
  expect(client.openPaths).not.toHaveBeenCalled()
  expect(useAppStore.getState().toasts.map((t) => t.message)).toEqual([
    'Folders in the library are coming soon.',
  ])
})

test('dropping three cbz while reading keeps the reader', async () => {
  useAppStore.getState().showReader(book())
  client.classifyPaths.mockResolvedValue('add')
  client.openPaths.mockResolvedValue({ opened: null, added: 3, ignored: 0 })
  await mounted()
  await fire({ type: 'drop', paths: ['/a.cbz', '/b.cbz', '/c.cbz'] })
  expect(useAppStore.getState().screen.kind).toBe('reader')
  expect(useAppStore.getState().toasts.map((t) => t.message)).toEqual(['3 books added'])
})

test('dropping a pdf only toasts and keeps the screen', async () => {
  client.classifyPaths.mockResolvedValue('reject')
  await mounted()
  await fire({ type: 'drop', paths: ['/m/notas.pdf'] })
  expect(client.openPaths).not.toHaveBeenCalled()
  expect(useAppStore.getState().screen.kind).toBe('home')
  expect(useAppStore.getState().toasts.map((t) => t.message)).toEqual([
    'Mamedanuki opens .cbz files',
  ])
})

test('a failed open shows the error screen', async () => {
  client.openPaths.mockRejectedValue({
    code: 'NOT_A_ZIP',
    looksLikeRar: true,
    path: '/m/antigo.cbz',
  })
  await mounted()
  await fire({ type: 'drop', paths: ['/m/antigo.cbz'] })
  expect(useAppStore.getState().screen).toMatchObject({
    kind: 'error',
    error: { code: 'NOT_A_ZIP' },
  })
})
