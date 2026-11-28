import { BookOpen } from 'lucide-react'
import { Button } from '../../components/Button'
import { t } from '../../i18n'
import { openFileDialog } from './open'

/** Home screen with nothing open: drop instruction and an open button. */
export function EmptyState() {
  return (
    <section className="flex size-full items-center justify-center p-8">
      <div className="flex w-full max-w-xl flex-col items-center gap-4 rounded-[var(--radius-lg)] border-2 border-dashed border-[var(--border)] px-10 py-16 text-center">
        <BookOpen size={40} strokeWidth={1.5} aria-hidden="true" className="text-[var(--accent)]" />
        <h1 className="text-lg font-semibold">{t('open.emptyTitle')}</h1>
        <p className="text-sm text-[var(--muted)]">{t('open.emptyHint')}</p>
        <Button onClick={() => void openFileDialog()} className="mt-2">
          {t('open.openFile')}
        </Button>
      </div>
    </section>
  )
}
