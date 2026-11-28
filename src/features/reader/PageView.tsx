import {
  forwardRef,
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { t } from '../../i18n'
import type { Direction } from '../../ipc/bindings/Direction'
import type { Fit } from '../../ipc/bindings/Fit'
import { clickZone, type Side } from './navigation'
import { createWheelGate } from './wheelGate'
import { clampZoom, fitScale, type Point, scrollOrTurn, type Size, zoomAt } from './zoom'

export type PageViewHandle = {
  /** Scrolls an oversized page one screen; false when already at the edge. */
  scrollStep(dir: 1 | -1): boolean
}

type Props = {
  url: string
  fit: Fit
  zoom: number
  direction: Direction
  unreadableName: string | null
  onZoom(z: number): void
  onTurn(dir: 'next' | 'prev'): void
  onZone(side: Side): void
  onEdgeHover(): void
  onActivity(): void
  onError(): void
}

const EDGE_PX = 72
const DRAG_THRESHOLD = 4

export const PageView = forwardRef<PageViewHandle, Props>(function PageView(props, ref) {
  const box = useRef<HTMLDivElement>(null)
  const [view, setView] = useState<Size>({ w: 0, h: 0 })
  const [natural, setNatural] = useState<Size | null>(null)
  const anchor = useRef<{ from: number; pointer: Point } | null>(null)
  const drag = useRef<{ x: number; y: number; left: number; top: number; moved: boolean } | null>(
    null,
  )
  const wheelGate = useRef(createWheelGate())

  useEffect(() => setNatural(null), [props.url])

  useEffect(() => {
    const el = box.current
    if (!el) return
    const measure = () => setView({ w: el.clientWidth, h: el.clientHeight })
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const zoomTo = (next: number, pointer?: Point) => {
    const el = box.current
    const from = props.zoom
    const z = clampZoom(next)
    if (z === from) return
    if (el)
      anchor.current = {
        from,
        pointer: pointer ?? { x: el.clientWidth / 2, y: el.clientHeight / 2 },
      }
    props.onZoom(z)
  }

  useLayoutEffect(() => {
    const el = box.current
    const a = anchor.current
    if (!el || !a) return
    anchor.current = null
    const next = zoomAt(a.from, props.zoom, { x: el.scrollLeft, y: el.scrollTop }, a.pointer)
    el.scrollLeft = next.x
    el.scrollTop = next.y
  }, [props.zoom])

  // A new page starts at its reading corner.
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    el.scrollTop = 0
    el.scrollLeft = props.direction === 'rtl' ? el.scrollWidth : 0
  }, [props.url, props.direction])

  const onWheel = useEffectEvent((e: WheelEvent, el: HTMLDivElement) => {
    props.onActivity()
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault()
      const r = el.getBoundingClientRect()
      zoomTo(props.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1), {
        x: e.clientX - r.left,
        y: e.clientY - r.top,
      })
      return
    }
    if (e.deltaY === 0) return
    // Every event extends the gesture, so a swipe that scrolled to the edge does not also turn.
    const fresh = wheelGate.current.isNewGesture(e.timeStamp || performance.now())
    if (scrollOrTurn(el.scrollTop, el.scrollHeight - el.clientHeight, e.deltaY) === 'turn') {
      e.preventDefault()
      if (fresh) props.onTurn(e.deltaY > 0 ? 'next' : 'prev')
    }
  })
  const currentZoom = useEffectEvent(() => props.zoom)
  const pinchTo = useEffectEvent((z: number) => zoomTo(z))

  useEffect(() => {
    const el = box.current
    if (!el) return
    const wheel = (e: WheelEvent) => onWheel(e, el)
    let gestureStart = 1
    const onGestureStart = (e: Event) => {
      e.preventDefault()
      gestureStart = currentZoom()
    }
    const onGestureChange = (e: Event) => {
      e.preventDefault()
      pinchTo(gestureStart * (e as unknown as { scale: number }).scale)
    }
    el.addEventListener('wheel', wheel, { passive: false })
    el.addEventListener('gesturestart', onGestureStart)
    el.addEventListener('gesturechange', onGestureChange)
    return () => {
      el.removeEventListener('wheel', wheel)
      el.removeEventListener('gesturestart', onGestureStart)
      el.removeEventListener('gesturechange', onGestureChange)
    }
  }, [])

  useImperativeHandle(ref, () => ({
    scrollStep(dir) {
      const el = box.current
      if (!el) return false
      if (scrollOrTurn(el.scrollTop, el.scrollHeight - el.clientHeight, dir) === 'turn')
        return false
      el.scrollBy({ top: dir * el.clientHeight * 0.9 })
      return true
    },
  }))

  const dpr = window.devicePixelRatio || 1
  const scale = natural && view.w > 0 ? fitScale(natural, view, props.fit, dpr) * props.zoom : null
  const imgStyle = scale ? { width: natural!.w * scale, height: natural!.h * scale } : undefined

  return (
    <div
      ref={box}
      data-testid="page-view"
      data-zoom={String(props.zoom)}
      className="relative size-full overflow-auto bg-[var(--reader-bg)]"
      onPointerDown={(e) => {
        const el = box.current!
        drag.current = {
          x: e.clientX,
          y: e.clientY,
          left: el.scrollLeft,
          top: el.scrollTop,
          moved: false,
        }
      }}
      onPointerMove={(e) => {
        const el = box.current!
        props.onActivity()
        const r = el.getBoundingClientRect()
        if (e.clientY - r.top < EDGE_PX || r.bottom - e.clientY < EDGE_PX) props.onEdgeHover()
        const d = drag.current
        if (!d || e.buttons === 0) return
        const dx = e.clientX - d.x
        const dy = e.clientY - d.y
        if (Math.abs(dx) + Math.abs(dy) > DRAG_THRESHOLD) d.moved = true
        if (d.moved) {
          el.scrollLeft = d.left - dx
          el.scrollTop = d.top - dy
        }
      }}
      onPointerUp={(e) => {
        const d = drag.current
        drag.current = null
        if (d?.moved) return
        const r = box.current!.getBoundingClientRect()
        props.onZone(clickZone(e.clientX - r.left, r.width || 1, props.direction))
      }}
    >
      <div className="flex min-h-full min-w-full w-max items-center justify-center">
        {props.unreadableName !== null ? (
          <div
            role="img"
            aria-label={t('reader.pageUnreadable')}
            className="flex flex-col items-center gap-2 p-10 text-center"
          >
            <p className="font-medium">{t('reader.pageUnreadable')}</p>
            <p className="text-sm text-[var(--muted)]">{props.unreadableName}</p>
          </div>
        ) : (
          <img
            data-testid="page-image"
            src={props.url}
            alt=""
            draggable={false}
            decoding="async"
            style={imgStyle}
            className={scale ? 'block max-w-none' : 'block max-h-full max-w-full opacity-0'}
            onLoad={(e) =>
              setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })
            }
            onError={props.onError}
          />
        )}
      </div>
    </div>
  )
})
