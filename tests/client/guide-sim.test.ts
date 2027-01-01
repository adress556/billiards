import { describe, expect, it } from 'vitest'
import { DT, POWER_MAX, createScratch, makeTable, step, strikeCue, type Ball, type Shot, type SimEvent, type Vec2, type World } from '../../shared/sim/index.ts'
import { computeGuideShot } from '../../client/src/aim/guide-sim.ts'
import { DEFAULT_ELEV } from '../../client/src/input/aim.ts'

const table = makeTable('pool')
const R = table.R
const mkBall = (id: number, x: number, y: number): Ball => ({ id, p: { x, y }, v: { x: 0, y: 0 }, w: { x: 0, y: 0, z: 0 }, z: 0, vz: 0, potted: false })
const ballsOf = (cue: Vec2, obj: Vec2) => [mkBall(0, cue.x, cue.y), mkBall(1, obj.x, obj.y)]
const dirOf = (v: Vec2): Vec2 => {
  const l = Math.hypot(v.x, v.y) || 1
  return { x: v.x / l, y: v.y / l }
}
const angle = (a: Vec2, b: Vec2) => Math.acos(Math.max(-1, Math.min(1, a.x * b.x + a.y * b.y)))

/** Runs the real simulation and records first contact and the net/terminal directions of both balls after it. */
function realShot(cue: Vec2, obj: Vec2, shot: Shot) {
  const w: World = { table, balls: ballsOf(cue, obj) }
  strikeCue(w, shot)
  const scratch = createScratch(w)
  const events: SimEvent[] = []
  let t = 0
  let ghost: Vec2 | null = null
  let objDir: Vec2 | null = null
  let cueDir: Vec2 | null = null
  let reached = false
  let lastCueV: Vec2 = { x: 0, y: 0 }
  let look = 0
  for (let k = 0; k < 7000; k++) {
    const before = events.length
    step(w, DT, t, events, scratch)
    t += DT
    if (!reached) {
      for (let e = before; e < events.length; e++) {
        const ev = events[e]!
        if ((ev.type === 'ball' && (ev.a === 0 || ev.b === 0)) || (ev.type === 'cushion' && ev.a === 0)) {
          reached = true
          ghost = { x: w.balls[0]!.p.x, y: w.balls[0]!.p.y }
          if (ev.type === 'ball') {
            const o = w.balls.find((b) => b.id === (ev.a === 0 ? ev.b : ev.a))!
            if (Math.hypot(o.v.x, o.v.y) > 0.035) objDir = dirOf(o.v)
            lastCueV = { x: w.balls[0]!.v.x, y: w.balls[0]!.v.y }
          }
          break
        }
      }
    } else {
      look += DT
      let stop = false
      for (let e = before; e < events.length; e++) {
        const ev = events[e]!
        if ((ev.type === 'ball' && (ev.a === 0 || ev.b === 0)) || (ev.type === 'pocket' && ev.a === 0) || (ev.type === 'cushion' && ev.a === 0)) stop = true
      }
      if (!stop) {
        const c = w.balls[0]!
        if (Math.hypot(c.v.x, c.v.y) > 0.006) lastCueV = { x: c.v.x, y: c.v.y }
      }
      if (stop || look > 0.5 || w.balls.every((b) => b.potted || (b.v.x === 0 && b.v.y === 0 && b.w.x === 0 && b.w.y === 0 && b.w.z === 0 && b.z === 0 && b.vz === 0))) break
    }
  }
  if (Math.hypot(lastCueV.x, lastCueV.y) > 0.006) cueDir = dirOf(lastCueV)
  return { reached, ghost, objDir, cueDir }
}

const CUE = { x: -0.45, y: 0.03 }
const OBJ = { x: 0.2, y: 0 }
const DIR: Vec2 = { x: 1, y: 0 }
const shotOf = (a: number, power: number, b = 0, elev = DEFAULT_ELEV): Shot => ({ dir: DIR, power, a, b, elev })

