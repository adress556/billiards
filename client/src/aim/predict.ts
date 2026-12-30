import { strikeCue, type Ball, type Shot, type Table, type Vec2 } from '../../../shared/sim/index.ts'

/**
 * The aim guides' geometry, pure (no DOM, no Three.js): where a cue ball sent along `dir` first touches
 * something — a swept circle of radius R against the other balls (centre distance 2R) and against the cushion and jaw
 * segments (distance R from the segment, its end points included) — and the short lines drawn from that contact.
 * `firstContact` is the straight ray (no spin); `shotContact` starts from the same cue strike as the simulation
 * (`strikeCue`): squirt turns the launch direction with the power, and the cloth slide turns a tilted spin axis
 * (side spin at a raised cue) into a curved run that is followed in closed form. Throw and the object ball's own
 * roll are not modelled: this is a guide, the simulation decides.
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

/**
 * First contact of a stroke as it will be played: the cue ball is struck like in the simulation (`strikeCue` with
 * `shot`: squirt with its power, spin axis tilt from the elevation), then travels along the cloth model of
 * `clothStep` in closed form:
 * - sliding: the contact slip is u0 = (v.x − R·w.y, v.y + R·w.x) as in clothStep; its direction stays fixed, the
 *   speed falls by muSlide·g along it and the slide ends when the slip is gone (t = |u0| / (3.5·muSlide·g)):
 *   the path is a parabola;
 * - rolling: straight along the remaining speed v0 − (2/7)·u0, slowing by muRoll·g.
 * The straight ball/cushion ray (`firstContact`) is applied to chords of the slide (the path bends under a
 * millimetre over a 10 ms chord) and to the rolling ray, so the returned contact carries the exact ghost, id,
 * normal and `t` of the real first touch. A stroke without side spin or with a level cue stays one straight ray.
 * `from` defaults to the cue ball's position. A stroke that stops before touching anything returns null.
 */
export function shotContact(
  world: { balls: readonly Pick<Ball, 'id' | 'p' | 'potted'>[] },
  table: Table,
  shot: Pick<Shot, 'dir' | 'power' | 'a' | 'b' | 'elev'>,
  from?: Vec2,
): Contact | null {
  const cue = world.balls.find((b) => b.id === 0)
  const p0 = from ?? cue?.p
  if (!p0) return null
  const l = Math.hypot(shot.dir.x, shot.dir.y)
  if (!(l > 0) || !(shot.power > 0)) return null
  const R = table.R
  const tmp: { table: Table; balls: Ball[] } = {
    table,
    balls: [{ id: 0, p: { x: p0.x, y: p0.y }, v: { x: 0, y: 0 }, w: { x: 0, y: 0, z: 0 }, z: 0, vz: 0, potted: false }],
  }
  strikeCue(tmp, { dir: shot.dir, power: shot.power, a: shot.a, b: shot.b, elev: shot.elev })
  const b = tmp.balls[0]!
  const v0 = { x: b.v.x, y: b.v.y }
  const s0 = Math.hypot(v0.x, v0.y)
  if (!(s0 > 1e-9)) return null
  // slip at the cloth contact, as in clothStep
  const u0 = { x: v0.x - R * b.w.y, y: v0.y + R * b.w.x }
  const ul = Math.hypot(u0.x, u0.y)
  const g = table.physics.g
  const aS = table.physics.muSlide * g
  const aR = table.physics.muRoll * g
  // straight run: no slip (rolling from the start) or the slip is parallel to the travel (plane-curved symmetric case)
  const cross = v0.x * u0.y - v0.y * u0.x
  if (!(ul > 1e-9) || Math.abs(cross) <= 1e-9 * s0 * ul || !(aS > 0)) {
    return firstContact(world, table, 0, v0, p0)
  }
  const h = { x: u0.x / ul, y: u0.y / ul }
  const tSlide = ul / (3.5 * aS)
  const at = (t: number): Vec2 => ({
    x: p0.x + v0.x * t - 0.5 * aS * t * t * h.x,
    y: p0.y + v0.y * t - 0.5 * aS * t * t * h.y,
  })
  // chorded slide: at most 64 chords (10 ms each up to 0.64 s)
  const n = Math.max(1, Math.min(64, Math.ceil(tSlide / 0.01)))
  const dt = tSlide / n
  let prev = { x: p0.x, y: p0.y }
  for (let i = 1; i <= n; i++) {
    const cur = at(i * dt)
    const seg = { x: cur.x - prev.x, y: cur.y - prev.y }
    const L = Math.hypot(seg.x, seg.y)
    if (L > 1e-12) {
      const c = firstContact(world, table, 0, seg, prev)
      if (c && c.t <= L + 1e-12) return c
    }
    prev = cur
  }
  // rolling: straight along the remaining velocity, slowing by muRoll·g
  const vr = { x: v0.x - (2 / 7) * u0.x, y: v0.y - (2 / 7) * u0.y }
  const sr = Math.hypot(vr.x, vr.y)
  if (!(sr > 1e-9)) return null
  const maxDist = aR > 0 ? (sr * sr) / (2 * aR) : Infinity
  const c = firstContact(world, table, 0, vr, prev)
  return c && c.t <= maxDist + 1e-12 ? c : null
}

