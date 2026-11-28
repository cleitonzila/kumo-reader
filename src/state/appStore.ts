import { create } from 'zustand'
import type { CommandError } from '../ipc/bindings/CommandError'
import type { OpenedBook } from '../ipc/bindings/OpenedBook'

export type Screen =
  { kind: 'home' } | { kind: 'reader'; book: OpenedBook } | { kind: 'error'; error: CommandError }
export type Toast = { id: number; message: string }

type AppState = {
  screen: Screen
  toasts: Toast[]
  showReader(book: OpenedBook): void
  showError(error: CommandError): void
  goHome(): void
  toast(message: string): void
  dismiss(id: number): void
}

let nextToastId = 1

export const useAppStore = create<AppState>()((set) => ({
  screen: { kind: 'home' },
  toasts: [],
  showReader: (book) => set({ screen: { kind: 'reader', book } }),
  showError: (error) => set({ screen: { kind: 'error', error } }),
  goHome: () => set({ screen: { kind: 'home' } }),
  toast: (message) => set((s) => ({ toasts: [...s.toasts, { id: nextToastId++, message }] })),
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}))
