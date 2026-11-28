import type { LucideIcon } from 'lucide-react'

type Props = {
  icon: LucideIcon
  /** The accessible name and the tooltip. */
  label: string
  /** Shown beside the icon; a pressed button with text is filled with the accent. */
  text?: string
  onClick(): void
  pressed?: boolean
}

export function IconButton({ icon: Icon, label, text, onClick, pressed }: Props) {
  const shape = text
    ? 'mx-1 h-9 gap-2 rounded-full pr-4 pl-3 text-[13.5px] font-semibold hover:not-aria-pressed:bg-[var(--surface-2)] aria-pressed:bg-[var(--accent)] aria-pressed:text-[var(--accent-text)]'
    : 'size-9 justify-center rounded-[var(--radius-sm)] hover:bg-[var(--surface-2)]'
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      onClick={onClick}
      className={`kumo-focus inline-flex items-center text-[var(--text)] transition-colors duration-[var(--duration-fast)] ${shape}`}
    >
      <Icon size={text ? 18 : 20} strokeWidth={1.75} aria-hidden="true" />
      {text && <span>{text}</span>}
    </button>
  )
}
