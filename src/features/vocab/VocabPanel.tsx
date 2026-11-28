import { Check, ChevronDown, TriangleAlert, UserPlus } from 'lucide-react'
import { type KeyboardEvent, type PointerEvent, useRef, useState } from 'react'
import { t } from '../../i18n'
import type { ServiceState } from '../../ipc/bindings/ServiceState'
import type { TranslationState } from '../../ipc/bindings/TranslationState'
import type { VocabUiConfig } from '../../ipc/bindings/VocabUiConfig'
import { FilterChips } from './FilterChips'
import { groupByBalloon, type SentenceGroup } from './grouping'
import {
  addName,
  type PageKey,
  removeName,
  retryVocab,
  sameKey,
  updateVocabUi,
  useVocabStore,
  type VocabTranslationState,
} from './vocabStore'
import { NamePicker } from './NamePicker'
import { TokenRow } from './TokenRow'

const STEP = 16

type StepState = 'done' | 'active' | 'todo'
const STEP_STATES: ServiceState[] = ['installing', 'downloading_models', 'loading']

/** First-run preparation as three steps, so the wait reads as progress. */
function Steps({ at }: { at: number }) {
  const steps = [t('vocab.stepEnv'), t('vocab.stepModels'), t('vocab.stepLoad')]
  const mark = (i: number): StepState => (i < at ? 'done' : i === at ? 'active' : 'todo')
  return (
    <ol aria-label={t('vocab.steps')} className="mt-1 flex flex-col gap-2 text-[12.5px]">
      {steps.map((label, i) => {
        const s = mark(i)
        return (
          <li
            key={label}
            aria-current={s === 'active' ? 'step' : undefined}
            className={`flex items-center gap-2 ${s === 'active' ? 'text-[var(--text)]' : 'text-[var(--muted)]'}`}
          >
            <span aria-hidden="true" className="flex size-3.5 items-center justify-center">
              {s === 'done' && (
                <Check size={14} strokeWidth={2.25} className="text-[var(--text-2)]" />
              )}
              {s === 'active' && <span className="size-1.5 rounded-full bg-[var(--accent)]" />}
              {s === 'todo' && (
                <span className="size-1.5 rounded-full border border-[var(--muted)]" />
              )}
            </span>
            {label}
          </li>
        )
      })}
    </ol>
  )
}

function Preparing({ state }: { state: ServiceState }) {
  const step = STEP_STATES.indexOf(state)
  const title =
    state === 'downloading_models'
      ? t('vocab.downloading')
      : state === 'loading'
        ? t('vocab.loadingModels')
        : t('vocab.starting')
  const hint = state === 'downloading_models' ? t('vocab.downloadingHint') : t('vocab.firstRunHint')
  return (
    <div className="flex flex-col gap-4 px-5 py-7">
      <span
        lang="ja"
        aria-hidden="true"
        className="font-[family-name:var(--font-ja)] text-[40px] leading-none font-bold text-[var(--border)]"
      >
        雲
      </span>
      <p className="text-sm font-medium">{title}</p>
      <p className="text-[13px] leading-relaxed text-[var(--muted)]">{hint}</p>
      <div className="h-[3px] overflow-hidden rounded-full bg-[var(--hairline)]">
        <div className="kumo-drift h-[3px] w-2/5 bg-[var(--muted)]" />
      </div>
      {step >= 0 && <Steps at={step} />}
    </div>
  )
}

function Message({
  text,
  hint,
  path,
  onRetry,
}: {
  text: string
  hint?: string
  path?: string
  onRetry?(): void
}) {
  return (
    <div className="flex flex-col gap-3.5 px-5 py-7 text-sm">
      {onRetry && (
        <TriangleAlert
          size={22}
          strokeWidth={1.75}
          aria-hidden="true"
          className="text-[var(--muted)]"
        />
      )}
      <p className="leading-snug font-medium">{text}</p>
      {path && (
        <code className="rounded-[var(--radius-sm)] border border-[var(--hairline)] bg-[var(--surface-2)] px-2.5 py-2 font-mono text-[11.5px] leading-normal break-all text-[var(--text-2)] select-text">
          {path}
        </code>
      )}
      {hint && <p className="text-[13px] leading-relaxed text-[var(--muted)]">{hint}</p>}
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="kumo-focus h-[34px] self-start rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--surface-2)] px-3.5 text-[13px] font-medium"
        >
          {t('vocab.retry')}
        </button>
      )}
    </div>
  )
}

