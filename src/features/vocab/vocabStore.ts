import { create } from 'zustand'
import type { VocabPage } from '../../ipc/bindings/VocabPage'
import type { VocabStatus } from '../../ipc/bindings/VocabStatus'
import type { VocabUiConfig } from '../../ipc/bindings/VocabUiConfig'
import type { VocabUiPatch } from '../../ipc/bindings/VocabUiPatch'
import {
  vocabAddName,
  vocabPage,
  vocabRemoveName,
  vocabRetry,
  vocabUpdateUi,
} from '../../ipc/client'

/** The page a result was asked for: it is kept only while that page is on screen. */
export type PageKey = { bookId: number; page: number }

export type VocabPageState = PageKey & { loading: boolean; result?: VocabPage; failed?: boolean }

export type VocabTranslationState = PageKey & { loading: boolean; texts?: Record<string, string> }

type VocabState = {
  status: VocabStatus
  ui: VocabUiConfig | null
  page: VocabPageState | null
  translation: VocabTranslationState | null
}

export const useVocabStore = create<VocabState>()(() => ({
  status: {
    state: 'starting',
    reason: null,
    device: null,
    translation: null,
    translationReason: null,
  },
  ui: null,
  page: null,
  translation: null,
}))

export const useVocabPanelOpen = () => useVocabStore((s) => !!s.ui?.panelOpen)

export const sameKey = (a: PageKey | null, b: PageKey | null): boolean =>
  !!a && !!b && a.bookId === b.bookId && a.page === b.page

const ignore = () => {}

/** Shown at once, saved in the background. */
export function updateVocabUi(patch: VocabUiPatch) {
  const { ui } = useVocabStore.getState()
  if (ui) useVocabStore.setState({ ui: { ...ui, ...patch } })
  void vocabUpdateUi(patch).catch(ignore)
}

export function toggleVocabPanel() {
  const { ui } = useVocabStore.getState()
  if (ui) updateVocabUi({ panelOpen: !ui.panelOpen })
}

export const retryVocab = () => void vocabRetry().catch(ignore)

/** The page on screen again, quietly: names changed how its pieces are cut. */
export async function refreshPage() {
  const shown = useVocabStore.getState().page
  if (!shown) return
  const { bookId, page } = shown
  try {
    const result = await vocabPage(bookId, page)
    if (sameKey(useVocabStore.getState().page, shown))
      useVocabStore.setState({ page: { bookId, page, loading: false, result } })
  } catch {
    // The page already on screen stays; the next page turn asks again.
  }
}

export const addName = (surface: string) => vocabAddName(surface).catch(ignore).then(refreshPage)
export const removeName = (surface: string) =>
  vocabRemoveName(surface).catch(ignore).then(refreshPage)
