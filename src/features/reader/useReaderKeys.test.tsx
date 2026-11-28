import { render } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { useReaderKeys } from './useReaderKeys'

function Harness({ onCommand }: { onCommand: (c: unknown) => void }) {
  useReaderKeys(onCommand, 'ltr')
  return <input aria-label="campo" />
}

test('maps window keydown to reader commands and prevents the default', () => {
  const onCommand = vi.fn()
  render(<Harness onCommand={onCommand} />)
  const e = new KeyboardEvent('keydown', { key: 'ArrowRight', cancelable: true, bubbles: true })
  document.body.dispatchEvent(e)
  expect(onCommand.mock.calls[0][0]).toEqual({ type: 'next' })
  expect(e.defaultPrevented).toBe(true)
})

test('ignores single keys typed into a text field', () => {
  const onCommand = vi.fn()
  const { getByLabelText } = render(<Harness onCommand={onCommand} />)
  getByLabelText('campo').dispatchEvent(new KeyboardEvent('keydown', { key: 'f', bubbles: true }))
  expect(onCommand).not.toHaveBeenCalled()
})

test('a key a widget already handled is not a command', () => {
  const onCommand = vi.fn()
  render(<Harness onCommand={onCommand} />)
  const e = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true, bubbles: true })
  e.preventDefault()
  document.body.dispatchEvent(e)
  expect(onCommand).not.toHaveBeenCalled()
})

test('unmapped keys pass through untouched', () => {
  const onCommand = vi.fn()
  render(<Harness onCommand={onCommand} />)
  const e = new KeyboardEvent('keydown', { key: 'x', cancelable: true, bubbles: true })
  document.body.dispatchEvent(e)
  expect(onCommand).not.toHaveBeenCalled()
  expect(e.defaultPrevented).toBe(false)
})