describe('computeGuideShot: accurate slim guide from the real simulation', () => {
  it('matches the simulated contact and object-ball direction across power and spin', () => {
    for (const pw of [1.2, 2.5, 4, 6, POWER_MAX]) {
      for (const a of [-0.5, -0.2, 0, 0.2, 0.5]) {
        const shot = shotOf(a, pw)
        const g = computeGuideShot({ table, balls: ballsOf(CUE, OBJ) }, table, CUE, shot)
        const real = realShot(CUE, OBJ, shot)
        if (real.reached && real.ghost) {
          expect(g.reached, `a=${a} pw=${pw}`).toBe(true)
          expect(g.ghost).not.toBeNull()
          expect(Math.hypot(g.ghost!.x - real.ghost.x, g.ghost!.y - real.ghost.y), `ghost a=${a} pw=${pw}`).toBeLessThan(0.002)
          if (real.objDir && g.lines.objectDir) {
            const ang = angle(dirOf(g.lines.objectDir), real.objDir)
            expect(ang, `object dir a=${a} pw=${pw}`).toBeLessThan(0.03)
          }
        }
      }
    }
  })

  it('shows forward, stun and draw as different cue-ball directions for a full-ball hit', () => {
    const OBJ2 = { x: 0.2, y: CUE.y }
    for (const pw of [2.5, 5]) {
      const follow = computeGuideShot({ table, balls: ballsOf(CUE, OBJ2) }, table, CUE, shotOf(0, pw, 0.45))
      const draw = computeGuideShot({ table, balls: ballsOf(CUE, OBJ2) }, table, CUE, shotOf(0, pw, -0.45))
      expect(follow.lines.cueAfter).toBeDefined()
      expect(draw.lines.cueAfter).toBeDefined()
      // follow goes with the object ball (x+); draw comes back (x-); stun leaves almost nothing
      const fd = dirOf(follow.lines.cueAfter!)
      const dd = dirOf(draw.lines.cueAfter!)
      expect(fd.x).toBeGreaterThan(0.2)
      expect(dd.x).toBeLessThan(-0.2)
      for (const [name, g, shot] of [['follow', follow, shotOf(0, pw, 0.45)], ['draw', draw, shotOf(0, pw, -0.45)]] as const) {
        const real = realShot(CUE, OBJ2, shot)
        expect(real.cueDir, name).toBeTruthy()
        expect(angle(dirOf(g.lines.cueAfter!), real.cueDir!), `${name} pw=${pw}`).toBeLessThan(0.25)
      }
    }
  })

  it('keeps the ghost and cue line when a very short pull stops before the object ball', () => {
    const g = computeGuideShot({ table, balls: ballsOf(CUE, OBJ) }, table, CUE, shotOf(0, 0.12))
    expect(g.reached).toBe(false)
    expect(g.ghost).not.toBeNull()
    expect(g.lines.cuePath.length).toBe(2)
    expect(g.lines.objectDir).toBeDefined()
    const dist = Math.hypot(g.lines.cuePath[1]!.x - CUE.x, g.lines.cuePath[1]!.y - CUE.y)
    expect(dist).toBeLessThan(Math.hypot(OBJ.x - CUE.x, OBJ.y - CUE.y))
  })

  it('cue line along the cushion passes across the middle pocket instead of being cut off there', () => {
    const hy = table.width / 2
    const cue = { x: -0.4, y: hy - R }
    const g = computeGuideShot({ table, balls: [mkBall(0, cue.x, cue.y)] }, table, cue, shotOf(0, 3))
    const path = g.lines.cuePath
    expect(path.length).toBeGreaterThan(1)
    const end = path[path.length - 1]!
    expect(end.x).toBeGreaterThan(0.2)
    expect(path.every((q) => Math.abs(q.x) > 0.02 || Math.abs(q.y - hy) > 0.02)).toBe(true)
  })

  it('uses real cushion rebound and stays fast enough for live dragging', () => {
    const balls = ballsOf(CUE, { x: 0.2, y: 1.2 }) // object far off the line: first contact is the cushion
    const g = computeGuideShot({ table, balls }, table, CUE, shotOf(0, 3))
    expect(g.reached).toBe(true)
    expect(g.lines.cuePath.length).toBe(3)
    // bounce roughly mirrors the x direction
    const b = dirOf({ x: g.lines.cuePath[2]!.x - g.lines.cuePath[1]!.x, y: g.lines.cuePath[2]!.y - g.lines.cuePath[1]!.y })
    expect(b.x).toBeLessThan(-0.5)
    const t0 = performance.now()
    for (let i = 0; i < 40; i++) computeGuideShot({ table, balls: ballsOf(CUE, OBJ) }, table, CUE, shotOf(i % 5 === 0 ? 0.3 : 0, 2 + i * 0.1, (i % 7) * 0.05 - 0.2))
    const ms = (performance.now() - t0) / 40
    expect(ms).toBeLessThan(12)
  })
})
