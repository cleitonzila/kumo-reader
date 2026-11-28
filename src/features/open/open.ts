import { open } from '@tauri-apps/plugin-dialog'
import { useEffect } from 'react'
import { t } from '../../i18n'
import type { BooksAdded } from '../../ipc/bindings/BooksAdded'
import { openPaths } from '../../ipc/client'
import { isCommandError } from '../../ipc/errors'
import { useAppStore } from '../../state/appStore'

/** Toasts for a batch that was added rather than opened. */
export function notifyAdded({ added, ignored }: BooksAdded) {
  const { toast } = useAppStore.getState()
  if (added > 0) toast(t('open.booksAdded', { count: added }))
  if (ignored > 0) toast(t('open.itemsIgnored', { count: ignored }))
}

/** Every way of opening files ends here: one backend entry point, one way to show the outcome. */
export async function openAndShow(paths: string[]): Promise<void> {
  try {
    const r = await openPaths(paths)
    if (r.opened) useAppStore.getState().showReader(r.opened)
    notifyAdded(r)
  } catch (e) {
    if (isCommandError(e)) useAppStore.getState().showError(e)
  }
}

/** "Abrir arquivo…". */
export async function openFileDialog(): Promise<void> {
  const picked = await open({
    multiple: true,
    directory: false,
    filters: [{ name: 'CBZ', extensions: ['cbz'] }],
  })
  const paths = picked === null ? [] : Array.isArray(picked) ? picked : [picked]
  if (paths.length > 0) await openAndShow(paths)
}

export function useOpenShortcut(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') {
        e.preventDefault()
        void openFileDialog()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
