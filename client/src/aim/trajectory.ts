import type { Game } from '../../../shared/game/index.ts'
import { simulate, strikeCue, type Ball, type Shot, type SimEvent, type Table, type Vec2, type World } from '../../../shared/sim/index.ts'
import { legalTargetIds } from './snap.ts'
import { clipToPlayable, type GuideBounds, type GuideLines } from './predict.ts'

export type ShotVerdict = 'good' | 'foul' | 'skull' | 'neutral'

export type BallTrack = {
  id: number
  cue: boolean
  points: Vec2[]
  potted: boolean
}

export type TrajectoryData = {
  tracks: BallTrack[]
  /** First ball struck by the cue ball (id), or null when the cue hits no ball. */
  firstHitId: number | null
  /** Stroke power percentage (0–100) this preview was simulated at. */
  powerPct: number
  /** True when the magnetic aim detent is currently locked onto a pocket line. */
  snapped?: boolean
  /** Live outcome assessment of the simulated stroke. */
  verdict: ShotVerdict
}

function firstHitOf(events: readonly SimEvent[]): number | null {
  const firstBallEv = events.find((e) => e.type === 'ball' && (e.a === 0 || e.b === 0))
  return firstBallEv ? (firstBallEv.a === 0 ? firstBallEv.b! : firstBallEv.a) : null
}

function nearestIndex(points: readonly Vec2[], target: Vec2): number {
  let best = 0
  let bestD = Infinity
  for (let i = 0; i < points.length; i++) {
    const p = points[i]!
    const dx = p.x - target.x
    const dy = p.y - target.y
    const d = dx * dx + dy * dy
    if (d < bestD) {
      bestD = d
      best = i
    }
  }
  return best
}

/** First unit direction leaving `points[from]` after at least `minDist` metres (null: the ball stays there). */
function leavingDir(points: readonly Vec2[], from: number, minDist: number): Vec2 | null {
  const p0 = points[from]
  if (!p0) return null
  const min2 = minDist * minDist
  for (let i = from + 1; i < points.length; i++) {
    const p = points[i]!
    const dx = p.x - p0.x
    const dy = p.y - p0.y
    const d2 = dx * dx + dy * dy
    if (d2 >= min2) {
      const l = Math.sqrt(d2)
      return { x: dx / l, y: dy / l }
    }
  }
  return null
}

/**
 * Refines the classic short guide lines with the simulated stroke (P6d.2): the pre-contact aim line stays the exact
 * `shotContact` path, while the object-ball direction, the cue ball's after-contact direction and a cushion rebound
 * take their *direction* from the deterministic simulation, keeping the classic preset lengths, clipped to the cloth.
 * Only a short straight segment per line is shown (the rough route, not the full multi-cushion track); no curve is
 * sampled and no per-ball colours are involved.
 */
export function refineGuideLines(lines: GuideLines, trajectory: TrajectoryData, bounds?: GuideBounds): GuideLines {
  const cue = trajectory.tracks.find((tr) => tr.cue)
  const clip = (start: Vec2, dir: Vec2, len: number): Vec2 => {
    const vec = { x: dir.x * len, y: dir.y * len }
    return bounds ? clipToPlayable(start, vec, bounds) : vec
  }
  if (trajectory.firstHitId !== null) {
    const obj = trajectory.tracks.find((tr) => tr.id === trajectory.firstHitId)
    const ghost = lines.cuePath[lines.cuePath.length - 1]!
    let objectDir = lines.objectDir
    let cueAfter = lines.cueAfter
    if (obj && obj.points.length >= 2 && objectDir) {
      const dir = leavingDir(obj.points, 0, 0.002)
      if (dir) objectDir = clip(obj.points[0]!, dir, Math.hypot(objectDir.x, objectDir.y))
    }
    if (cue && cue.points.length >= 2 && obj && obj.points.length >= 1) {
      // the sampled cue point nearest the object ball's start is the contact; its next distinct move is the rebound
      const ci = nearestIndex(cue.points, obj.points[0]!)
      const dir = leavingDir(cue.points, ci, 0.008)
      if (cueAfter) {
        if (dir) cueAfter = clip(ghost, dir, Math.hypot(cueAfter.x, cueAfter.y))
        else cueAfter = undefined // the simulation has the cue ball stop at contact (full-ball stun)
      }
    }
    return cueAfter ? { cuePath: lines.cuePath, objectDir, cueAfter } : { cuePath: lines.cuePath, objectDir }
  }
  if (cue && cue.points.length >= 2 && lines.cuePath.length >= 3) {
    const g = lines.cuePath[1]!
    const end = lines.cuePath[2]!
    const len = Math.hypot(end.x - g.x, end.y - g.y)
    const dir = leavingDir(cue.points, nearestIndex(cue.points, g), 0.008)
    if (dir && len > 0) {
      const vec = clip(g, dir, len)
      return { cuePath: [lines.cuePath[0]!, g, { x: g.x + vec.x, y: g.y + vec.y }] }
    }
  }
  return lines
}

/** Minimum movement (m) between sampled points along a ball's path to keep polylines smooth yet compact. */
const STEP_DIST2 = 0.014 * 0.014
/** A ball that moved less than this (m) from its start is treated as undisturbed. */
const MOVE_EPS2 = 0.002 * 0.002
const MAX_PREVIEW_TIME = 15

