import type { Ball, Shot, Table, Vec2, World } from '../../../shared/sim/index.ts'
import { createScratch, DT, step, strikeCue, type SimEvent } from '../../../shared/sim/index.ts'
import {
  clipToPlayable,
  firstContact,
  guideBounds,
  guideLengths,
  type Contact,
  type GuideLenSetting,
  type GuideLengths,
  type GuideLines,
} from './predict.ts'

/**
 * Accurate, slim aim guide computed from the same deterministic stroke the game plays (`strikeCue` + `step`).
 * It only keeps what a player needs: the cue ball's line to the first contact, a short line for the object ball
 * and a short line for the cue ball after the hit (real forward/backward spin and swerve, not a stun guess).
 * The full simulation stops at the first contact plus a short look-ahead window (<= 0.4 s), so it stays cheap.
 */

export type GuideShotResult = {
  lines: GuideLines
  ghost: Vec2 | null
  contact: Contact | null
  /** False when the stroke stops before touching a ball or cushion (only the cue line to its stop is drawn). */
  reached: boolean
}

export type GuideShotOpts = {
  preset?: GuideLenSetting
  lengths?: Partial<GuideLengths>
}

const EPS = 1e-9
const LOOKAHEAD = 0.5
/** Slowest cue-ball speed still treated as a meaningful post-impact direction (soft draw reverses slowly). */
const CUE_AFTER_MIN = 0.006

function norm(v: Vec2): Vec2 | null {
  const l = Math.hypot(v.x, v.y)
  return l > EPS ? { x: v.x / l, y: v.y / l } : null
}

function cloneWorld(world: World, table: Table, cuePos: Vec2): World {
  const balls: Ball[] = world.balls.map((b) =>
    b.id === 0
      ? { ...b, p: { x: cuePos.x, y: cuePos.y }, v: { x: 0, y: 0 }, w: { x: 0, y: 0, z: 0 }, z: 0, vz: 0, potted: false, pocket: undefined }
      : { ...b, p: { x: b.p.x, y: b.p.y }, v: { x: 0, y: 0 }, w: { x: 0, y: 0, z: 0 }, z: 0, vz: 0 },
  )
  return { table, balls }
}

/** Fallback when the stroke cannot reach anything: geometric ray for the ghost/object line, true stop for the cue line. */
function stoppedGuide(
  world: World,
  table: Table,
  from: Vec2,
  shot: Shot,
  stop: Vec2 | null,
  lens: GuideLengths,
  box: ReturnType<typeof guideBounds>,
): GuideShotResult {
  const dir = norm(shot.dir) ?? { x: 1, y: 0 }
  const c = firstContact(world, table, 0, dir, from)
  const dist = stop ? Math.hypot(stop.x - from.x, stop.y - from.y) : 0
  const end = dist > 0.015 ? stop! : { x: from.x + dir.x * Math.min(lens.far, 0.35), y: from.y + dir.y * Math.min(lens.far, 0.35) }
  const lines: GuideLines = { cuePath: [from, end] }
  if (c?.kind === 'ball') {
    const cl = dist > 0.015 ? clipToPlayable(from, { x: end.x - from.x, y: end.y - from.y }, box) : null
    void cl
    // keep the aim reference: ghost ring and the line of centres, without drawing the cue line through the stop
    const nx = c.ball.x - c.ghost.x
    const ny = c.ball.y - c.ghost.y
    const nl = Math.hypot(nx, ny) || 1
    const objVec = clipToPlayable(c.ball, { x: (nx / nl) * lens.object, y: (ny / nl) * lens.object }, box)
    lines.objectDir = objVec
    return { lines, ghost: c.ghost, contact: c, reached: false }
  }
  return { lines, ghost: null, contact: c?.kind === 'cushion' ? c : null, reached: false }
}

/**
 * Computes the short, accurate aim guide for `shot` at `cuePos`.
 * `world` is the live game world (not mutated), `table` its table.
 */
