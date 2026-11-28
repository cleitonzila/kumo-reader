import { getCurrentWebview } from '@tauri-apps/api/webview'
import { Ban, BookOpen, FolderPlus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { t } from '../../i18n'
import type { OpenIntent } from '../../ipc/bindings/OpenIntent'
import { classifyPaths } from '../../ipc/client'
import { useAppStore } from '../../state/appStore'
import { openAndShow } from './open'

type Hover = { intent: OpenIntent | 'unknown'; name?: string }

function baseName(p: string): string {
  return p.split(/[\\/]/).pop() ?? p
}

const OVERLAY = {
  open: { icon: BookOpen, text: 'open.dropToOpen', opens: true },
  add: { icon: FolderPlus, text: 'open.dropToAdd', opens: true },
  foldersUnsupported: { icon: FolderPlus, text: 'open.foldersLater', opens: false },
  reject: { icon: Ban, text: 'open.onlyCbz', opens: false },
  unknown: { icon: BookOpen, text: 'open.dropUnknown', opens: true },
} as const satisfies Record<Hover['intent'], unknown>

/** A drop that opens nothing says why, in the words the overlay used. */
async function onDrop(paths: string[]) {
  const outcome = OVERLAY[await classifyPaths(paths)]
  if (outcome.opens) await openAndShow(paths)
  else useAppStore.getState().toast(t(outcome.text))
}

/** Native drag and drop (regra 10.6.2). */
export function DropZone() {
  const [hover, setHover] = useState<Hover | null>(null)

  useEffect(() => {
    let unlisten: (() => void) | undefined
    let alive = true
    // Each drag event but `over` bumps the sequence; a classification that resolves after a
    // later leave or drop is stale and must not re-show the overlay.
    let seq = 0
    void getCurrentWebview()
      .onDragDropEvent(async ({ payload }) => {
        if (payload.type === 'over') return
        const mine = ++seq
        if (payload.type === 'enter') {
          const paths = 'paths' in payload ? (payload.paths ?? []) : []
          if (paths.length === 0) return setHover({ intent: 'unknown' })
          const intent = await classifyPaths(paths)
          if (mine !== seq) return
          setHover({ intent, name: paths.length === 1 ? baseName(paths[0]) : undefined })
        } else if (payload.type === 'leave') {
          setHover(null)
        } else if (payload.type === 'drop') {
          setHover(null)
          await onDrop(payload.paths)
        }
      })
      .then((u) => (alive ? (unlisten = u) : u()))
    return () => {
      alive = false
      unlisten?.()
    }
  }, [])

  if (!hover) return null
  const { icon: Icon, text, opens } = OVERLAY[hover.intent]
  return (
    <div
      aria-live="polite"
      className="fixed inset-0 z-40 flex items-center justify-center bg-[var(--overlay)] p-6"
    >
      <div className="flex size-full flex-col items-center justify-center gap-3 rounded-[var(--radius-lg)] border-2 border-dashed border-[var(--border)]">
        <Icon
          size={48}
          strokeWidth={1.5}
          aria-hidden="true"
          className={opens ? 'text-[var(--accent)]' : 'text-[var(--muted)]'}
        />
        <p className="text-lg font-semibold">{t(text)}</p>
        {hover.name && <p className="text-sm text-[var(--muted)]">{hover.name}</p>}
      </div>
    </div>
  )
}
