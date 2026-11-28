import { t } from '../../i18n'
import type { TokenKind } from '../../ipc/bindings/TokenKind'
import { JLPT_LEVELS, KINDS } from './filters'

const chip = (off: boolean) =>
  `kumo-focus inline-flex h-[30px] items-center gap-1.5 rounded-full px-3 text-xs tabular-nums transition-colors duration-[var(--duration-fast)] ${
    off
      ? 'border border-dashed border-[var(--border)] font-medium text-[var(--muted)] line-through'
      : 'bg-[var(--surface-2)] font-semibold text-[var(--text)] hover:bg-[var(--hairline)]'
  }`

function toggled<T extends string>(list: readonly T[], item: T): T[] {
  return list.includes(item) ? list.filter((x) => x !== item) : [...list, item]
}

/** Toggles per JLPT level and per kind of piece; pressed means hidden. */
export function FilterChips({
  hiddenLevels,
  hiddenKinds,
  onLevels,
  onKinds,
}: {
  hiddenLevels: readonly string[]
  hiddenKinds: readonly TokenKind[]
  onLevels(levels: string[]): void
  onKinds(kinds: TokenKind[]): void
}) {
  return (
    <div className="flex flex-col gap-2">
      <div role="group" aria-label={t('vocab.filters')} className="flex flex-wrap gap-1.5">
        {JLPT_LEVELS.map((level) => {
          const off = hiddenLevels.includes(level)
          return (
            <button
              key={level}
              type="button"
              aria-pressed={off}
              aria-label={t('vocab.hideLevel', { level })}
              title={t('vocab.hideLevel', { level })}
              onClick={() => onLevels(toggled(hiddenLevels, level))}
              className={chip(off)}
            >
              {level}
            </button>
          )
        })}
      </div>
      <div role="group" aria-label={t('vocab.kindFilters')} className="flex flex-wrap gap-1.5">
        {KINDS.map((kind) => {
          const off = hiddenKinds.includes(kind)
          const label = t('vocab.hideKind', { name: t(`vocab.kindRow.${kind}`) })
          return (
            <button
              key={kind}
              type="button"
              aria-pressed={off}
              aria-label={label}
              title={label}
              onClick={() => onKinds(toggled(hiddenKinds, kind))}
              className={chip(off)}
            >
              <span
                aria-hidden="true"
                className={`size-2 rounded-full ${off ? 'opacity-40' : ''}`}
                style={{ background: `var(--kind-${kind})` }}
              />
              {t(`vocab.kinds.${kind}`)}
            </button>
          )
        })}
      </div>
    </div>
  )
}
