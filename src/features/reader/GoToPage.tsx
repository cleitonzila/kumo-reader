import { useState } from 'react'
import { Button } from '../../components/Button'
import { t } from '../../i18n'

type Props = { page: number; pageCount: number; onGo(page: number): void; onClose(): void }

/** "Ir para a página". Escape is handled by the reader's key map. */
export function GoToPage({ page, pageCount, onGo, onClose }: Props) {
  const [value, setValue] = useState(String(page))
  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-[var(--overlay)]">
      <form
        role="dialog"
        aria-modal="true"
        aria-label={t('reader.goTo')}
        className="flex flex-col gap-3 rounded-[var(--radius-md)] bg-[var(--surface)] p-5 shadow-xl"
        onSubmit={(e) => {
          e.preventDefault()
          const n = Number(value)
          if (Number.isFinite(n) && value.trim() !== '') onGo(n)
        }}
      >
        <label className="flex flex-col gap-1 text-sm">
          {t('reader.goToLabel')}
          <input
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            aria-describedby="goto-range"
            value={value}
            autoFocus
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => setValue(e.target.value.replace(/\D/g, ''))}
            className="kumo-focus w-40 rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--bg)] px-2 py-1 tabular-nums"
          />
        </label>
        <p id="goto-range" className="text-xs tabular-nums text-[var(--muted)]">
          1 – {pageCount}
        </p>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="kumo-focus px-3 py-1.5 text-sm">
            {t('reader.cancel')}
          </button>
          <Button type="submit" size="sm">
            {t('reader.goToSubmit')}
          </Button>
        </div>
      </form>
    </div>
  )
}
