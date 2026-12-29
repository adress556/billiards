import type { Vec2 } from '../../../shared/sim/index.ts'
import { PULL_MAX } from './aim.ts'

/** Share of the screen's short side that a full pull-back travels (screen pixels). */
export const PULL_FULL_FRACTION = 0.50
/** Smallest full pull-back distance on screen (px). */
export const PULL_FULL_MIN = 160
/** Largest full pull-back distance on screen (px). */
export const PULL_FULL_MAX = 340
/** Free border kept to the viewport edges when the touch pull is fitted to the available room (px). */
export const PULL_EDGE_MARGIN = 14
/** Smallest adaptive full pull distance on screen (px), and the floor of the room-based fit. */
export const PULL_ROOM_MIN = 96

/** Screen pixels a full pull-back (PULL_MAX) travels for a view size: short side × 0.50, clamped to 160–340 px. */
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
 * Adaptive full pull distance for a touch drag that starts at `start` (CSS px) and pulls along `back` (unit screen
 * direction, y down) inside a `width` × `height` viewport: the room to the first viewport edge along `back` (with
 * PULL_EDGE_MARGIN px kept free, 90 % of it used), capped at the base full distance and floored at 96 px:
 * `clamp(min(baseFullPx, max(96, room × 0.90)), 96, 340)`. So a finger can always reach 100 % before the screen edge
 * when the cue points at the edge.
 */
export function pullFullForPointer(
  start: { x: number; y: number },
  back: { x: number; y: number },
  width: number,
  height: number,
  baseFullPx: number,
): number {
  const base = Number.isFinite(baseFullPx) && baseFullPx > 0 ? baseFullPx : PULL_FULL_MIN
  const fit = (px: number) => Math.min(PULL_FULL_MAX, Math.max(PULL_ROOM_MIN, px))
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return fit(base)
  const bl = Math.hypot(back.x, back.y)
  if (!(bl > 1e-9)) return fit(base)
  const bx = back.x / bl
  const by = back.y / bl
  const margin = Math.min(PULL_EDGE_MARGIN, Math.min(width, height) / 4)
  let room = Infinity
  if (bx > 1e-9) room = Math.min(room, (width - margin - start.x) / bx)
  else if (bx < -1e-9) room = Math.min(room, (margin - start.x) / bx)
  if (by > 1e-9) room = Math.min(room, (height - margin - start.y) / by)
  else if (by < -1e-9) room = Math.min(room, (margin - start.y) / by)
  if (!Number.isFinite(room)) room = base
  const available = Math.max(0, room)
  return fit(Math.min(base, Math.max(PULL_ROOM_MIN, available * 0.9)))
}

/**
 * The pull axis in screen space: `back` is the unit direction of the cue's butt on screen (screen coordinates,
 * y down), `{ x: 0, y: 1 }` when the projection is degenerate; `pxPerM` is the fixed screen mapping of `pullPxPerM`
 * (touch drags adapt it per drag via `pullFullForPointer`, see input/pointer.ts).
 */
export function pullAxisFor(dir: Vec2 | null | undefined, width: number, height: number): { back: Vec2; pxPerM: number } {
  const pxPerM = pullPxPerM(width, height)
  if (!dir) return { back: { x: 0, y: 1 }, pxPerM }
  const len = Math.hypot(dir.x, dir.y)
  if (!(len >= 1)) return { back: { x: 0, y: 1 }, pxPerM }
  return { back: { x: dir.x / len, y: dir.y / len }, pxPerM }
}
