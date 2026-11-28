import { useCallback, useEffect, useRef, useState } from 'react'

/** Reader controls that hide after `delayMs` without interaction. */
export function useAutoHide(delayMs = 2500) {
  const [visible, setVisible] = useState(true)
  const pinned = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const schedule = useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      if (!pinned.current) setVisible(false)
    }, delayMs)
  }, [delayMs])

  useEffect(() => {
    schedule()
    return () => {
      if (timer.current) clearTimeout(timer.current)
    }
  }, [schedule])

  const poke = useCallback(() => {
    setVisible(true)
    schedule()
  }, [schedule])

  const pin = useCallback(
    (on: boolean) => {
      pinned.current = on
      if (on) setVisible(true)
      else schedule()
    },
    [schedule],
  )

  const toggle = useCallback(() => {
    setVisible((v) => {
      if (!v) schedule()
      return !v
    })
  }, [schedule])

  return { visible, poke, pin, toggle }
}
