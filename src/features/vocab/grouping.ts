import type { VocabBalloon } from '../../ipc/bindings/VocabBalloon'
import type { TokenKind } from '../../ipc/bindings/TokenKind'
import type { VocabPage } from '../../ipc/bindings/VocabPage'
import type { VocabToken } from '../../ipc/bindings/VocabToken'
import { isHidden, type VocabFilters } from './filters'

/** `index` is the piece's position in `balloon.tokens`. */
export type Segment = { surface: string; kind: TokenKind; hidden: boolean; index: number }

export type SentenceGroup = {
  balloon: VocabBalloon
  /** Visible pieces in text order; punctuation is never listed. */
  tokens: VocabToken[]
  hidden: number
  /** The sentence cut into its pieces, or null when they do not spell the text exactly. */
  segments: Segment[] | null
}

/**
 * The page as a list of sentences: one group per balloon with text, in
 * reading order, with every piece of the sentence in the order it appears.
 */
export function groupByBalloon(page: VocabPage, f: VocabFilters): SentenceGroup[] {
  return page.balloons
    .filter((b) => b.text.trim() !== '')
    .map((balloon) => {
      const pieces = balloon.tokens.filter((t) => t.kind !== 'punct')
      const tokens = pieces.filter((t) => !isHidden(t, f))
      const spells =
        balloon.tokens.length > 0 && balloon.tokens.map((t) => t.surface).join('') === balloon.text
      const segments = spells
        ? balloon.tokens.map((t, index) => ({
            index,
            surface: t.surface,
            kind: t.kind,
            hidden: t.kind !== 'punct' && isHidden(t, f),
          }))
        : null
      return { balloon, tokens, hidden: pieces.length - tokens.length, segments }
    })
}
