import { getCurrentWindow } from '@tauri-apps/api/window'
import { useEffect, useEffectEvent, useMemo, useReducer, useRef, useState } from 'react'
import { t } from '../../i18n'
import type { Direction } from '../../ipc/bindings/Direction'
import type { ErrorCode } from '../../ipc/bindings/ErrorCode'
import type { Fit } from '../../ipc/bindings/Fit'
import type { OpenedBook } from '../../ipc/bindings/OpenedBook'
import { closeBook, setBookSettings, setProgress } from '../../ipc/client'
import { FILE_ERRORS } from '../../ipc/errors'
import { pageUrl } from '../../ipc/pageUrl'
import { useAppStore } from '../../state/appStore'
import { VocabSidebar } from '../vocab/VocabSidebar'
import { toggleVocabPanel, useVocabPanelOpen } from '../vocab/vocabStore'
import { EndPanel } from './EndPanel'
import { GoToPage } from './GoToPage'
import { type NavAction, navReducer, type ReaderCommand } from './navigation'
import { PageView, type PageViewHandle } from './PageView'
import { ProgressBar } from './ProgressBar'
import { createProgressSaver } from './progressSaver'
import { TopBar } from './TopBar'
import { useAutoHide } from './useAutoHide'
import { useFullscreen } from './useFullscreen'
import { useReaderKeys } from './useReaderKeys'
import { clampZoom, ZOOM_STEP } from './zoom'

const FITS: Fit[] = ['window', 'width', 'height', 'original']

async function pageError(url: string): Promise<ErrorCode> {
  try {
    const r = await fetch(url)
    return (r.headers.get('X-Kumo-Error') as ErrorCode | null) ?? 'PAGE_UNREADABLE'
  } catch {
    return 'PAGE_UNREADABLE'
  }
}

/** Single-page reader (Marco 1). */
export function Reader({ book }: { book: OpenedBook }) {
  // Everything below is per book: another book is a fresh reader, never an updated one.
  return <BookReader key={book.id} book={book} />
}

