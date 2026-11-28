import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { useAppStore } from '../../state/appStore'
import type { ErrorCode } from '../../ipc/bindings/ErrorCode'
import * as client from '../../test/client'
import { book } from '../../test/fixtures'

vi.mock('../../ipc/client', () => import('../../test/client'))

import { ErrorScreen } from './ErrorScreen'

beforeEach(() => useAppStore.setState(useAppStore.getInitialState()))

// Every code, checked by the compiler: a new one fails here until it is listed.
const CODES = Object.keys({
  NOT_FOUND: 1,
  PERMISSION_DENIED: 1,
  NOT_A_ZIP: 1,
  ENCRYPTED: 1,
  NO_PAGES: 1,
  CORRUPT_ARCHIVE: 1,
  IO_ERROR: 1,
  PAGE_UNREADABLE: 1,
} satisfies Record<ErrorCode, 1>) as ErrorCode[]

test.each(CODES)('%s shows a message, never the raw code', (code) => {
  render(<ErrorScreen error={{ code, looksLikeRar: false, path: '/m/x.cbz' }} />)
  expect(screen.getByRole('button', { name: 'Voltar à biblioteca' })).toBeInTheDocument()
  expect(document.body.textContent).not.toMatch(/error\.|NOT_|ERROR|PAGE_/)
})

test('a missing file can be retried; a broken one cannot', () => {
  const { unmount } = render(
    <ErrorScreen error={{ code: 'NOT_FOUND', looksLikeRar: false, path: '/m/x.cbz' }} />,
  )
  expect(screen.getByText(/Arquivo não encontrado/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Tentar novamente' })).toBeInTheDocument()
  unmount()
  render(<ErrorScreen error={{ code: 'NOT_A_ZIP', looksLikeRar: false, path: '/m/x.cbz' }} />)
  expect(screen.queryByRole('button', { name: 'Tentar novamente' })).toBeNull()
})

test('a renamed RAR gets the extra sentence', () => {
  render(<ErrorScreen error={{ code: 'NOT_A_ZIP', looksLikeRar: true, path: '/m/antigo.cbz' }} />)
  expect(screen.getByText(/parece ser um arquivo RAR \(CBR\)/)).toBeInTheDocument()
})

test('back goes home and retry reopens the file', async () => {
  client.openPaths.mockResolvedValue({ opened: book(), added: 0, ignored: 0 })
  render(<ErrorScreen error={{ code: 'NOT_FOUND', looksLikeRar: false, path: '/m/x.cbz' }} />)
  await userEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }))
  await waitFor(() => expect(useAppStore.getState().screen.kind).toBe('reader'))
  expect(client.openPaths).toHaveBeenCalledWith(['/m/x.cbz'])
  await userEvent.click(screen.getByRole('button', { name: 'Voltar à biblioteca' }))
  expect(useAppStore.getState().screen.kind).toBe('home')
})
