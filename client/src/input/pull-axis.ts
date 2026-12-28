import type { Vec2 } from '../../../shared/sim/index.ts'
import { PULL_MAX } from './aim.ts'

/** Share of the screen's short side that a full pull-back travels (screen pixels). */
export const PULL_FULL_FRACTION = 0.38
/** Smallest full pull-back distance on screen (px). */
export const PULL_FULL_MIN = 120
/** Largest full pull-back distance on screen (px). */
export const PULL_FULL_MAX = 260

/** Screen pixels a full pull-back (PULL_MAX) travels for a view size: short side × 0.38, clamped to 120–260 px. */
export function pullFullPx(width: number, height: number): number {
  const short = Math.min(width, height)
  const span = Number.isFinite(short) && short > 0 ? short * PULL_FULL_FRACTION : PULL_FULL_MIN
  return Math.min(PULL_FULL_MAX, Math.max(PULL_FULL_MIN, span))
}

/**
 * The screen mapping of the cue's pull: screen pixels per metre of pull, independent of the camera's zoom and
 * angle (only the view's short side counts), so the same drag on screen gives the same pull in every camera.
 */
export function pullPxPerM(width: number, height: number): number {
  return pullFullPx(width, height) / PULL_MAX
}

/**
 * The pull axis in screen space: `back` is the unit direction of the cue's butt on screen (screen coordinates,
 * y down), `{ x: 0, y: 1 }` when the projection is degenerate; `pxPerM` is the fixed screen mapping of `pullPxPerM`.
 */
export function pullAxisFor(dir: Vec2 | null | undefined, width: number, height: number): { back: Vec2; pxPerM: number } {
  const pxPerM = pullPxPerM(width, height)
  if (!dir) return { back: { x: 0, y: 1 }, pxPerM }
  const len = Math.hypot(dir.x, dir.y)
  if (!(len >= 1)) return { back: { x: 0, y: 1 }, pxPerM }
  return { back: { x: dir.x / len, y: dir.y / len }, pxPerM }
}
