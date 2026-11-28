import { BookCheck } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { Button } from '../../components/Button'
import { t } from '../../i18n'

/** Shown past the last page. */
export function EndPanel({ title, onBack }: { title: string; onBack(): void }) {
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => button.current?.focus(), [])
  return (
    <div
      data-testid="end-panel"
      className="absolute inset-0 z-20 flex items-center justify-center bg-[var(--overlay)]"
    >
      <div className="flex flex-col items-center gap-3 text-center">
        <BookCheck
          size={40}
          strokeWidth={1.5}
          aria-hidden="true"
          className="text-[var(--accent)]"
        />
        <h2 className="text-lg font-semibold">{t('reader.endTitle')}</h2>
        <p className="text-sm text-[var(--muted)]">{title}</p>
        <Button ref={button} onClick={onBack} className="mt-2">
          {t('reader.back')}
        </Button>
      </div>
    </div>
  )
}
