import { TriangleAlert } from 'lucide-react'
import { Button } from '../../components/Button'
import { t } from '../../i18n'
import type { CommandError } from '../../ipc/bindings/CommandError'
import { FILE_ERRORS } from '../../ipc/errors'
import { useAppStore } from '../../state/appStore'
import { openAndShow } from './open'

/** Full-screen error for a book that could not be opened. */
export function ErrorScreen({ error }: { error: CommandError }) {
  const goHome = useAppStore((s) => s.goHome)
  const canRetry = FILE_ERRORS.includes(error.code) && error.path !== null
  return (
    <section role="alert" className="flex size-full items-center justify-center p-8">
      <div className="flex max-w-lg flex-col items-center gap-4 text-center">
        <TriangleAlert
          size={40}
          strokeWidth={1.5}
          aria-hidden="true"
          className="text-[var(--danger)]"
        />
        <h1 className="text-lg font-semibold">{t('error.title')}</h1>
        <p className="text-[var(--muted)]">{t(`error.${error.code}`)}</p>
        {error.code === 'NOT_A_ZIP' && error.looksLikeRar && (
          <p className="text-[var(--muted)]">{t('error.NOT_A_ZIP_RAR')}</p>
        )}
        <div className="mt-2 flex gap-3">
          {canRetry && (
            <Button onClick={() => void openAndShow([error.path!])}>{t('error.retry')}</Button>
          )}
          <Button variant="secondary" onClick={goHome}>
            {t('error.backToLibrary')}
          </Button>
        </div>
      </div>
    </section>
  )
}