export function computeGuideShot(world: World, table: Table, cuePos: Vec2, shot: Shot, opts: GuideShotOpts = {}): GuideShotResult {
  const from = { x: cuePos.x, y: cuePos.y }
  const preset = opts.preset ?? 'default'
  const lens = guideLengths(preset, table)
  if (opts.lengths) {
    for (const k of ['object', 'cueAfter', 'bounce', 'far'] as const) {
      const v = opts.lengths[k]
      if (v !== undefined && Number.isFinite(v) && v > 0) lens[k] = v
    }
  }
  const box = guideBounds(table)
  const dir = norm(shot.dir)
  if (!dir || !(shot.power > 0)) {
    const far = clipToPlayable(from, { x: (dir?.x ?? 1) * lens.far, y: (dir?.y ?? 0) * lens.far }, box)
    return { lines: { cuePath: [from, { x: from.x + far.x, y: from.y + far.y }] }, ghost: null, contact: null, reached: false }
  }

  const w = cloneWorld(world, table, cuePos)
  strikeCue(w, shot)
  const cue = w.balls.find((b) => b.id === 0)!
  const scratch = createScratch(w)
  const events: SimEvent[] = []
  let t = 0
  let first: SimEvent | null = null
  let ghost: Vec2 | null = null
  const maxSteps = Math.floor(6 / DT)
  for (let k = 0; k < maxSteps; k++) {
    const before = events.length
    step(w, DT, t, events, scratch)
    t += DT
    for (let e = before; e < events.length; e++) {
      const ev = events[e]!
      if (ev.type === 'pocket' && ev.a === 0) {
        // cue ball drops before any contact: show the line to the pocket and stop
        const p = { x: cue.p.x, y: cue.p.y }
        return { lines: { cuePath: [from, p] }, ghost: null, contact: null, reached: false }
      }
      if ((ev.type === 'ball' && (ev.a === 0 || ev.b === 0)) || (ev.type === 'cushion' && ev.a === 0)) {
        first = ev
        ghost = { x: cue.p.x, y: cue.p.y }
        break
      }
    }
    if (first) break
    if (w.balls.every((b) => b.potted || (b.v.x === 0 && b.v.y === 0 && b.w.x === 0 && b.w.y === 0 && b.w.z === 0 && b.z === 0 && b.vz === 0))) break
  }

  if (!first || !ghost) {
    const stop = { x: cue.p.x, y: cue.p.y }
    return stoppedGuide(world, table, from, shot, stop, lens, box)
  }

  const g = ghost
  if (first.type === 'cushion') {
    // short bounce line along the real post-contact travel
    let dirAfter: Vec2 | null = null
    let lastV: Vec2 | null = null
    const startSpeed = Math.hypot(cue.v.x, cue.v.y)
    const steps = Math.floor(LOOKAHEAD / DT)
    for (let k = 0; k < steps; k++) {
      const before = events.length
      step(w, DT, t, events, scratch)
      t += DT
      let stop = false
      for (let e = before; e < events.length; e++) {
        const ev = events[e]!
        if ((ev.type === 'ball' && (ev.a === 0 || ev.b === 0)) || (ev.type === 'pocket' && ev.a === 0) || (ev.type === 'cushion' && ev.a === 0)) stop = true
      }
      if (!stop) {
        const cv = { x: cue.v.x, y: cue.v.y }
        if (Math.hypot(cv.x, cv.y) > 0.02) lastV = cv
        if (startSpeed > 0.05 && Math.hypot(cv.x, cv.y) < 0.01) break
      }
      if (stop) break
    }
    dirAfter = lastV ? norm(lastV) : norm(cue.v)
    if (!dirAfter) dirAfter = norm({ x: g.x - from.x, y: g.y - from.y })
    const lines: GuideLines = { cuePath: [from, g] }
    if (dirAfter) {
      const vec = clipToPlayable(g, { x: dirAfter.x * lens.bounce, y: dirAfter.y * lens.bounce }, box)
      lines.cuePath.push({ x: g.x + vec.x, y: g.y + vec.y })
    }
    const seg = first.seg ?? 0
    const c: Contact = { kind: 'cushion', seg, t: Math.hypot(g.x - from.x, g.y - from.y), ghost: g, point: g, normal: { x: 0, y: 0 } }
    return { lines, ghost: null, contact: c, reached: true }
  }

  const otherId = first.a === 0 ? first.b! : first.a
  const obj = w.balls.find((b) => b.id === otherId)!
  const objStart = { x: obj.p.x, y: obj.p.y }
  const objV0 = { x: obj.v.x, y: obj.v.y }
  const cueV0 = { x: cue.v.x, y: cue.v.y }

  // Look ahead briefly for the cue ball's net post-impact direction (draw reverses after the stun phase, a
  // cushion ends the window). The object ball's direction is its immediate post-impact velocity: after a
  // cushion it would of course be a different line, and the guide only shows the short line off the hit.
  const objDir: Vec2 | null = norm(objV0)
  let cueDir: Vec2 | null = norm(cueV0)
  let lastCue: Vec2 | null = Math.hypot(cueV0.x, cueV0.y) > CUE_AFTER_MIN ? cueV0 : null
  const steps = Math.floor(LOOKAHEAD / DT)
  for (let k = 0; k < steps; k++) {
    const before = events.length
    step(w, DT, t, events, scratch)
    t += DT
    let cueStop = false
    for (let e = before; e < events.length; e++) {
      const ev = events[e]!
      if ((ev.type === 'ball' && (ev.a === 0 || ev.b === 0)) || (ev.type === 'pocket' && ev.a === 0) || (ev.type === 'cushion' && ev.a === 0)) cueStop = true
    }
    // a step that hits a cushion already carries the reflected velocity: keep the last free-flight direction
    if (!cueStop) {
      const cv = { x: cue.v.x, y: cue.v.y }
      if (Math.hypot(cv.x, cv.y) > CUE_AFTER_MIN) lastCue = cv
    }
    if (cueStop) break
  }
  cueDir = lastCue ? norm(lastCue) : null

  const lines: GuideLines = { cuePath: [from, g] }
  if (objDir) {
    const vec = clipToPlayable(objStart, { x: objDir.x * lens.object, y: objDir.y * lens.object }, box)
    lines.objectDir = vec
  }
  if (cueDir) {
    const vec = clipToPlayable(g, { x: cueDir.x * lens.cueAfter, y: cueDir.y * lens.cueAfter }, box)
    lines.cueAfter = vec
  }
  const c: Contact = {
    kind: 'ball',
    id: otherId,
    t: Math.hypot(g.x - from.x, g.y - from.y),
    ghost: g,
    ball: objStart,
  }
  return { lines, ghost: g, contact: c, reached: true }
}
