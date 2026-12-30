import { describe, expect, it } from 'vitest'
import { makeTable } from '../../shared/sim/table.ts'
import { clothStep, isAtRest } from '../../shared/sim/cloth.ts'
import type { Ball } from '../../shared/sim/types.ts'

const DT = 1 / 1000
const t = makeTable('pool')
const { R, physics: ph } = t
const ball = (vx: number, vy = 0, w = { x: 0, y: 0, z: 0 }): Ball => ({
  id: 1,
  p: { x: 0, y: 0 },
  v: { x: vx, y: vy },
  w,
  z: 0,
  vz: 0,
  potted: false,
})
const slip = (b: Ball) => Math.hypot(b.v.x - R * b.w.y, b.v.y + R * b.w.x)
/** Steps until slip vanishes; returns elapsed time. */
const untilRolling = (b: Ball): number => {
  let n = 0
  while (slip(b) > 1e-6 && n < 10000) {
    clothStep(b, R, ph, DT)
    n++
  }
  return n * DT
}

describe('cloth', () => {
  it('Gleiten geht bei 5/7 v0 in Rollen über', () => {
    const b = ball(2)
    untilRolling(b)
    expect(slip(b)).toBeLessThan(1e-6) // really rolling, not chattering around zero slip
    expect(Math.abs(Math.hypot(b.v.x, b.v.y) - (5 / 7) * 2)).toBeLessThan(0.005)
  })

  it('Einrasten ins Rollen erzeugt nie Energie (auch wenn μg·dt größer als der Schlupf ist)', () => {
    // Found by the 200-shot test: a nearly still ball with leftover topspin overshot in one
    // step and snapped to rolling from the overshot velocity -> energy rose, endless contact.
    const { m } = t
    const I = 0.4 * m * R * R
    const e = (b: Ball) => 0.5 * m * (b.v.x ** 2 + b.v.y ** 2) + 0.5 * I * (b.w.x ** 2 + b.w.y ** 2 + b.w.z ** 2)
    for (const [vx, vy, wx, wy] of [
      [-3.6773e-5, -3.0526e-5, 0.03648, -0.04395],
      [1e-3, 0, 0, 0],
      [0, 0, 0, 0.05],
      [0.5, 0, 0, -20],
    ] as const) {
      const b = ball(vx, vy, { x: wx, y: wy, z: 0 })
      const before = e(b)
      clothStep(b, R, ph, DT)
      expect(e(b)).toBeLessThanOrEqual(before + 1e-15)
    }
  })

  it('Zeit bis Rollen = 2 v0 /(7 μs g)', () => {
    const b = ball(2)
    const time = untilRolling(b)
    expect(Math.abs(time - (2 * 2) / (7 * ph.muSlide * ph.g))).toBeLessThan(0.002)
  })

  it('Rollstrecke bis Ruhe = v_roll²/(2 μr g)', () => {
    const b = ball(2)
    untilRolling(b)
    const vr = Math.hypot(b.v.x, b.v.y)
    const x0 = b.p.x
    let n = 0
    while (!isAtRest(b, R) && n < 100000) {
      clothStep(b, R, ph, DT)
      n++
    }
    const expected = (vr * vr) / (2 * ph.muRoll * ph.g)
    expect(Math.abs(b.p.x - x0 - expected) / expected).toBeLessThan(0.01)
  })

  it('Rückdrall kehrt die Laufrichtung um', () => {
    const b = ball(1, 0, { x: 0, y: -3 / R, z: 0 })
    untilRolling(b)
    expect(b.v.x).toBeLessThan(0)
  })

  it('Seitendrall klingt ab, ohne die Bahn zu ändern', () => {
    const b = ball(0, 0, { x: 0, y: 0, z: 30 })
    const decay = (5 * ph.muSpin * ph.g) / (2 * R)
    let n = 0
    while (b.w.z > 0 && n < 100000) {
      clothStep(b, R, ph, DT)
      n++
    }
    expect(Math.abs(n * DT - 30 / decay)).toBeLessThan(0.002)
    expect(b.p).toEqual({ x: 0, y: 0 })
  })

  it('Ruhe ist exakt', () => {
    const b = ball(2)
    let n = 0
    while (!isAtRest(b, R) && n < 100000) {
      clothStep(b, R, ph, DT)
      n++
    }
    expect(isAtRest(b, R)).toBe(true)
    expect(b.v).toEqual({ x: 0, y: 0 })
    expect(b.w).toEqual({ x: 0, y: 0, z: 0 })
  })

  it('schräger Start: Übergang ins Rollen bei 5/7 v0 in beiden Komponenten', () => {
    const v0 = 2
    const c = (v0 / Math.sqrt(2))
    const b = ball(c, c)
    untilRolling(b)
    expect(slip(b)).toBeLessThan(1e-6)
    expect(Math.abs(b.v.x - (5 / 7) * c)).toBeLessThan(0.005)
    expect(Math.abs(b.v.y - (5 / 7) * c)).toBeLessThan(0.005)
  })

  it('negativer Seitendrall klingt wie positiver ab', () => {
    const run = (wz: number) => {
      const b = ball(0, 0, { x: 0, y: 0, z: wz })
      let n = 0
      while (b.w.z !== 0 && n < 100000) {
        clothStep(b, R, ph, DT)
        n++
      }
      return n
    }
    const pos = run(30)
    const neg = run(-30)
    expect(neg).toBe(pos)
    const decay = (5 * ph.muSpin * ph.g) / (2 * R)
    expect(Math.abs(neg * DT - 30 / decay)).toBeLessThan(0.002)
  })
})

describe('P6d roll distance at 4 m/s (pure roll, path length until rest)', () => {
  for (const kind of ['pool', 'snooker'] as const) {
    it(`${kind}: 4 m/s pure roll runs ≈ v²/(2·muRoll·g)`, () => {
      const tt = makeTable(kind)
      const phk = tt.physics
      const Rk = tt.R
      const b: Ball = { id: 0, p: { x: 0, y: 0 }, v: { x: 4, y: 0 }, w: { x: 0, y: 4 / Rk, z: 0 }, z: 0, vz: 0, potted: false }
      let d = 0
      let px = b.p.x
      let py = b.p.y
      let n = 0
      while (!isAtRest(b, Rk) && n < 500000) {
        clothStep(b, Rk, phk, DT)
        d += Math.hypot(b.p.x - px, b.p.y - py)
        px = b.p.x
        py = b.p.y
        n++
      }
      const expected = 16 / (2 * phk.muRoll * phk.g)
      expect(Math.abs(d - expected) / expected).toBeLessThan(0.005)
      // pinned P6d values: pool ≈ 67.96 m, snooker ≈ 85.84 m (P6b/P6c: pool 58.25 m, snooker 74.14 m)
      if (kind === 'pool') {
        expect(d).toBeGreaterThan(67.5)
        expect(d).toBeLessThan(68.4)
      } else {
        expect(d).toBeGreaterThan(85.3)
        expect(d).toBeLessThan(86.4)
      }
    })
  }
})
