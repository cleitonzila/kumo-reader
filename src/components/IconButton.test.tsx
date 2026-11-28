import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { BookOpen } from 'lucide-react'
import { expect, test, vi } from 'vitest'
import { IconButton } from './IconButton'

test('has an accessible name and tooltip from its label', async () => {
  const onClick = vi.fn()
  render(<IconButton icon={BookOpen} label="Abrir arquivo" onClick={onClick} />)
  const btn = screen.getByRole('button', { name: 'Abrir arquivo' })
  expect(btn).toHaveAttribute('title', 'Abrir arquivo')
  expect(btn.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
  await userEvent.click(btn)
  expect(onClick).toHaveBeenCalled()
})