export type GuideLines = {
  /** The cue ball's path: from → contact (→ after a cushion: the mirrored continuation, BOUNCE_LEN long). */
  cuePath: Vec2[]
  /** After a ball hit: the object ball's travel (drawn from its centre, OBJECT_LEN long) along the line of centres. */
  objectDir?: Vec2
  /** After a ball hit: the cue ball's travel (drawn from the ghost position, CUE_AFTER_LEN long) along the tangent. */
  cueAfter?: Vec2
}

/**
 * Guide-line length presets (P6c): default, long, very long, maximum. The long presets are defined in real metres
 * from the table diagonal `diag = hypot(length, width)` (pool ≈ 2.84 m, snooker ≈ 3.99 m), not by a small factor:
 *   long     → max(default, diag × 0.25)   pool ≈ 0.71 m, snooker ≈ 1.00 m
 *   veryLong → max(default, diag × 0.40)   pool ≈ 1.14 m, snooker ≈ 1.60 m
 *   max      → max(default, diag × 0.56)   pool ≈ 1.59 m, snooker ≈ 2.23 m (≥ diag × 0.55 / ≥ 1.56 / ≥ 2.2 m)
 * `default` keeps the old lengths: pool 0.25 / 0.25 / 0.4 m (object / cue-after / bounce), snooker × length / 2.54.
 * New presets use `diag` directly (no extra snooker scaling on top) so snooker lines do not overshoot; every line is
 * still clipped to the playable cloth. Deterministic.
 */
export const GUIDE_LEN_PRESETS = ['default', 'long', 'veryLong', 'max'] as const
export type GuideLenSetting = (typeof GUIDE_LEN_PRESETS)[number]
export const GUIDE_DIAG_FACTORS = { long: 0.25, veryLong: 0.4, max: 0.56 } as const
/** Default free line (nothing hit) in metres before the snooker scale: 3 m. */
export const FREE_FAR = 3

export type GuideLengths = { object: number; cueAfter: number; bounce: number; far: number }

/**
 * The lengths (metres, before clipping) of the guide lines for a preset on a table: object line, cue-ball after
 * line, cushion bounce and the free line (nothing hit). Default: the classic constants scaled by `guideScale`
 * (snooker × length / 2.54). Long presets: at least `diag × 0.25 / 0.40 / 0.56` for every one of them, never less
 * than the default. No table → the default constants (unscaled).
 */
export function guideLengths(preset: GuideLenSetting, table?: Pick<Table, 'length' | 'width'>): GuideLengths {
  const scale = table ? guideScale(table) : 1
  const base: GuideLengths = { object: OBJECT_LEN * scale, cueAfter: CUE_AFTER_LEN * scale, bounce: BOUNCE_LEN * scale, far: FREE_FAR * scale }
  if (preset === 'default' || !table || !(table.length > 0) || !(table.width > 0)) return base
  const target = Math.hypot(table.length, table.width) * GUIDE_DIAG_FACTORS[preset]
  return {
    object: Math.max(base.object, target),
    cueAfter: Math.max(base.cueAfter, target),
    bounce: Math.max(base.bounce, target),
    far: Math.max(base.far, target),
  }
}

