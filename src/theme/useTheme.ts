import { useEffect, useState } from 'react'
import { getSettings } from '../ipc/client'
import type { Theme } from '../ipc/bindings/Theme'

const QUERY = '(prefers-color-scheme: dark)'

/** Applies the theme preference, following the system live when it is `system`. */
export function useTheme(): void {
  const [theme, setTheme] = useState<Theme>('system')
  const [systemDark, setSystemDark] = useState(() => window.matchMedia(QUERY).matches)

  useEffect(() => {
    let alive = true
    getSettings()
      .then((s) => alive && setTheme(s.theme))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    const mql = window.matchMedia(QUERY)
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches)
    mql.addEventListener('change', onChange)
    return () => mql.removeEventListener('change', onChange)
  }, [])

  const resolved = theme === 'system' ? (systemDark ? 'dark' : 'light') : theme
  useEffect(() => {
    document.documentElement.dataset.theme = resolved
  }, [resolved])
}
