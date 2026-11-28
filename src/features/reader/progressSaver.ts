/**
 * Coalesces page changes: the latest page is saved at most `delayMs` after
 * the first unsaved change, even while turning continuously.
 * `flush` writes the pending page at once, for closing a book or the app.
 */
export const SAVE_DELAY_MS = 1000

export function createProgressSaver(
  save: (page: number) => Promise<void>,
  delayMs = SAVE_DELAY_MS,
) {
  let pending: number | null = null
  let timer: ReturnType<typeof setTimeout> | null = null

  const run = async () => {
    if (timer) clearTimeout(timer)
    timer = null
    if (pending === null) return
    const page = pending
    pending = null
    await save(page).catch(() => {})
  }

  return {
    onPage(page: number) {
      pending = page
      timer ??= setTimeout(() => void run(), delayMs)
    },
    flush: run,
  }
}
