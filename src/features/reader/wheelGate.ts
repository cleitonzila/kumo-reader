/**
 * Groups wheel events into gestures: a gesture ends after `idleMs` without
 * events, so trackpad momentum counts as one gesture and turns at most one
 * page.
 */
export function createWheelGate(idleMs = 150) {
  let last = -Infinity
  return {
    isNewGesture(now: number): boolean {
      const fresh = now - last > idleMs
      last = now
      return fresh
    },
  }
}
