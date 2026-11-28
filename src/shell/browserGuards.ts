/**
 * Disables webview behaviors that make no sense in a desktop app:
 * reload, print, find in page, page zoom and the default context menu.
 * The app's own shortcuts still receive these events; only the browser default
 * is cancelled.
 */
const BLOCKED_WITH_MOD = new Set(['r', 'p', 'f', '=', '+', '-', '0'])

export function installBrowserGuards(target: Window): () => void {
  const onKey = (e: KeyboardEvent) => {
    const mod = e.ctrlKey || e.metaKey
    if (e.key === 'F5' || (mod && BLOCKED_WITH_MOD.has(e.key.toLowerCase()))) e.preventDefault()
  }
  const onContextMenu = (e: MouseEvent) => e.preventDefault()
  const onWheel = (e: WheelEvent) => {
    if (e.ctrlKey) e.preventDefault()
  }
  target.addEventListener('keydown', onKey)
  target.addEventListener('contextmenu', onContextMenu)
  target.addEventListener('wheel', onWheel, { passive: false })
  return () => {
    target.removeEventListener('keydown', onKey)
    target.removeEventListener('contextmenu', onContextMenu)
    target.removeEventListener('wheel', onWheel)
  }
}
