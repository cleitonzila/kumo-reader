import type { OpenedBook } from '../ipc/bindings/OpenedBook'
import type { Settings } from '../ipc/bindings/Settings'
import type { VocabBalloon } from '../ipc/bindings/VocabBalloon'
import type { VocabPage } from '../ipc/bindings/VocabPage'
import type { VocabStatus } from '../ipc/bindings/VocabStatus'
import type { VocabToken } from '../ipc/bindings/VocabToken'
import type { VocabUiConfig } from '../ipc/bindings/VocabUiConfig'

// Typed builders for binding shapes: a binding change fails typecheck here, not in every test.

export function book(over: Partial<OpenedBook> = {}): OpenedBook {
  const pageCount = over.pageCount ?? 180
  return {
    id: 7,
    title: 'Saga v01',
    path: '/m/Saga v01.cbz',
    pageCount,
    fingerprint: 'fp',
    resumePage: 12,
    pageNames: Array.from({ length: pageCount }, (_, i) => `${String(i + 1).padStart(3, '0')}.png`),
    settings: { mode: 'single', direction: 'ltr', fit: 'window', coverAlone: true },
    ...over,
  }
}

export const settings = (over: Partial<Settings> = {}): Settings => ({
  theme: 'system',
  defaultMode: 'single',
  defaultDirection: 'ltr',
  defaultFit: 'window',
  coverAlone: true,
  ...over,
})

export const vocabUi = (over: Partial<VocabUiConfig> = {}): VocabUiConfig => ({
  hideJlptLevels: [],
  hideKinds: [],
  hideInAnki: true,
  panelOpen: false,
  panelWidth: 360,
  panelMin: 280,
  panelMax: 560,
  prefetchPages: 5,
  servicePort: 8766,
  configPath: '/data/vocab/vocab-config.json',
  ...over,
})

export const vocabStatus = (over: Partial<VocabStatus> = {}): VocabStatus => ({
  state: 'ready',
  reason: null,
  device: 'mps',
  translation: null,
  translationReason: null,
  ...over,
})

export const token = (surface: string, over: Partial<VocabToken> = {}): VocabToken => ({
  surface,
  lemma: surface,
  reading: null,
  kind: 'word',
  pos: '名詞',
  jlpt: null,
  meanings: [],
  source: null,
  ...over,
})

export const balloon = (id: string, text: string, tokens: VocabToken[]): VocabBalloon => ({
  id,
  box: { x: 0, y: 0, w: 1, h: 1 },
  vertical: true,
  text,
  tokens,
})

export const vocabPage = (balloons: VocabBalloon[], over: Partial<VocabPage> = {}): VocabPage => ({
  pageHash: 'h',
  width: 10,
  height: 10,
  balloons,
  words: [],
  ...over,
})
