import { useState, type KeyboardEvent } from 'react'
import { t } from '../../i18n'
import type { Segment } from './grouping'

type Pick = { from: number; to: number; done: boolean }

/**
 * Marks a character name by hand: the reader taps the first and the last piece,
 * and the pieces between them are saved as one name. Punctuation cannot be picked; a single
 * one-character piece cannot be saved, so a particle is never marked by a stray tap.
 */
export function NamePicker({
  segments,
  onSave,
  onCancel,
}: {
  segments: Segment[]
  onSave(surface: string): void
  onCancel(): void
}) {
  const [pick, setPick] = useState<Pick | null>(null)
  const lo = pick ? Math.min(pick.from, pick.to) : -1
  const hi = pick ? Math.max(pick.from, pick.to) : -1
  const surface = segments
    .filter((s) => s.index >= lo && s.index <= hi)
    .map((s) => s.surface)
    .join('')
  const canSave = pick !== null && surface.length > 1

  const tap = (i: number) =>
    setPick((p) => (p && !p.done ? { ...p, to: i, done: true } : { from: i, to: i, done: false }))

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return
    e.preventDefault()
    onCancel()
  }

  return (
    <div
      onKeyDown={onKeyDown}
      className="flex flex-col gap-2.5 rounded-xl border border-[var(--hairline)] bg-[var(--bg)] px-3 py-2.5"
    >
      <p className="text-[12px] text-[var(--muted)]">{t('vocab.name.pick')}</p>
      <div
        lang="ja"
        className="flex flex-wrap gap-1 font-[family-name:var(--font-ja)] text-[17px] font-bold"
      >
        {segments.map((s) =>
          s.kind === 'punct' ? (
            <span key={s.index} className="px-0.5 py-1 text-[var(--muted)]">
              {s.surface}
            </span>
          ) : (
            <button
              key={s.index}
              type="button"
              aria-pressed={s.index >= lo && s.index <= hi}
              aria-label={t('vocab.name.piece', { n: s.index + 1, surface: s.surface })}
              onClick={() => tap(s.index)}
              className="kumo-focus rounded-md border border-[var(--hairline)] px-1.5 py-0.5 aria-pressed:border-[var(--kind-name)] aria-pressed:bg-[var(--surface-2)] aria-pressed:text-[var(--kind-name)]"
            >
              {s.surface}
            </button>
          ),
        )}
      </div>
      <div className="flex justify-end gap-2 text-[13px]">
        <button
          type="button"
          onClick={onCancel}
          className="kumo-focus rounded-full px-3 py-1 text-[var(--muted)] hover:text-[var(--text)]"
        >
          {t('vocab.name.cancel')}
        </button>
        <button
          type="button"
          disabled={!canSave}
          onClick={() => onSave(surface)}
          className="kumo-focus rounded-full bg-[var(--accent)] px-3 py-1 font-semibold text-[var(--accent-text)] disabled:opacity-40"
        >
          {t('vocab.name.save')}
        </button>
      </div>
    </div>
  )
}
