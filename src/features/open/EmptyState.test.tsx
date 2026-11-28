import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { useAppStore } from '../../state/appStore'
import * as client from '../../test/client'
import { book } from '../../test/fixtures'

const dialog = vi.hoisted(() => ({ open: vi.fn() }))
vi.mock('@tauri-apps/plugin-dialog', () => dialog)
vi.mock('../../ipc/client', () => import('../../test/client'))

import { EmptyState } from './EmptyState'
import { useOpenShortcut } from './open'

const DIALOG_OPTS = {
  multiple: true,
  directory: false,
  filters: [{ name: 'CBZ', extensions: ['cbz'] }],
}

function Harness() {
  useOpenShortcut()
  return <EmptyState />
}

beforeEach(() => {
  useAppStore.setState(useAppStore.getInitialState())
})

test('shows the drop instruction and an open button', () => {
  render(<EmptyState />)
  expect(screen.getByText('Arraste um arquivo .cbz ou uma pasta para cá')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Abrir arquivo…' })).toBeInTheDocument()
})

test('the open button uses the native dialog filtered to cbz', async () => {
  dialog.open.mockResolvedValue(['/m/a.cbz'])
  client.openPaths.mockResolvedValue({ opened: book(), added: 0, ignored: 0 })
  render(<EmptyState />)
  await userEvent.click(screen.getByRole('button', { name: 'Abrir arquivo…' }))
  expect(dialog.open).toHaveBeenCalledWith(DIALOG_OPTS)
  await waitFor(() => expect(client.openPaths).toHaveBeenCalledWith(['/m/a.cbz']))
  expect(useAppStore.getState().screen.kind).toBe('reader')
})

test.each([{ ctrlKey: true }, { metaKey: true }])(
  'Ctrl/Cmd+O opens the dialog (%o)',
  async (mods) => {
    dialog.open.mockResolvedValue(null)
    render(<Harness />)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'o', ...mods }))
    await waitFor(() => expect(dialog.open).toHaveBeenCalledWith(DIALOG_OPTS))
    expect(client.openPaths).not.toHaveBeenCalled()
  },
)
