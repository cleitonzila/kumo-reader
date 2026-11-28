import { vi } from 'vitest'
import type * as api from '../ipc/client'
import type { VocabStatus } from '../ipc/bindings/VocabStatus'
import { settings, vocabStatus as status, vocabUi } from './fixtures'

// The one mock of ipc/client: `vi.mock('…/ipc/client', () => import('…/test/client'))`.
// Every mock is back to these defaults before each test (`mockReset` in vite.config.ts).

const pending = () => new Promise<never>(() => {})
const statusListeners = new Set<(s: VocabStatus) => void>()

/** Sends a `vocab-status` event to the app. */
export const emitVocabStatus = (s: VocabStatus) => statusListeners.forEach((l) => l(s))

export const classifyPaths = vi.fn<typeof api.classifyPaths>(async () => 'open')
export const openPaths = vi.fn<typeof api.openPaths>(async () => ({
  opened: null,
  added: 0,
  ignored: 0,
}))
export const setProgress = vi.fn<typeof api.setProgress>(async () => {})
export const closeBook = vi.fn<typeof api.closeBook>(async () => {})
export const setBookSettings = vi.fn<typeof api.setBookSettings>(async (_id, patch) => ({
  mode: 'single',
  direction: 'ltr',
  fit: 'window',
  coverAlone: true,
  ...patch,
}))
export const getSettings = vi.fn<typeof api.getSettings>(async () => settings())
export const startupNotice = vi.fn<typeof api.startupNotice>(async () => null)
export const uiReady = vi.fn<typeof api.uiReady>(async () => {})

export const vocabStatus = vi.fn<typeof api.vocabStatus>(async () => status())
export const onVocabStatus = vi.fn<typeof api.onVocabStatus>(async (cb) => {
  statusListeners.add(cb)
  return () => statusListeners.delete(cb)
})
export const vocabGetUi = vi.fn<typeof api.vocabGetUi>(async () => vocabUi())
export const vocabUpdateUi = vi.fn<typeof api.vocabUpdateUi>(async (patch) => ({
  ...vocabUi(),
  ...patch,
}))
export const vocabPage = vi.fn<typeof api.vocabPage>(pending)
export const vocabTranslate = vi.fn<typeof api.vocabTranslate>(pending)
export const vocabAddName = vi.fn<typeof api.vocabAddName>(async () => {})
export const vocabRemoveName = vi.fn<typeof api.vocabRemoveName>(async () => {})
export const vocabPrefetch = vi.fn<typeof api.vocabPrefetch>(async () => 0)
export const vocabClearPrefetch = vi.fn<typeof api.vocabClearPrefetch>(async () => 0)
export const vocabRetry = vi.fn<typeof api.vocabRetry>(async () => {})
