import type { Ball, Table, Vec2 } from '../../../shared/sim/index.ts'

/**
 * The aim guides' geometry, pure (no DOM, no Three.js, no simulation): where a cue ball sent along `dir` first touches
 * something — a swept circle of radius R against the other balls (centre distance 2R) and against the cushion and jaw
 * segments (distance R from the segment, its end points included) — and the short lines drawn from that contact.
 * Spin, throw, and the cue ball's own rolling are ignored: this is a guide, the simulation decides.
 */

export type BallContact = { kind: 'ball'; id: number; t: number; /** cue ball centre at contact */ ghost: Vec2; /** the object ball's centre */ ball: Vec2 }
export type CushionContact = { kind: 'cushion'; seg: number; t: number; /** cue ball centre at contact */ ghost: Vec2; /** the touched point on the segment */ point: Vec2; /** unit, towards the cue ball */ normal: Vec2 }
export type Contact = BallContact | CushionContact

/** Base lengths of the short guide lines (m, pool table): after a ball hit, after a cushion hit. */
export const OBJECT_LEN = 0.25
export const CUE_AFTER_LEN = 0.25
export const BOUNCE_LEN = 0.4
/** The pool table's length (m): the guide lengths scale with the table length (snooker 3.569 / 2.54 ≈ 1.405). */
export const GUIDE_BASE_LENGTH = 2.54
/** Scale of the guide lines for a table: its length / 2.54 (pool 1, snooker ≈ 1.405). */
export function guideScale(table: { length: number }): number {
  return Number.isFinite(table.length) && table.length > 0 ? table.length / GUIDE_BASE_LENGTH : 1
}
/** A cut thinner than this (|sin of the cut angle|) leaves the cue ball standing: no line for it. */
const MIN_TANGENT = 0.06
const EPS = 1e-9

/**
 * The first thing the cue ball touches along `dir` (unit) from `from` (default: the cue ball's position), or null
 * (nothing in reach — on a closed table that does not happen). Potted balls are ignored. `t` is the distance the cue
 * ball's centre travels; a ball already touching the cue ball in the line of fire gives `t = 0`.
 */
export function firstContact(world: { balls: readonly Pick<Ball, 'id' | 'p' | 'potted'>[] }, table: Table, cueId: number, dir: Vec2, from?: Vec2): Contact | null {
  const cue = world.balls.find((b) => b.id === cueId)
  const p = from ?? cue?.p
  if (!p) return null
  const l = Math.hypot(dir.x, dir.y)
  if (!(l > 0)) return null
  const d = { x: dir.x / l, y: dir.y / l }
  const R = table.R
  let best: Contact | null = null
  let bestT = Infinity

  for (const o of world.balls) {
    if (o.id === cueId || o.potted) continue
    const mx = o.p.x - p.x
    const my = o.p.y - p.y
    const b = d.x * mx + d.y * my
    if (b < 0) continue // behind the line of fire (a ball already touching beside it is not in the way either)
    const c = mx * mx + my * my - 4 * R * R
    const disc = b * b - c
    if (disc < 0) continue
    const t = c <= 0 ? 0 : b - Math.sqrt(disc)
    if (t < bestT) {
      bestT = t
      best = { kind: 'ball', id: o.id, t, ghost: { x: p.x + d.x * t, y: p.y + d.y * t }, ball: { x: o.p.x, y: o.p.y } }
    }
  }

  table.cushions.forEach((s, i) => {
    const ex = s.b.x - s.a.x
    const ey = s.b.y - s.a.y
    const len2 = ex * ex + ey * ey
    if (len2 < EPS) return
    // the swept circle meets the segment's offset line (the side the cue ball is on)
    const d0 = (p.x - s.a.x) * s.n.x + (p.y - s.a.y) * s.n.y
    const side = d0 < 0 ? -1 : 1
    const dn = (d.x * s.n.x + d.y * s.n.y) * side
    if (dn < -EPS) {
      let t = (side * R - d0) / (dn * side)
      if (t < 0 && Math.abs(d0) <= R + 1e-6) t = 0 // already touching (or sunk into) the segment, aimed at it
      if (t >= 0 && t < bestT) {
        const gx = p.x + d.x * t
        const gy = p.y + d.y * t
        const k = ((gx - s.a.x) * ex + (gy - s.a.y) * ey) / len2
        if (k >= 0 && k <= 1) {
          bestT = t
          const nx = s.n.x * side
          const ny = s.n.y * side
          best = { kind: 'cushion', seg: i, t, ghost: { x: gx, y: gy }, point: { x: gx - nx * R, y: gy - ny * R }, normal: { x: nx, y: ny } }
        }
      }
    }
    // ... or one of its end points
    for (const e of [s.a, s.b]) {
      const mx = e.x - p.x
      const my = e.y - p.y
      const b = d.x * mx + d.y * my
      if (b < 0) continue
      const c = mx * mx + my * my - R * R
      const disc = b * b - c
      if (disc < 0) continue
      const t = c <= 0 ? 0 : b - Math.sqrt(disc)
      if (t < bestT) {
        bestT = t
        const gx = p.x + d.x * t
        const gy = p.y + d.y * t
        const nx = (gx - e.x) / R
        const ny = (gy - e.y) / R
        best = { kind: 'cushion', seg: i, t, ghost: { x: gx, y: gy }, point: { x: e.x, y: e.y }, normal: { x: nx, y: ny } }
      }
    }
  })
  return best
}

