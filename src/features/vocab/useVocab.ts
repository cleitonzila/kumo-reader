import { useEffect } from 'react'
import type { VocabStatus } from '../../ipc/bindings/VocabStatus'
import {
  onVocabStatus,
  vocabClearPrefetch,
  vocabGetUi,
  vocabPage,
  vocabPrefetch,
  vocabStatus,
  vocabTranslate,
} from '../../ipc/client'
import { type PageKey, refreshPage, sameKey, useVocabPanelOpen, useVocabStore } from './vocabStore'

export const PAGE_DELAY_MS = 150
export const PREFETCH_DELAY_MS = 300

const ignore = () => {}

/**
 * Vocabulary for the page on screen: asks only while the panel is open and the
 * service is ready, never blocks navigation, and drops answers for pages already left.
 */
export function useVocab({ bookId, page }: PageKey) {
  const open = useVocabPanelOpen()
  const ready = useVocabStore((s) => s.status.state === 'ready')
  const translationReady = useVocabStore((s) => s.status.translation === 'ready')
  // The page whose words are on screen: its translation is asked only after them.
  const wordsBook = useVocabStore((s) => (s.page?.result ? s.page.bookId : null))
  const wordsPage = useVocabStore((s) => (s.page?.result ? s.page.page : null))

  useEffect(() => {
    let alive = true
    let unlisten: (() => void) | undefined
    let heard = false
    const setStatus = (status: VocabStatus) => useVocabStore.setState({ status })
    // Listen first, then ask: no event is missed, and an event always beats an older reply.
    void onVocabStatus((s) => {
      heard = true
      setStatus(s)
    })
      .then((u) => {
        if (!alive) return u()
        unlisten = u
        return vocabStatus().then((s) => alive && !heard && setStatus(s))
      })
      .catch(ignore)
    if (!useVocabStore.getState().ui) {
      void vocabGetUi()
        .then((ui) => alive && useVocabStore.setState({ ui }))
        .catch(ignore)
    }
    return () => {
      alive = false
      unlisten?.()
    }
  }, [])

  useEffect(() => {
    if (!open || !ready) return
    const key = { bookId, page }
    const current = () => sameKey(useVocabStore.getState().page, key)
    useVocabStore.setState({ page: { ...key, loading: true }, translation: null })
    // Holding an arrow key must not queue one analysis per page passed: ask once the page settles.
    const ask = setTimeout(() => {
      vocabPage(bookId, page)
        .then(
          (result) =>
            current() && useVocabStore.setState({ page: { ...key, loading: false, result } }),
        )
        .catch(() => {
          if (current()) useVocabStore.setState({ page: { ...key, loading: false, failed: true } })
        })
    }, PAGE_DELAY_MS)
    const prefetch = setTimeout(() => {
      const ui = useVocabStore.getState().ui
      if (ui) void vocabPrefetch(bookId, page + 1, ui.prefetchPages).catch(ignore)
    }, PREFETCH_DELAY_MS)
    return () => {
      clearTimeout(ask)
      clearTimeout(prefetch)
    }
  }, [open, ready, bookId, page])

  // The English lines: after the words, never instead of them.
  useEffect(() => {
    if (!open || !translationReady || wordsBook === null || wordsPage === null) return
    const key = { bookId: wordsBook, page: wordsPage }
    const current = () => sameKey(useVocabStore.getState().translation, key)
    useVocabStore.setState({ translation: { ...key, loading: true } })
    vocabTranslate(key.bookId, key.page)
      .then((r) => {
        if (!current()) return
        useVocabStore.setState({ translation: { ...key, loading: false, texts: r.translations } })
        if (r.namesAdded) void refreshPage()
      })
      .catch(() => {
        if (current()) useVocabStore.setState({ translation: { ...key, loading: false } })
      })
  }, [open, translationReady, wordsBook, wordsPage])

  // Closing the panel, switching books or leaving the reader drops queued work.
  useEffect(() => {
    if (!open) return
    return () => {
      void vocabClearPrefetch().catch(ignore)
      useVocabStore.setState({ page: null, translation: null })
    }
  }, [open, bookId])
}
