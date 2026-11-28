import type { VocabError } from './bindings/VocabError'
import type { CommandError } from './bindings/CommandError'
import type { ErrorCode } from './bindings/ErrorCode'

/** The whole file is gone or unreadable, not just one page: reopening it may work. */
export const FILE_ERRORS: readonly ErrorCode[] = ['NOT_FOUND', 'PERMISSION_DENIED', 'IO_ERROR']

export function isCommandError(e: unknown): e is CommandError {
  return typeof e === 'object' && e !== null && 'code' in e && 'looksLikeRar' in e
}

export function isVocabError(e: unknown): e is VocabError {
  return (
    typeof e === 'object' && e !== null && 'code' in e && 'message' in e && !('looksLikeRar' in e)
  )
}
