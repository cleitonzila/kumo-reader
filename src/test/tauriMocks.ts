import { vi } from 'vitest'

type Handler = (e: { payload: unknown }) => void
const handlers = new Map<string, Handler[]>()

export function emitEvent(name: string, payload: unknown) {
  for (const h of handlers.get(name) ?? []) h({ payload })
}

export function resetEvents() {
  handlers.clear()
}

export const listen = vi.fn(async (name: string, h: Handler) => {
  handlers.set(name, [...(handlers.get(name) ?? []), h])
  return () =>
    handlers.set(
      name,
      (handlers.get(name) ?? []).filter((x) => x !== h),
    )
})

export function mockColorScheme(dark: boolean) {
  const listeners = new Set<(e: MediaQueryListEvent) => void>()
  const mql = {
    matches: dark,
    media: '(prefers-color-scheme: dark)',
    addEventListener: (_: string, l: (e: MediaQueryListEvent) => void) => listeners.add(l),
    removeEventListener: (_: string, l: (e: MediaQueryListEvent) => void) => listeners.delete(l),
  }
  window.matchMedia = vi.fn(() => mql as unknown as MediaQueryList)
  return {
    set(next: boolean) {
      mql.matches = next
      for (const l of listeners) l({ matches: next } as MediaQueryListEvent)
    },
  }
}
