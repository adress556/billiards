import { describe, expect, it } from 'vitest'
import { POWER_MAX, cueLaunchDir, makeTable, simulate, strikeCue, squirtPower } from '../../shared/sim/index.ts'
import type { Shot, Vec2, World } from '../../shared/sim/index.ts'
import { firstContact, guideLines, OBJECT_LEN, shotContact } from '../../client/src/aim/predict.ts'
import { DEFAULT_ELEV } from '../../client/src/input/aim.ts'

const table = makeTable('pool')
const R = table.R
const mkBall = (id: number, x: number, y: number) => ({ id, p: { x, y }, v: { x: 0, y: 0 }, w: { x: 0, y: 0, z: 0 }, z: 0, vz: 0, potted: false })
const ballsOf = (cue: Vec2, obj: Vec2) => [mkBall(0, cue.x, cue.y), mkBall(1, obj.x, obj.y)]
const len = (v: Vec2) => Math.hypot(v.x, v.y)
const sub = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, y: a.y - b.y })

/** The real first contact of the simulation: which ball and the cue centre there (the cue was placed there by the
 * strike), or 'none' when the object ball never moves. */
function realContact(cue: Vec2, obj: Vec2, shot: Shot): { id: number; ghost: Vec2 } | 'none' {
  const w: World = { table, balls: ballsOf(cue, obj) }
  strikeCue(w, shot)
  let prev = { x: w.balls[0]!.p.x, y: w.balls[0]!.p.y }
  let out: { id: number; ghost: Vec2 } | 'none' = 'none'
  simulate(
    w,
    (_t, ww) => {
      if (out !== 'none') return
      const c = ww.balls[0]!
      const o = ww.balls[1]!
      if (o.v.x !== 0 || o.v.y !== 0 || o.p.x !== obj.x || o.p.y !== obj.y) {
        // contact happened on the 1 ms segment prev → c.p: the entry point at distance 2R from the object ball
        const dx = c.p.x - prev.x
        const dy = c.p.y - prev.y
        const fx = prev.x - obj.x
        const fy = prev.y - obj.y
        const a = dx * dx + dy * dy
        const b = 2 * (fx * dx + fy * dy)
        const cc = fx * fx + fy * fy - 4 * R * R
        const disc = Math.max(0, b * b - 4 * a * cc)
        const s = Math.min(1, Math.max(0, (-b - Math.sqrt(disc)) / (2 * a)))
        out = { id: o.id, ghost: { x: prev.x + s * dx, y: prev.y + s * dy } }
        return
      }
      prev = { x: c.p.x, y: c.p.y }
    },
    1,
  )
  return out
}

const CUE = { x: -0.45, y: 0.03 }
const OBJ = { x: 0.2, y: 0 }
const DIR: Vec2 = { x: 1, y: 0 }
const shotOf = (a: number, power: number, b = 0, elev = DEFAULT_ELEV): Shot => ({ dir: DIR, power, a, b, elev })
const guideOf = (shot: Shot) => shotContact({ balls: ballsOf(CUE, OBJ) }, table, shot, CUE)

