import { UserX, X } from 'lucide-react'
import { t } from '../../i18n'
import type { VocabToken } from '../../ipc/bindings/VocabToken'
import { isFilterKind } from './filters'

/** One piece of a sentence. */
export function TokenRow({
  token,
  onRemoveName,
}: {
  token: VocabToken
  onRemoveName(surface: string): void
}) {
  const meanings = token.meanings.slice(0, 2).join('; ')
  const testId = `vocab-word-${token.lemma}`
  // Only names from the name list can be undone; the tokenizer's own names have no source.
  const undo =
    token.kind !== 'name'
      ? null
      : token.source === 'auto'
        ? { icon: UserX, label: t('vocab.name.reject') }
        : token.source === 'user'
          ? { icon: X, label: t('vocab.name.remove') }
          : null
  if (token.kind !== 'word') {
    return (
      <li
        data-testid={testId}
        data-kind={token.kind}
        className="flex items-center gap-2.5 rounded-xl bg-[var(--surface)] px-3 py-[7px]"
      >
        <span
          lang="ja"
          className="shrink-0 font-[family-name:var(--font-ja)] text-base font-bold"
          style={{ color: `var(--kind-${token.kind})` }}
        >
          {token.surface}
        </span>
        <span className="min-w-0 flex-1 text-[13px] leading-snug text-[var(--text-2)]">
          {meanings}
        </span>
        {token.source === 'auto' && (
          <span className="shrink-0 rounded-full border border-[var(--hairline)] px-1.5 text-[10.5px] text-[var(--muted)]">
            {t('vocab.name.detected')}
          </span>
        )}
        {isFilterKind(token.kind) && (
          <span className="shrink-0 text-[11px] text-[var(--muted)]">
            {t(`vocab.kindRow.${token.kind}`)}
          </span>
        )}
        {undo && (
          <button
            type="button"
            aria-label={undo.label}
            title={undo.label}
            onClick={() => onRemoveName(token.surface)}
            className="kumo-focus -my-1 -mr-1 shrink-0 rounded-full p-1 text-[var(--muted)] hover:bg-[var(--surface-2)] hover:text-[var(--text)]"
          >
            <undo.icon size={15} aria-hidden="true" />
          </button>
        )}
      </li>
    )
  }
  const furigana = token.reading && token.reading !== token.lemma ? token.reading : null
  return (
    <li
      data-testid={testId}
      data-kind="word"
      className="flex items-center justify-between gap-3.5 rounded-xl bg-[var(--surface)] px-3 py-2.5"
    >
      <div className="flex min-w-0 flex-col gap-[3px]">
        <div className="flex flex-wrap items-baseline gap-2">
          <ruby
            lang="ja"
            className="font-[family-name:var(--font-ja)] text-[22px] leading-tight font-bold"
          >
            {token.lemma}
            {furigana && (
              <rt className="font-[family-name:var(--font-ja)] text-[11px] font-medium tracking-wide text-[var(--muted)]">
                {furigana}
              </rt>
            )}
          </ruby>
          {token.surface !== token.lemma && (
            <span className="text-[11.5px] text-[var(--muted)]">
              {t('vocab.inText')}{' '}
              <span lang="ja" className="font-[family-name:var(--font-ja)]">
                {token.surface}
              </span>
            </span>
          )}
        </div>
        <span
          className={`text-[13px] leading-snug ${meanings ? 'text-[var(--text-2)]' : 'text-[var(--muted)] italic'}`}
        >
          {meanings || t('vocab.noMeaning')}
        </span>
      </div>
      {token.jlpt ? (
        <span
          data-stamp
          title={t('vocab.stampLevel', { level: token.jlpt })}
          className="flex h-[26px] min-w-[38px] shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] px-2.5 text-xs font-bold text-[var(--accent)]"
        >
          {token.jlpt}
        </span>
      ) : (
        <span
          data-stamp
          title={t('vocab.stampNone')}
          className="flex h-[26px] min-w-[38px] shrink-0 items-center justify-center rounded-full border border-dashed border-[var(--border)] px-2.5 text-xs text-[var(--muted)]"
        >
          —
        </span>
      )}
    </li>
  )
}