export type GuideLines = {
  /** The cue ball's path: from → contact (→ after a cushion: the mirrored continuation, BOUNCE_LEN long). */
  cuePath: Vec2[]
  /** After a ball hit: the object ball's travel (drawn from its centre, OBJECT_LEN long) along the line of centres. */
  objectDir?: Vec2
  /** After a ball hit: the cue ball's travel (drawn from the ghost position, CUE_AFTER_LEN long) along the tangent. */
  cueAfter?: Vec2
}

export type GuideOpts = {
  /** The table: its length scales the lines (pool 1, snooker ≈ 1.405) and clips them to the playable cloth. */
  table?: Pick<Table, 'length' | 'width' | 'R'>
  /** Vertical tip offset b (−0.6…0.6): > 0 follow, < 0 draw; shapes the cue ball's line after the hit. */
  b?: number
  /** Stroke power as a share of POWER_MAX (0…1, default 1): follow/draw grows with power. */
  power?: number
}

/** The playable rectangle of a table for the guide's end points (ball centres stay this far inside the rails). */
function playable(table: Pick<Table, 'length' | 'width' | 'R'>): { hx: number; hy: number } {
  return { hx: Math.max(0, table.length / 2 - table.R), hy: Math.max(0, table.width / 2 - table.R) }
}

/** Shortens `vec` (from `start`) so that its end stays inside the playable rectangle (a line never runs through a rail). */
function clipToCloth(start: Vec2, vec: Vec2, box: { hx: number; hy: number }): Vec2 {
  let k = 1
  const lim = (p: number, d: number, h: number) => {
    if (d > 1e-12) k = Math.min(k, (h - p) / d)
    else if (d < -1e-12) k = Math.min(k, (-h - p) / d)
  }
  lim(start.x, vec.x, box.hx)
  lim(start.y, vec.y, box.hy)
  if (!Number.isFinite(k)) k = 0
  return { x: vec.x * Math.max(0, k), y: vec.y * Math.max(0, k) }
}

/**
 * The lines for a contact. After a ball hit the cue ball is shown going along the tangent (the stun approximation), bent
 * along the line of centres by the tip's vertical offset (`opts.b`: follow > 0, draw < 0, stronger with power) and a
 * full-ball hit has none at stun. After a cushion: the mirror reflection. Lengths scale with the table length; lines
 * are clipped to the playable cloth. `contact` null (nothing hit): a straight line of `far` metres.
 */
export function guideLines(from: Vec2, contact: Contact | null, dir: Vec2, far = 3, opts: GuideOpts = {}): GuideLines {
  const l = Math.hypot(dir.x, dir.y) || 1
  const d = { x: dir.x / l, y: dir.y / l }
  const scale = opts.table ? guideScale(opts.table) : 1
  const box = opts.table ? playable(opts.table) : null
  const fit = (start: Vec2, vec: Vec2): Vec2 => (box ? clipToCloth(start, vec, box) : vec)
  if (!contact) {
    const vec = fit(from, { x: d.x * far * scale, y: d.y * far * scale })
    return { cuePath: [from, { x: from.x + vec.x, y: from.y + vec.y }] }
  }
  const g = contact.ghost
  if (contact.kind === 'cushion') {
    const k = 2 * (d.x * contact.normal.x + d.y * contact.normal.y)
    const r = { x: d.x - k * contact.normal.x, y: d.y - k * contact.normal.y }
    const vec = fit(g, { x: r.x * BOUNCE_LEN * scale, y: r.y * BOUNCE_LEN * scale })
    return { cuePath: [from, g, { x: g.x + vec.x, y: g.y + vec.y }] }
  }
  const nx = contact.ball.x - g.x
  const ny = contact.ball.y - g.y
  const nl = Math.hypot(nx, ny) || 1
  const n = { x: nx / nl, y: ny / nl }
  const objVec = fit(contact.ball, { x: n.x * OBJECT_LEN * scale, y: n.y * OBJECT_LEN * scale })
  const out: GuideLines = { cuePath: [from, g], objectDir: objVec }
  const k = d.x * n.x + d.y * n.y
  const tx = d.x - k * n.x
  const ty = d.y - k * n.y
  const tl = Math.hypot(tx, ty)
  const b = Number.isFinite(opts.b) ? Math.max(-0.6, Math.min(0.6, opts.b as number)) : 0
  const pw = Number.isFinite(opts.power) ? Math.max(0, Math.min(1, opts.power as number)) : 1
  const hasTangent = tl > MIN_TANGENT
  // follow (b > 0) adds a component along the line of centres, draw (b < 0) pulls back along it; grows with power
  const follow = b * (0.55 + 0.45 * pw) * 0.9
  const vx = (hasTangent ? tx / tl : 0) + n.x * follow
  const vy = (hasTangent ? ty / tl : 0) + n.y * follow
  const vl = Math.hypot(vx, vy)
  if (vl > 0.02) {
    // a draw trims the line a little, follow lengthens it (both with |b| and power)
    const len = CUE_AFTER_LEN * scale * Math.max(0.6, 1 + 0.25 * b * pw)
    const vec = fit(g, { x: (vx / vl) * len, y: (vy / vl) * len })
    out.cueAfter = vec
  }
  return out
}