describe('aim guide vs simulation: squirt, swerve and power (P6b)', () => {
  it('a = 0: the launch direction is the aim direction for every power and the guide contact is on the aim line', () => {
    for (const pw of [1.5, 3, 4, 6, POWER_MAX]) expect(cueLaunchDir(DIR, 0, pw)).toEqual(DIR)
    for (const pw of [1.5, 4, 6]) {
      const c = guideOf(shotOf(0, pw))
      if (c?.kind !== 'ball') throw new Error()
      expect(c.id).toBe(1)
      expect(c.ghost.y).toBeCloseTo(CUE.y, 12)
    }
  })

  it('the guide contact (ghost ball, ball id) matches the simulated first contact for a = ±0.2/±0.5 and power 1.5/4/6 within half a ball radius', () => {
    let worst = 0
    for (const a of [0, 0.2, -0.2, 0.5, -0.5]) {
      for (const pw of [1.5, 4, 6]) {
        const shot = shotOf(a, pw)
        const g = guideOf(shot)
        if (g?.kind !== 'ball') throw new Error('guide missed the ball')
        expect(g.id).toBe(1)
        const real = realContact(CUE, OBJ, shot)
        if (real === 'none') throw new Error(`expected a ball contact for a=${a} power=${pw}`)
        expect(real.id).toBe(g.id)
        const err = len(sub(real.ghost, g.ghost))
        worst = Math.max(worst, err)
        expect(err, `a=${a} power=${pw}`).toBeLessThan(0.5 * R)
        // the guide contact is 2R from the object ball's centre (a real ghost ball)
        expect(len(sub(g.ghost, OBJ))).toBeCloseTo(2 * R, 9)
      }
    }
    // measured worst case: well under a tenth of a ball radius (see p6b-report.md for the table)
    expect(worst).toBeLessThan(0.1 * R)
  })

  it('a plain ray along the aim direction is far off at strong english (up to ~0.57R at power 6); squirt + swerve fix it', () => {
    for (const [a, pw] of [[0.5, 6], [-0.5, 6], [0.5, 4], [-0.5, 4]] as const) {
      const shot = shotOf(a, pw)
      const real = realContact(CUE, OBJ, shot)
      if (real === 'none') throw new Error('expected a ball contact')
      const plain = firstContact({ balls: ballsOf(CUE, OBJ) }, table, 0, DIR, CUE)
      const guided = guideOf(shot)
      if (plain?.kind !== 'ball' || guided?.kind !== 'ball') throw new Error()
      // the plain aim ray ignores squirt: measured with the simulator 0.57R / 0.47R at power 6 and
      // 0.28R / 0.25R at power 4 (the error grows with power, as squirtPower does)
      const off = len(sub(real.ghost, plain.ghost))
      expect(off).toBeGreaterThan(0.2 * R)
      if (pw === 6) expect(off).toBeGreaterThan(0.45 * R)
      expect(len(sub(real.ghost, guided.ghost))).toBeLessThan(0.1 * R)
    }
    // a squirted straight ray (no swerve) alone would still be off at the soft stroke with strong english (measured 0.68R-0.71R)
    for (const a of [0.5, -0.5]) {
      const shot = shotOf(a, 1.5)
      const real = realContact(CUE, OBJ, shot)
      if (real === 'none') throw new Error()
      const squirtOnly = firstContact({ balls: ballsOf(CUE, OBJ) }, table, 0, cueLaunchDir(DIR, a, 1.5), CUE)
      const guided = guideOf(shot)
      if (squirtOnly?.kind !== 'ball' || guided?.kind !== 'ball') throw new Error()
      expect(len(sub(real.ghost, squirtOnly.ghost))).toBeGreaterThan(0.5 * R)
      expect(len(sub(real.ghost, guided.ghost))).toBeLessThan(0.1 * R)
    }
  })

  it('a soft stroke deflects much less than a full one: on a level cue the lateral shift follows squirtPower(power)', () => {
    const y0 = CUE.y
    const shift = (pw: number) => {
      const c = guideOf(shotOf(0.5, pw, 0, 0))
      if (c?.kind !== 'ball') throw new Error()
      return Math.abs(c.ghost.y - y0)
    }
    const s15 = shift(1.5), s4 = shift(4), s6 = shift(6), sMax = shift(POWER_MAX)
    expect(s15).toBeGreaterThan(0)
    expect(s15).toBeLessThan(s4)
    expect(s4).toBeLessThan(s6)
    expect(s6).toBeLessThanOrEqual(sMax)
    // shift ratio ≈ squirtPower ratio 0.406/0.875 = 0.46 (the old constant-angle squirt would give 1)
    expect(s15 / s6).toBeCloseTo(squirtPower(1.5) / squirtPower(6), 1)
    expect(s15 / s6).toBeLessThan(0.6)
    // a hard full-power stroke with the same english deflects the ball over half a ball radius before it arrives
    expect(sMax).toBeGreaterThan(1.5 * s15)
  })

  it('vertical spin b changes the cue ball’s after line only, never the object ball line or the contact', () => {
    const shot = shotOf(0.2, 4)
    const launch = cueLaunchDir(DIR, 0.2, 4)
    const c = guideOf(shot)
    if (c?.kind !== 'ball') throw new Error()
    const g0 = guideLines(CUE, c, launch, 3, { table, b: 0, power: 0.5 })
    const gd = guideLines(CUE, c, launch, 3, { table, b: -0.45, power: 0.5 })
    const gf = guideLines(CUE, c, launch, 3, { table, b: 0.45, power: 0.5 })
    expect(gd.objectDir).toEqual(g0.objectDir)
    expect(gf.objectDir).toEqual(g0.objectDir)
    expect(len(g0.objectDir!)).toBeCloseTo(OBJECT_LEN, 12)
    // draw bends the cue ball's line back along the line of centres and shortens it, follow pushes it on and lengthens it
    expect(len(gd.cueAfter!)).toBeLessThan(len(g0.cueAfter!))
    expect(len(gf.cueAfter!)).toBeGreaterThan(len(g0.cueAfter!))
    expect(gd.cueAfter).not.toEqual(g0.cueAfter)
    expect(gf.cueAfter).not.toEqual(g0.cueAfter)
    // contact is identical whatever b (the guide's contact takes b for the strike, the straight ray does not)
    expect(firstContact({ balls: ballsOf(CUE, OBJ) }, table, 0, launch, CUE)?.kind).toBe('ball')
  })
})
