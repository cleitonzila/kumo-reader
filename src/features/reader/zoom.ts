import type { Fit } from '../../ipc/bindings/Fit'

export type Size = { w: number; h: number }
export type Point = { x: number; y: number }

export const MIN_ZOOM = 0.25
export const MAX_ZOOM = 8
export const ZOOM_STEP = 1.25

/** CSS pixels per image pixel for a fit. `original` is one image pixel per device pixel. */
export function fitScale(img: Size, view: Size, fit: Fit, dpr: number): number {
  switch (fit) {
    case 'window':
      return Math.min(view.w / img.w, view.h / img.h)
    case 'width':
      return view.w / img.w
    case 'height':
      return view.h / img.h
    case 'original':
      return 1 / dpr
  }
}

/** Zoom is relative to the fit: 1 is the fit itself. */
export function clampZoom(z: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z))
}

/** New scroll offset so the content point under `pointer` stays put when zoom goes z0 → z1. */
export function zoomAt(z0: number, z1: number, pan: Point, pointer: Point): Point {
  const k = z1 / z0
  return { x: (pan.x + pointer.x) * k - pointer.x, y: (pan.y + pointer.y) * k - pointer.y }
}

/** Space and wheel scroll an oversized page to its edge before turning. */
export function scrollOrTurn(pos: number, max: number, delta: number): 'scroll' | 'turn' {
  if (max <= 1) return 'turn'
  if (delta > 0) return pos >= max - 1 ? 'turn' : 'scroll'
  return pos <= 1 ? 'turn' : 'scroll'
}