function Skeleton() {
  return (
    <ul aria-label={t('vocab.analyzing')} aria-busy="true" className="kumo-pulse">
      {[[88, 46], [72], [94, 30]].map((widths, i) => (
        <li
          key={i}
          className="grid grid-cols-[22px_minmax(0,1fr)] gap-2.5 border-b border-[var(--hairline)] px-5 py-4"
        >
          <div className="mt-1 h-2.5 w-4 rounded-[3px] bg-[var(--hairline)]" />
          <div className="flex flex-col gap-2">
            {widths.map((w) => (
              <div
                key={w}
                className="h-3.5 rounded bg-[var(--hairline)]"
                style={{ width: `${w}%` }}
              />
            ))}
          </div>
        </li>
      ))}
    </ul>
  )
}

/** The English line under a sentence; never blocks the words. */
function Translation({ state, text }: { state: TranslationState | null; text: string | null }) {
  if (state === null || state === 'unknown') return null
  let body
  if (text) body = <p className="text-[14.5px] leading-normal text-[var(--text)]">{text}</p>
  else if (state === 'unavailable')
    body = <p className="text-[13px] text-[var(--muted)]">{t('vocab.translationUnavailable')}</p>
  else body = <p className="kumo-pulse text-[13px] text-[var(--muted)]">{t('vocab.translating')}</p>
  return (
    <div
      data-testid="vocab-translation"
      className="flex flex-col gap-1.5 rounded-xl bg-[var(--bg)] px-3 py-2.5"
    >
      <span className="text-[11.5px] text-[var(--muted)]">{t('vocab.translation')}</span>
      {body}
    </div>
  )
}

function translationFor(
  status: TranslationState | null,
  translation: VocabTranslationState | null,
  page: PageKey | null,
  balloonId: string,
): { state: TranslationState | null; text: string | null } {
  const mine = sameKey(translation, page) ? translation : null
  if (mine?.texts?.[balloonId]) return { state: 'ready', text: mine.texts[balloonId] }
  // An answer that came back without this balloon will not change: say so instead of waiting.
  if ((mine && !mine.loading) || status === 'unavailable')
    return { state: 'unavailable', text: null }
  return { state: status, text: null }
}

