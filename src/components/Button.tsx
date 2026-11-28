import type { ComponentProps } from 'react'

const VARIANTS = {
  primary: 'bg-[var(--accent)] text-[var(--accent-text)] hover:opacity-90',
  secondary: 'border border-[var(--border)]',
}

const SIZES = { md: 'px-4 py-2', sm: 'px-3 py-1.5' }

type Props = {
  variant?: keyof typeof VARIANTS
  size?: keyof typeof SIZES
} & ComponentProps<'button'>

export function Button({
  variant = 'primary',
  size = 'md',
  type = 'button',
  className = '',
  ...rest
}: Props) {
  return (
    <button
      type={type}
      className={`kumo-focus rounded-[var(--radius-sm)] ${SIZES[size]} text-sm font-medium transition-opacity duration-[var(--duration-fast)] ${VARIANTS[variant]} ${className}`}
      {...rest}
    />
  )
}
