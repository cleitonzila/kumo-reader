import { useVocab } from './useVocab'
import { VocabPanel } from './VocabPanel'
import { type PageKey, useVocabStore } from './vocabStore'

/** The vocabulary beside the reader: mounted with the reader, shown while open. */
export function VocabSidebar(key: PageKey) {
  useVocab(key)
  const ui = useVocabStore((s) => s.ui)
  return ui?.panelOpen ? <VocabPanel ui={ui} /> : null
}