function Sentence({
  group,
  index,
  open,
  onToggle,
  translation,
  onAddName,
  onRemoveName,
}: {
  group: SentenceGroup
  index: number
  open: boolean
  onToggle(): void
  translation: { state: TranslationState | null; text: string | null }
  onAddName(surface: string): void
  onRemoveName(surface: string): void
}) {
  const listId = `vocab-balloon-${group.balloon.id}`
  const [marking, setMarking] = useState(false)
  return (
    <li
      data-open={open || undefined}
      className={`rounded-2xl ${open ? 'bg-[var(--surface-2)]' : ''}`}
    >
      <button
        type="button"
        data-balloon={group.balloon.id}
        aria-expanded={open}
        aria-controls={listId}
        onClick={onToggle}
        className="kumo-focus grid w-full grid-cols-[24px_minmax(0,1fr)_16px] items-start gap-2.5 rounded-2xl p-3 text-left hover:bg-[var(--surface-2)]"
      >
        <span
          aria-hidden="true"
          className={`pt-1.5 text-xs font-semibold tabular-nums ${open ? 'text-[var(--accent)]' : 'text-[var(--muted)]'}`}
        >
          {String(index + 1).padStart(2, '0')}
        </span>
        {open && group.segments ? (
          <span
            lang="ja"
            className="flex flex-wrap gap-x-[3px] gap-y-1.5 font-[family-name:var(--font-ja)] text-[19px] leading-normal font-bold"
          >
            {group.segments.map((g, i) => (
              <span
                key={i}
                data-kind={g.kind}
                className={`border-b-[2.5px] pb-[3px] ${g.kind === 'word' ? 'text-[var(--text)]' : 'text-[var(--text-2)]'} ${g.hidden ? 'opacity-30' : ''}`}
                style={{
                  borderColor: g.kind === 'punct' ? 'var(--hairline)' : `var(--kind-${g.kind})`,
                }}
              >
                {g.surface}
              </span>
            ))}
          </span>
        ) : (
          <span
            lang="ja"
            className={`font-[family-name:var(--font-ja)] text-[17.5px] leading-relaxed ${open ? 'font-bold text-[var(--text)]' : 'font-medium text-[var(--text-2)]'}`}
          >
            {group.balloon.text}
          </span>
        )}
        <ChevronDown
          size={16}
          aria-hidden="true"
          className={`mt-[7px] shrink-0 text-[var(--muted)] transition-transform duration-[var(--duration-base)] ${open ? 'rotate-180' : ''}`}
        />
      </button>
      {open && (
        <div id={listId} className="flex flex-col gap-3.5 pr-3.5 pb-3.5 pl-[46px]">
          {group.segments &&
            (marking ? (
              <NamePicker
                segments={group.segments}
                onCancel={() => setMarking(false)}
                onSave={(surface) => {
                  setMarking(false)
                  onAddName(surface)
                }}
              />
            ) : (
              <button
                type="button"
                onClick={() => setMarking(true)}
                className="kumo-focus -mt-1 flex items-center gap-1.5 self-start rounded-full px-2 py-0.5 text-[12px] text-[var(--muted)] hover:bg-[var(--surface)] hover:text-[var(--text)]"
              >
                <UserPlus size={14} aria-hidden="true" />
                {t('vocab.name.mark')}
              </button>
            ))}
          <Translation state={translation.state} text={translation.text} />
          {group.tokens.length > 0 ? (
            <ul className="flex flex-col gap-0.5">
              {group.tokens.map((w, i) => (
                <TokenRow key={`${i}:${w.surface}`} token={w} onRemoveName={onRemoveName} />
              ))}
            </ul>
          ) : (
            <p className="py-1 text-[13px] text-[var(--muted)]">
              {group.hidden > 0 ? t('vocab.allHidden') : t('vocab.noWords')}
            </p>
          )}
        </div>
      )}
    </li>
  )
}

