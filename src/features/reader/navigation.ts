import type { Direction } from '../../ipc/bindings/Direction'

export type NavState = { page: number; pageCount: number; atEnd: boolean }
export type NavAction =
  | { type: 'next' }
  | { type: 'prev' }
  | { type: 'first' }
  | { type: 'last' }
  | { type: 'goto'; page: number }
export type Side = 'forward' | 'back' | 'center'
export type ReaderCommand =
  | NavAction
  | 'toggleFullscreen'
  | 'escape'
  | 'gotoDialog'
  | 'cycleFit'
  | 'toggleDirection'
  | 'zoomIn'
  | 'zoomOut'
  | 'zoomReset'
  | 'toggleVocab'
  // Space scrolls an oversized page first and turns only at its edge.
  | 'scrollForward'
  | 'scrollBack'
export type KeyInput = {
  key: string
  shiftKey: boolean
  metaKey: boolean
  ctrlKey: boolean
  inTextField: boolean
}

const clamp = (n: number, max: number) =>
  Math.min(Math.max(1, Math.trunc(n) || 1), Math.max(1, max))

export function navReducer(s: NavState, a: NavAction): NavState {
  const go = (page: number): NavState => ({ ...s, page: clamp(page, s.pageCount), atEnd: false })
  switch (a.type) {
    case 'next':
      return s.page >= s.pageCount ? { ...s, atEnd: true } : go(s.page + 1)
    case 'prev':
      return s.atEnd ? { ...s, atEnd: false } : go(s.page - 1)
    case 'first':
      return go(1)
    case 'last':
      return go(s.pageCount)
    case 'goto':
      return go(a.page)
  }
}

export function clickZone(x: number, width: number, dir: Direction): Side {
  const third = x / width
  if (third > 1 / 3 && third < 2 / 3) return 'center'
  const right = third >= 2 / 3
  return right === (dir === 'ltr') ? 'forward' : 'back'
}

const NEXT: NavAction = { type: 'next' }
const PREV: NavAction = { type: 'prev' }

/** Maps a key press to a reader command; arrows follow the reading direction. */
export function keyToCommand(e: KeyInput, dir: Direction, isMac: boolean): ReaderCommand | null {
  if (e.key === 'Escape') return 'escape'
  if (e.inTextField) return null
  const mod = isMac ? e.metaKey : e.ctrlKey
  const anyMod = e.metaKey || e.ctrlKey
  if (isMac && e.ctrlKey && e.metaKey && e.key.toLowerCase() === 'f') return 'toggleFullscreen'
  if (mod) {
    switch (e.key.toLowerCase()) {
      case 'g':
        return 'gotoDialog'
      case '=':
      case '+':
        return 'zoomIn'
      case '-':
        return 'zoomOut'
      case '0':
        return 'zoomReset'
    }
    return null
  }
  if (anyMod) return null
  switch (e.key) {
    case 'ArrowRight':
      return dir === 'ltr' ? NEXT : PREV
    case 'ArrowLeft':
      return dir === 'ltr' ? PREV : NEXT
    case ' ':
      return e.shiftKey ? 'scrollBack' : 'scrollForward'
    case 'PageDown':
      return NEXT
    case 'PageUp':
      return PREV
    case 'Home':
      return { type: 'first' }
    case 'End':
      return { type: 'last' }
    case 'F11':
      return 'toggleFullscreen'
  }
  switch (e.key.toLowerCase()) {
    case 'f':
      return 'toggleFullscreen'
    case 'a':
      return 'cycleFit'
    case 'r':
      return 'toggleDirection'
    case 'v':
      return 'toggleVocab'
  }
  return null
}