export type GuideOpts = {
  /** The table: its length scales the default lines (pool 1, snooker ≈ 1.405), the long presets use its diagonal, and
   * every line is clipped to the playable cloth. */
  table?: Pick<Table, 'length' | 'width' | 'R'>
  /** Vertical tip offset b (−0.6…0.6): > 0 follow, < 0 draw; shapes the cue ball's line after the hit. */
  b?: number
  /** Stroke power as a share of POWER_MAX (0…1, default 1): follow/draw grows with power. */
  power?: number
  /** Length preset (`guideLengths`): default, long, veryLong or max (missing = default). */
  preset?: GuideLenSetting
  /** Explicit line lengths in metres (override the preset; used by tests / callers that know their lengths). */
  lengths?: Partial<GuideLengths>
}

/** Half extents of the playable rectangle for a ball centre (kept one ball radius inside the rails). */
export type GuideBounds = { hx: number; hy: number }

/** The playable rectangle of a table for the guide's end points (ball centres stay this far inside the rails). */
export function guideBounds(table: Pick<Table, 'length' | 'width' | 'R'>): GuideBounds {
  return { hx: Math.max(0, table.length / 2 - table.R), hy: Math.max(0, table.width / 2 - table.R) }
}

/** Shortens `vec` (from `start`) so that its end stays inside the playable rectangle (a line never runs through a rail). */
export function clipToPlayable(start: Vec2, vec: Vec2, box: GuideBounds): Vec2 {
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
export function guideLines(from: Vec2, contact: Contact | null, dir: Vec2, far = FREE_FAR, opts: GuideOpts = {}): GuideLines {
  const l = Math.hypot(dir.x, dir.y) || 1
  const d = { x: dir.x / l, y: dir.y / l }
  const preset: GuideLenSetting = opts.preset && (GUIDE_LEN_PRESETS as readonly string[]).includes(opts.preset) ? opts.preset : 'default'
  const presetLens = guideLengths(preset, opts.table)
  const scale = opts.table ? guideScale(opts.table) : 1
  const len = (key: keyof GuideLengths, override?: number): number => {
    if (override !== undefined && Number.isFinite(override) && override > 0) return override
    return presetLens[key]
  }
  const box = opts.table ? guideBounds(opts.table) : null
  const fit = (start: Vec2, vec: Vec2): Vec2 => (box ? clipToPlayable(start, vec, box) : vec)
  if (!contact) {
    // free line: the default scales `far` with the snooker table like before; a long preset takes at least its target;
    // an explicit `lengths.far` overrides the preset (like object/cueAfter/bounce do)
    const farOpt = opts.lengths?.far
    const given = farOpt !== undefined && Number.isFinite(farOpt) && farOpt > 0
    const freeLen = len('far', given ? farOpt : preset === 'default' ? far * scale : Math.max(far * scale, presetLens.far))
    const vec = fit(from, { x: d.x * freeLen, y: d.y * freeLen })
    return { cuePath: [from, { x: from.x + vec.x, y: from.y + vec.y }] }
  }
  const g = contact.ghost
  if (contact.kind === 'cushion') {
    const k = 2 * (d.x * contact.normal.x + d.y * contact.normal.y)
    const r = { x: d.x - k * contact.normal.x, y: d.y - k * contact.normal.y }
    const bounce = len('bounce', opts.lengths?.bounce)
    const vec = fit(g, { x: r.x * bounce, y: r.y * bounce })
    return { cuePath: [from, g, { x: g.x + vec.x, y: g.y + vec.y }] }
  }
  const nx = contact.ball.x - g.x
  const ny = contact.ball.y - g.y
  const nl = Math.hypot(nx, ny) || 1
  const n = { x: nx / nl, y: ny / nl }
  const objectLen = len('object', opts.lengths?.object)
  const objVec = fit(contact.ball, { x: n.x * objectLen, y: n.y * objectLen })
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
    const cueAfter = len('cueAfter', opts.lengths?.cueAfter)
    const lineLen = cueAfter * Math.max(0.6, 1 + 0.25 * b * pw)
    const vec = fit(g, { x: (vx / vl) * lineLen, y: (vy / vl) * lineLen })
    out.cueAfter = vec
  }
  return out
}
