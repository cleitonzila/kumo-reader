import { listen } from '@tauri-apps/api/event'
import { useEffect } from 'react'
import { Toasts } from './components/Toast'
import { t } from './i18n'
import type { BooksAdded } from './ipc/bindings/BooksAdded'
import type { CommandError } from './ipc/bindings/CommandError'
import type { OpenedBook } from './ipc/bindings/OpenedBook'
import type { StartupNotice } from './ipc/bindings/StartupNotice'
import { startupNotice, uiReady } from './ipc/client'
import { DropZone } from './features/open/DropZone'
import { EmptyState } from './features/open/EmptyState'
import { ErrorScreen } from './features/open/ErrorScreen'
import { notifyAdded, useOpenShortcut } from './features/open/open'
import { Reader } from './features/reader/Reader'
import { useAppStore } from './state/appStore'
import { useTheme } from './theme/useTheme'

const NOTICES = {
  DB_RECOVERED: 'notice.dbRecovered',
  DB_UNAVAILABLE: 'notice.dbUnavailable',
} as const satisfies Record<StartupNotice, string>

function useBackendEvents() {
  useEffect(() => {
    let cancelled = false
    const unlisten: Array<() => void> = []
    const store = useAppStore.getState
    void (async () => {
      unlisten.push(
        await listen<OpenedBook>('book-opened', (e) => store().showReader(e.payload)),
        await listen<CommandError>('open-failed', (e) => store().showError(e.payload)),
        await listen<BooksAdded>('books-added', (e) => notifyAdded(e.payload)),
      )
      if (cancelled) return unlisten.forEach((u) => u())
      const notice = await startupNotice().catch(() => null)
      if (notice) store().toast(t(NOTICES[notice]))
      await uiReady().catch(() => {})
    })()
    return () => {
      cancelled = true
      unlisten.forEach((u) => u())
    }
  }, [])
}

export default function App() {
  useTheme()
  useOpenShortcut()
  useBackendEvents()
  const screen = useAppStore((s) => s.screen)
  return (
    <>
      <main className="h-full">
        {screen.kind === 'home' && <EmptyState />}
        {screen.kind === 'error' && <ErrorScreen error={screen.error} />}
        {screen.kind === 'reader' && <Reader book={screen.book} />}
      </main>
      <DropZone />
      <Toasts />
    </>
  )
}
