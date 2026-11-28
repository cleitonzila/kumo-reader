import { useState } from 'react'
import { t } from '../../i18n'
import type { Direction } from '../../ipc/bindings/Direction'

type Props = { page: number; pageCount: number; direction: Direction; onGo(page: number): void }

/** The target page shows while dragging and is opened on release. */
export function ProgressBar({ page, pageCount, direction, onGo }: Props) {
  const [preview, setPreview] = useState<number | null>(null)
  const shown = preview ?? page
  const commit = () => {
    if (preview !== null) onGo(preview)
    setPreview(null)
  }
  return (
    <div className="flex items-center gap-4 px-5 py-3">
      <span className="min-w-20 tabular-nums text-sm text-[var(--muted)]">
        {t('reader.counter', { page: shown, total: pageCount })}
      </span>
      <input
        type="range"
        min={1}
        max={pageCount}
        value={shown}
        dir={direction}
        aria-label={t('reader.progress')}
        aria-valuetext={t('reader.announce', { page: shown, total: pageCount })}
        onChange={(e) => setPreview(Number(e.target.value))}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
        className="kumo-focus h-1 flex-1 cursor-pointer accent-[var(--accent)]"
      />
    </div>
  )
}
