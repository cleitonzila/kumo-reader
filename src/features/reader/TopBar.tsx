import {
  ArrowLeft,
  ArrowLeftRight,
  BookOpenText,
  Expand,
  Maximize,
  Minimize,
  MoveHorizontal,
  MoveVertical,
  Scan,
} from 'lucide-react'
import { IconButton } from '../../components/IconButton'
import { t } from '../../i18n'
import type { Direction } from '../../ipc/bindings/Direction'
import type { Fit } from '../../ipc/bindings/Fit'

const FIT_ICON = { window: Scan, width: MoveHorizontal, height: MoveVertical, original: Expand }
const FIT_LABEL = {
  window: 'fitWindow',
  width: 'fitWidth',
  height: 'fitHeight',
  original: 'fitOriginal',
} as const

type Props = {
  title: string
  fit: Fit
  direction: Direction
  fullscreen: boolean
  vocabOpen: boolean
  onBack(): void
  onCycleFit(): void
  onToggleDirection(): void
  onToggleFullscreen(): void
  onToggleVocab(): void
}

export function TopBar(p: Props) {
  return (
    <div className="flex items-center gap-2 px-3 py-2">
      <IconButton icon={ArrowLeft} label={t('reader.back')} onClick={p.onBack} />
      <h1 className="min-w-0 flex-1 truncate text-sm font-medium">{p.title}</h1>
      <IconButton
        icon={FIT_ICON[p.fit]}
        label={`${t('reader.fit')}: ${t(`reader.${FIT_LABEL[p.fit]}`)}`}
        onClick={p.onCycleFit}
      />
      <IconButton
        icon={ArrowLeftRight}
        label={`${t('reader.direction')}: ${t(p.direction === 'ltr' ? 'reader.directionLtr' : 'reader.directionRtl')}`}
        pressed={p.direction === 'rtl'}
        onClick={p.onToggleDirection}
      />
      <IconButton
        icon={BookOpenText}
        label={t('reader.vocab')}
        text={t('vocab.title')}
        pressed={p.vocabOpen}
        onClick={p.onToggleVocab}
      />
      <IconButton
        icon={p.fullscreen ? Minimize : Maximize}
        label={t(p.fullscreen ? 'reader.exitFullscreen' : 'reader.fullscreen')}
        onClick={p.onToggleFullscreen}
      />
    </div>
  )
}
