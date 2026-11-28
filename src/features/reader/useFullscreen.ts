import { getCurrentWindow } from '@tauri-apps/api/window'
import { useCallback, useEffect, useState } from 'react'

/** The window's fullscreen state, including changes the OS makes (green button, system keys). */
export function useFullscreen() {
  const [fullscreen, setFullscreen] = useState(false)

  useEffect(() => {
    const w = getCurrentWindow()
    let alive = true
    let unlisten: (() => void) | undefined
    const sync = () =>
      void w
        .isFullscreen()
        .then((fs) => alive && setFullscreen(fs))
        .catch(() => {})
    // Tauri has no fullscreen event; entering or leaving fullscreen resizes the window.
    void w.onResized(sync).then((u) => (alive ? (unlisten = u) : u()))
    sync()
    return () => {
      alive = false
      unlisten?.()
    }
  }, [])

  const toggle = useCallback(async () => {
    const w = getCurrentWindow()
    const next = !(await w.isFullscreen())
    await w.setFullscreen(next)
    setFullscreen(next)
  }, [])

  /** True when there was fullscreen to leave. */
  const exit = useCallback(async () => {
    const w = getCurrentWindow()
    if (!(await w.isFullscreen())) return false
    await w.setFullscreen(false)
    setFullscreen(false)
    return true
  }, [])

  return { fullscreen, toggle, exit }
}
