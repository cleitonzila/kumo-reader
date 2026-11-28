import { useEffect, useEffectEvent } from 'react'
import type { Direction } from '../../ipc/bindings/Direction'
import { keyToCommand, type ReaderCommand } from './navigation'

const IS_MAC = /Mac/i.test(navigator.platform || navigator.userAgent)

function inTextField(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)
}

/** The reader's key map. A key a focused widget already handled is not a command. */
export function useReaderKeys(onCommand: (c: ReaderCommand) => void, dir: Direction): void {
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (e.defaultPrevented) return
    const cmd = keyToCommand(
      {
        key: e.key,
        shiftKey: e.shiftKey,
        metaKey: e.metaKey,
        ctrlKey: e.ctrlKey,
        inTextField: inTextField(e.target),
      },
      dir,
      IS_MAC,
    )
    if (cmd === null) return
    e.preventDefault()
    onCommand(cmd)
  })
  // On document: keys bubble to it after React's root, where widgets handle theirs, and before
  // window, where the browser guards cancel webview defaults such as Ctrl+= page zoom.
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKey(e)
    document.addEventListener('keydown', listener)
    return () => document.removeEventListener('keydown', listener)
  }, [])
}
