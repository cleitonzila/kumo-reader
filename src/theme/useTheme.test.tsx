import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import * as client from '../test/client'
import { settings } from '../test/fixtures'
import { mockColorScheme } from '../test/tauriMocks'

vi.mock('../ipc/client', () => import('../test/client'))

import { useTheme } from './useTheme'

const applied = () => document.documentElement.dataset.theme

beforeEach(() => {
  delete document.documentElement.dataset.theme
})

test('follows the system theme without reload', async () => {
  const scheme = mockColorScheme(false)
  renderHook(() => useTheme())
  await waitFor(() => expect(applied()).toBe('light'))
  act(() => scheme.set(true))
  expect(applied()).toBe('dark')
})

test('an explicit light theme overrides a dark system', async () => {
  client.getSettings.mockResolvedValue(settings({ theme: 'light' }))
  mockColorScheme(true)
  renderHook(() => useTheme())
  await waitFor(() => expect(applied()).toBe('light'))
})
