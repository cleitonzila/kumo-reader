import { X } from 'lucide-react'
import { useEffect } from 'react'
import { t } from '../i18n'
import { type Toast as ToastData, useAppStore } from '../state/appStore'

const TOAST_MS = 5000

function ToastItem({ toast }: { toast: ToastData }) {
  const dismiss = useAppStore((s) => s.dismiss)
  useEffect(() => {
    const id = setTimeout(() => dismiss(toast.id), TOAST_MS)
    return () => clearTimeout(id)
  }, [toast.id, dismiss])
  return (
    <div
      role="status"
      className="flex items-center gap-3 rounded-[var(--radius-md)] border border-[var(--border)]/40 bg-[var(--surface)] px-4 py-2.5 text-sm text-[var(--text)] shadow-lg"
    >
      <span>{toast.message}</span>
      <button
        type="button"
        aria-label={t('toast.close')}
        className="kumo-focus text-[var(--muted)]"
        onClick={() => dismiss(toast.id)}
      >
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  )
}

export function Toasts() {
  const toasts = useAppStore((s) => s.toasts)
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-6 z-50 flex flex-col items-center gap-2">
      {toasts.map((toast) => (
        <div key={toast.id} className="pointer-events-auto">
          <ToastItem toast={toast} />
        </div>
      ))}
    </div>
  )
}