function cloneWorld(world: World, table: Table, cuePos: Vec2): World {
  const balls: Ball[] = world.balls.map((b) =>
    b.id === 0
      ? { ...b, p: { x: cuePos.x, y: cuePos.y }, v: { x: 0, y: 0 }, w: { x: 0, y: 0, z: 0 }, z: 0, vz: 0, potted: false, pocket: undefined }
      : { ...b, p: { x: b.p.x, y: b.p.y }, v: { x: 0, y: 0 }, w: { x: 0, y: 0, z: 0 }, z: 0, vz: 0 },
  )
  return { ...world, table, balls }
}

function assessVerdict(events: readonly SimEvent[], potted: ReadonlySet<number>, game: Game | undefined, training: boolean, calledPocket: number | null): ShotVerdict {
  const scratch = potted.has(0)
  const offTable = events.some((e) => e.type === 'offTable')
  const firstBallEv = events.find((e) => e.type === 'ball' && (e.a === 0 || e.b === 0))
  const firstHit = firstHitOf(events)
  const legal = game ? legalTargetIds(game, training) : null
  const wrongFirst = !training && legal !== null && firstHit !== null && !legal.has(firstHit)
  const noHit = firstHit === null

  // 8-ball potted illegally (or into a non-called pocket) -> skull (instant loss)
  if (potted.has(8) && game?.rules.kind === '8ball') {
    const eightLegal = legal?.has(8) ?? false
    if (!eightLegal || scratch || wrongFirst || offTable) return 'skull'
    if (!training) {
      const eightEv = events.find((e) => e.type === 'pocket' && e.a === 8)
      if (calledPocket === null || eightEv?.pocket !== calledPocket) return 'skull'
    }
    return 'good'
  }

  // any foul -> red cross
  if (scratch || offTable || (!training && (noHit || wrongFirst))) return 'foul'
  if (!training && game?.rules.kind === '8ball' && game.rules.phase !== 'break' && potted.size === 0 && firstBallEv) {
    const cushionAfter = events.some((e) => e.t >= firstBallEv.t && e.type === 'cushion')
    if (!cushionAfter) return 'foul'
  }

  // legal shot potting at least one legal target ball -> green arrow
  const pottedObjects = [...potted].filter((id) => id !== 0)
  if (pottedObjects.length > 0) {
    if (training || !legal || pottedObjects.some((id) => legal.has(id))) return 'good'
  }
  return 'neutral'
}

/**
 * Simulates the current shot on a cloned world and returns the full polyline path of every ball that moves
 * (cue ball and struck object balls, including spin, cushion bounces, pocketed flags and verdict). One single
 * deterministic simulation with the same `strikeCue` / `simulate` the game uses (P6d: no perturbation runs any
 * more; `shot` carries the effective break power and the `miscue` flag from `rollMiscue` like `fire` does).
 */
export function computeTrajectory(
  world: World,
  table: Table,
  cuePos: Vec2,
  shot: Shot,
  powerPct = 55,
  snapped = false,
  game?: Game,
  training = false,
  calledPocket: number | null = null,
): TrajectoryData {
  const simWorld = cloneWorld(world, table, cuePos)
  const start = new Map<number, Vec2>()
  const pts = new Map<number, Vec2[]>()
  const potted = new Set<number>()
  for (const b of simWorld.balls) {
    if (b.potted) continue
    const p0 = { x: b.p.x, y: b.p.y }
    start.set(b.id, p0)
    pts.set(b.id, [p0])
  }

  strikeCue(simWorld, shot)

  const { events } = simulate(
    simWorld,
    (_t, w) => {
      for (const b of w.balls) {
        const list = pts.get(b.id)
        if (!list) continue
        if (b.potted) {
          if (!potted.has(b.id)) {
            potted.add(b.id)
            const last = list[list.length - 1]!
            const dx = b.p.x - last.x
            const dy = b.p.y - last.y
            if (dx * dx + dy * dy > 1e-6) list.push({ x: b.p.x, y: b.p.y })
          }
          continue
        }
        const last = list[list.length - 1]!
        const dx = b.p.x - last.x
        const dy = b.p.y - last.y
        if (dx * dx + dy * dy >= STEP_DIST2) list.push({ x: b.p.x, y: b.p.y })
      }
    },
    8,
    MAX_PREVIEW_TIME,
  )

  for (const b of simWorld.balls) {
    const list = pts.get(b.id)
    if (!list || b.potted) continue
    const last = list[list.length - 1]!
    const dx = b.p.x - last.x
    const dy = b.p.y - last.y
    if (dx * dx + dy * dy > 1e-6) list.push({ x: b.p.x, y: b.p.y })
  }

  const tracks: BallTrack[] = []
  for (const [id, list] of pts) {
    if (list.length < 2) continue
    const p0 = start.get(id)!
    const moved = list.some((p) => {
      const dx = p.x - p0.x
      const dy = p.y - p0.y
      return dx * dx + dy * dy >= MOVE_EPS2
    })
    if (!moved) continue
    const isPotted = potted.has(id)
    tracks.push({
      id,
      cue: id === 0,
      points: list,
      potted: isPotted,
    })
  }
  const verdict = assessVerdict(events, potted, game, training, calledPocket)
  return { tracks, firstHitId: firstHitOf(events), powerPct, snapped, verdict }
}
