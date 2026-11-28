import { invoke } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import type { BookSettingsPatch } from './bindings/BookSettingsPatch'
import type { CommandError } from './bindings/CommandError'
import type { EffectiveSettings } from './bindings/EffectiveSettings'
import type { OpenPathsResult } from './bindings/OpenPathsResult'
import type { OpenIntent } from './bindings/OpenIntent'
import type { Settings } from './bindings/Settings'
import type { StartupNotice } from './bindings/StartupNotice'
import type { VocabPage } from './bindings/VocabPage'
import type { VocabStatus } from './bindings/VocabStatus'
import type { VocabTranslation } from './bindings/VocabTranslation'
import type { VocabUiConfig } from './bindings/VocabUiConfig'
import type { VocabUiPatch } from './bindings/VocabUiPatch'
import { isCommandError, isVocabError } from './errors'

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(cmd, args)
  } catch (e) {
    if (isCommandError(e) || isVocabError(e)) throw e
    const fallback: CommandError = { code: 'IO_ERROR', looksLikeRar: false, path: null }
    console.error(cmd, e)
    throw fallback
  }
}

export const classifyPaths = (paths: string[]) => call<OpenIntent>('classify_paths', { paths })
export const openPaths = (paths: string[]) => call<OpenPathsResult>('open_paths', { paths })
export const setProgress = (id: number, page: number) => call<void>('set_progress', { id, page })
export const closeBook = (id: number, page: number) => call<void>('close_book', { id, page })
export const setBookSettings = (id: number, patch: BookSettingsPatch) =>
  call<EffectiveSettings>('set_book_settings', { id, patch })
export const getSettings = () => call<Settings>('get_settings')
export const startupNotice = () => call<StartupNotice | null>('startup_notice')
export const uiReady = () => call<void>('ui_ready')

// Vocabulary panel: the webview never talks to vocab-service itself.
export const vocabStatus = () => call<VocabStatus>('vocab_status')
export const vocabPage = (id: number, page: number) => call<VocabPage>('vocab_page', { id, page })
export const vocabTranslate = (id: number, page: number) =>
  call<VocabTranslation>('vocab_translate', { id, page })
export const vocabAddName = (surface: string) => call<void>('vocab_add_name', { surface })
export const vocabRemoveName = (surface: string) => call<void>('vocab_remove_name', { surface })
export const vocabPrefetch = (id: number, fromPage: number, count: number) =>
  call<number>('vocab_prefetch', { id, fromPage, count })
export const vocabClearPrefetch = () => call<number>('vocab_clear_prefetch')
export const vocabRetry = () => call<void>('vocab_retry')
export const vocabGetUi = () => call<VocabUiConfig>('vocab_get_ui')
export const vocabUpdateUi = (patch: VocabUiPatch) =>
  call<VocabUiConfig>('vocab_update_ui', { patch })
export const onVocabStatus = (cb: (s: VocabStatus) => void): Promise<UnlistenFn> =>
  listen<VocabStatus>('vocab-status', (e) => cb(e.payload))
