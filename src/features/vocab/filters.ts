import type { TokenKind } from '../../ipc/bindings/TokenKind'
import type { VocabToken } from '../../ipc/bindings/VocabToken'

export const JLPT_LEVELS = ['N5', 'N4', 'N3', 'N2', 'N1'] as const
/** Kinds the panel can hide; words are filtered by level instead. */
export const KINDS = ['grammar', 'sfx', 'name'] as const satisfies TokenKind[]
export type FilterKind = (typeof KINDS)[number]
/** Also the kinds that get a label: a kind this version does not know gets none. */
export const isFilterKind = (k: TokenKind): k is FilterKind =>
  (KINDS as readonly string[]).includes(k)

export type VocabFilters = { hideJlptLevels: readonly string[]; hideKinds: readonly TokenKind[] }

/** UI-side filtering: never calls the service. */
export function isHidden(token: VocabToken, f: VocabFilters): boolean {
  if (f.hideKinds.includes(token.kind)) return true
  return token.kind === 'word' && token.jlpt !== null && f.hideJlptLevels.includes(token.jlpt)
}