/** The vocabulary panel: one group per balloon, filtered by level and kind. */
export function VocabPanel({ ui }: { ui: VocabUiConfig }) {
  const status = useVocabStore((s) => s.status)
  const page = useVocabStore((s) => s.page)
  const translation = useVocabStore((s) => s.translation)
  // While dragging, the width follows the pointer and is saved once, on release.
  const drag = useRef<{ x: number; w: number } | null>(null)
  const [dragWidth, setDragWidth] = useState<number | null>(null)
  const width = dragWidth ?? ui.panelWidth
  // Open sentences belong to one page: another page starts with all of them closed.
  const [opened, setOpened] = useState<{ at: PageKey | null; ids: ReadonlySet<string> }>({
    at: null,
    ids: new Set(),
  })
  const openIds = sameKey(opened.at, page) ? opened.ids : new Set<string>()
  const toggle = (id: string) => {
    const next = new Set(openIds)
    if (!next.delete(id)) next.add(id)
    setOpened({ at: page, ids: next })
  }

  const clamp = (w: number) => Math.round(Math.min(ui.panelMax, Math.max(ui.panelMin, w)))
  const onKey = (e: KeyboardEvent) => {
    const delta = e.key === 'ArrowLeft' ? STEP : e.key === 'ArrowRight' ? -STEP : 0
    if (!delta) return
    e.preventDefault()
    updateVocabUi({ panelWidth: clamp(width + delta) })
  }
  const onPointerDown = (e: PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { x: e.clientX, w: width }
  }
  const onPointerMove = (e: PointerEvent) => {
    if (drag.current) setDragWidth(clamp(drag.current.w + drag.current.x - e.clientX))
  }
  const onPointerUp = () => {
    if (!drag.current) return
    drag.current = null
    if (dragWidth !== null) updateVocabUi({ panelWidth: dragWidth })
    setDragWidth(null)
  }

  const filters = { hideJlptLevels: ui.hideJlptLevels, hideKinds: ui.hideKinds }
  const groups = page?.result ? groupByBalloon(page.result, filters) : null
  const shown = groups?.reduce((n, g) => n + g.tokens.length, 0) ?? 0
  const hiddenCount = groups?.reduce((n, g) => n + g.hidden, 0) ?? 0

  let body
  if (status.state === 'unavailable') {
    const reason = status.reason ?? 'crashed'
    body =
      reason === 'port_busy' ? (
        <Message
          text={t('vocab.unavailable.port_busy', { port: ui.servicePort, path: ui.configPath })}
          path={ui.configPath}
          hint={t('vocab.readingContinues')}
          onRetry={retryVocab}
        />
      ) : (
        <Message
          text={t(`vocab.unavailable.${reason}`)}
          hint={t('vocab.readingContinues')}
          onRetry={retryVocab}
        />
      )
  } else if (status.state !== 'ready') {
    body = <Preparing state={status.state} />
  } else if (!page || page.loading) {
    body = <Skeleton />
  } else if (page.failed) {
    body = <Message text={t('vocab.pageError')} hint={t('vocab.readingContinues')} />
  } else if (page.result && page.result.balloons.length === 0) {
    body = (
      <div className="flex flex-col items-start gap-3 px-5 py-7">
        <div
          aria-hidden="true"
          className="h-[72px] w-14 rounded-[50%/22%] border-2 border-dashed border-[var(--border)]"
        />
        <p className="text-sm font-medium">{t('vocab.noText')}</p>
      </div>
    )
  } else if (page.result) {
    body = (
      <ol className="flex flex-col gap-0.5 px-2 pt-1 pb-3.5">
        {(groups ?? []).map((g, i) => (
          <Sentence
            key={g.balloon.id}
            group={g}
            index={i}
            open={openIds.has(g.balloon.id)}
            onToggle={() => toggle(g.balloon.id)}
            translation={translationFor(status.translation, translation, page, g.balloon.id)}
            onAddName={(surface) => void addName(surface)}
            onRemoveName={(surface) => void removeName(surface)}
          />
        ))}
      </ol>
    )
  }

  return (
    <aside
      aria-label={t('vocab.title')}
      style={{ width }}
      className="relative my-3 mr-3 flex shrink-0 flex-col overflow-hidden rounded-[var(--radius-xl)] border border-[var(--hairline)] bg-[var(--surface)] text-[var(--text)]"
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={t('vocab.resize')}
        aria-valuenow={width}
        aria-valuemin={ui.panelMin}
        aria-valuemax={ui.panelMax}
        tabIndex={0}
        onKeyDown={onKey}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        className="kumo-focus absolute inset-y-0 -left-1 z-10 w-2 cursor-col-resize"
      />
      <header className="flex flex-col gap-3 px-[18px] pt-[18px] pb-3.5">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-xl font-semibold tracking-tight">{t('vocab.pageTitle')}</h2>
          {groups && (
            <span data-testid="vocab-count" className="text-xs text-[var(--muted)] tabular-nums">
              {t('vocab.count', {
                shown: t('vocab.items', { count: shown }),
                hidden: t('vocab.hiddenItems', { count: hiddenCount }),
              })}
            </span>
          )}
        </div>
        <FilterChips
          hiddenLevels={ui.hideJlptLevels}
          hiddenKinds={ui.hideKinds}
          onLevels={(hideJlptLevels) => updateVocabUi({ hideJlptLevels })}
          onKinds={(hideKinds) => updateVocabUi({ hideKinds })}
        />
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">{body}</div>
      <footer className="flex items-center justify-between border-t border-[var(--hairline)] px-5 py-3 text-xs text-[var(--muted)]">
        <span>{t('vocab.footerHint')}</span>
        <span className="flex items-center gap-1.5">
          <kbd className="rounded border border-[var(--hairline)] px-1.5 py-px font-sans text-[11px]">
            V
          </kbd>
          {t('vocab.footerClose')}
        </span>
      </footer>
    </aside>
  )
}