function BookReader({ book }: { book: OpenedBook }) {
  const [nav, dispatch] = useReducer(navReducer, {
    page: book.resumePage,
    pageCount: book.pageCount,
    atEnd: false,
  })
  const [fit, setFit] = useState<Fit>(book.settings.fit)
  const [direction, setDirection] = useState<Direction>(book.settings.direction)
  const [zoom, setZoom] = useState(1)
  const [gotoOpen, setGotoOpen] = useState(false)
  const [unreadable, setUnreadable] = useState<ReadonlySet<number>>(new Set())
  const { fullscreen, toggle: toggleFullscreen, exit: exitFullscreen } = useFullscreen()
  const controls = useAutoHide()
  // Pin the controls only for keyboard focus: a clicked button keeps focus on
  // Linux and would otherwise keep both bars over the page.
  const keyboardFocus = useRef(false)
  useEffect(() => {
    const onKey = () => (keyboardFocus.current = true)
    const onPointer = () => (keyboardFocus.current = false)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('pointerdown', onPointer, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('pointerdown', onPointer, true)
    }
  }, [])
  const pinOnFocus = {
    onFocus: () => keyboardFocus.current && controls.pin(true),
    onBlur: () => controls.pin(false),
  }
  const cursor = useAutoHide()
  const view = useRef<PageViewHandle>(null)
  const saver = useMemo(() => createProgressSaver((p) => setProgress(book.id, p)), [book.id])

  const navigate = (a: NavAction) => {
    dispatch(a)
    setZoom(1)
  }

  // Save after a real page change only: opening a book does not touch its status.
  const lastPage = useRef(book.resumePage)
  useEffect(() => {
    if (nav.page === lastPage.current) return
    lastPage.current = nav.page
    saver.onPage(nav.page)
  }, [nav.page, saver])

  // Reaching the end panel finishes the book at once, so quitting from it keeps that.
  useEffect(() => {
    if (!nav.atEnd) return
    void saver.flush().then(() => closeBook(book.id, book.pageCount).catch(() => {}))
  }, [nav.atEnd, saver, book.id, book.pageCount])

  // Leaving the book (home, another book, closing the app) flushes then closes.
  const leave = useEffectEvent(() =>
    saver
      .flush()
      .then(() => closeBook(book.id, nav.atEnd ? book.pageCount : nav.page))
      .catch(() => {}),
  )
  useEffect(() => {
    let unlistenClose: (() => void) | undefined
    let alive = true
    void getCurrentWindow()
      .onCloseRequested(() => leave())
      .then((u) => (alive ? (unlistenClose = u) : u()))
    return () => {
      alive = false
      unlistenClose?.()
      void leave()
      // The home screen has no fullscreen controls: never leave the user stuck in it.
      void exitFullscreen().catch(() => {})
    }
  }, [exitFullscreen])

  // Preload the neighbouring pages.
  useEffect(() => {
    for (const p of [nav.page + 1, nav.page - 1]) {
      if (p >= 1 && p <= nav.pageCount) new Image().src = pageUrl(book.id, book.fingerprint, p)
    }
  }, [nav.page, nav.pageCount, book.id, book.fingerprint])

  const goHome = useAppStore((s) => s.goHome)
  const vocabOpen = useVocabPanelOpen()

  const escape = async () => {
    if (gotoOpen) return setGotoOpen(false)
    if (!(await exitFullscreen())) goHome()
  }

  const cycleFit = () => {
    const next = FITS[(FITS.indexOf(fit) + 1) % FITS.length]
    setFit(next)
    setZoom(1)
    void setBookSettings(book.id, { fit: next }).catch(() => {})
  }

  const toggleDirection = () => {
    const next: Direction = direction === 'ltr' ? 'rtl' : 'ltr'
    setDirection(next)
    void setBookSettings(book.id, { direction: next }).catch(() => {})
  }

  useReaderKeys((c: ReaderCommand) => {
    if (typeof c === 'object') return navigate(c)
    switch (c) {
      case 'scrollForward':
        return void (view.current?.scrollStep(1) || navigate({ type: 'next' }))
      case 'scrollBack':
        return void (view.current?.scrollStep(-1) || navigate({ type: 'prev' }))
      case 'escape':
        return void escape()
      case 'toggleFullscreen':
        return void toggleFullscreen()
      case 'gotoDialog':
        return setGotoOpen(true)
      case 'cycleFit':
        return cycleFit()
      case 'toggleDirection':
        return toggleDirection()
      case 'zoomIn':
        return setZoom((z) => clampZoom(z * ZOOM_STEP))
      case 'zoomOut':
        return setZoom((z) => clampZoom(z / ZOOM_STEP))
      case 'zoomReset':
        return setZoom(1)
      case 'toggleVocab':
        return toggleVocabPanel()
    }
  }, direction)

  const url = pageUrl(book.id, book.fingerprint, nav.page)
  const onPageError = async () => {
    const page = nav.page
    const code = await pageError(url)
    if (FILE_ERRORS.includes(code)) {
      useAppStore.getState().showError({ code, looksLikeRar: false, path: book.path })
      return
    }
    setUnreadable((s) => new Set(s).add(page))
  }

  const bars = `absolute inset-x-0 z-10 bg-[var(--surface)]/90 backdrop-blur transition-opacity duration-[var(--duration-base)] ${
    controls.visible ? 'opacity-100' : 'pointer-events-none opacity-0'
  }`

  return (
    <div className="flex size-full bg-[var(--bg)]">
      <div
        className={`relative min-w-0 flex-1 bg-[var(--reader-bg)] ${
          fullscreen ? '' : 'm-3 overflow-hidden rounded-[var(--radius-xl)]'
        }`}
        style={{ cursor: fullscreen && !cursor.visible ? 'none' : undefined }}
        onPointerMove={cursor.poke}
      >
        <PageView
          ref={view}
          url={url}
          fit={fit}
          zoom={zoom}
          direction={direction}
          unreadableName={unreadable.has(nav.page) ? (book.pageNames[nav.page - 1] ?? '') : null}
          onZoom={setZoom}
          onTurn={(d) => navigate({ type: d })}
          onZone={(side) =>
            side === 'center'
              ? controls.toggle()
              : navigate({ type: side === 'forward' ? 'next' : 'prev' })
          }
          onEdgeHover={controls.poke}
          onActivity={cursor.poke}
          onError={() => void onPageError()}
        />
        <div data-testid="reader-top" className={`${bars} top-0`} {...pinOnFocus}>
          <TopBar
            title={book.title}
            fit={fit}
            direction={direction}
            fullscreen={fullscreen}
            vocabOpen={vocabOpen}
            onBack={goHome}
            onCycleFit={cycleFit}
            onToggleDirection={toggleDirection}
            onToggleFullscreen={() => void toggleFullscreen()}
            onToggleVocab={toggleVocabPanel}
          />
        </div>
        <div className={`${bars} bottom-0`} {...pinOnFocus}>
          <ProgressBar
            page={nav.page}
            pageCount={nav.pageCount}
            direction={direction}
            onGo={(page) => navigate({ type: 'goto', page })}
          />
        </div>
        <div aria-live="polite" className="sr-only">
          {t('reader.announce', { page: nav.page, total: nav.pageCount })}
        </div>
        {nav.atEnd && <EndPanel title={book.title} onBack={goHome} />}
        {gotoOpen && (
          <GoToPage
            page={nav.page}
            pageCount={nav.pageCount}
            onGo={(page) => {
              navigate({ type: 'goto', page })
              setGotoOpen(false)
            }}
            onClose={() => setGotoOpen(false)}
          />
        )}
      </div>
      <VocabSidebar bookId={book.id} page={nav.page} />
    </div>
  )
}
