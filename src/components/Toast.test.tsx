import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { useAppStore } from '../state/appStore'
import { Toasts } from './Toast'

beforeEach(() => useAppStore.setState(useAppStore.getInitialState()))
afterEach(() => vi.useRealTimers())

test('the close button dismisses it', async () => {
  render(<Toasts />)
  act(() => useAppStore.getState().toast('3 books added'))
  expect(screen.getByRole('status')).toHaveTextContent('3 books added')
  await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
  expect(screen.queryByText('3 books added')).toBeNull()
})

test('dismisses itself after 5 seconds', () => {
  vi.useFakeTimers()
  render(<Toasts />)
  act(() => useAppStore.getState().toast('hello'))
  expect(screen.getByText('hello')).toBeInTheDocument()
  act(() => vi.advanceTimersByTime(5000))
  expect(screen.queryByText('hello')).toBeNull()
})
