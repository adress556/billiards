import { describe, expect, it } from 'vitest'
import { makeTable } from '../../shared/sim/table.ts'
import { CUE, POWER_MAX, SPIN_CALIBRATION, cueLaunchDir, miscueChance, spinEffect, squirtPower, strikeCue } from '../../shared/sim/index.ts'
import type { Shot, World } from '../../shared/sim/index.ts'
import type { Ball } from '../../shared/sim/types.ts'

const pool = makeTable('pool')
const { R, m } = pool
const I = 0.4 * m * R * R
const ball = (id: number, x = 0, y = 0): Ball => ({ id, p: { x, y }, v: { x: 0, y: 0 }, w: { x: 0, y: 0, z: 0 }, z: 0, vz: 0, potted: false })
const lone = (): World => ({ table: pool, balls: [ball(0)] })
const shot = (s: Partial<Shot>): Shot => ({ dir: { x: 1, y: 0 }, power: 4, a: 0, b: 0, elev: 0, ...s })

describe('spinEffect: tip offset and power multiplier', () => {
  it('follows the two linear branches and the power factor (P6d: 0.92→1.13 over the 80 % safe zone, 1.13→1.39 risk, clamp [0.75, 1.50])', () => {
    const half = POWER_MAX / 2
    // safe zone 0..0.48: 0.92 → 1.13; risk band 0.48..0.60: 1.13 → 1.39; times 0.85 + 0.30·(power/POWER_MAX)
    expect(spinEffect(0, half)).toBeCloseTo(0.92 * 1.0, 12)
    expect(spinEffect(0.24, half)).toBeCloseTo(1.025, 12)
    expect(spinEffect(0.48, half)).toBeCloseTo(1.13, 12)
    expect(spinEffect(0.54, half)).toBeCloseTo(1.26, 12)
    expect(spinEffect(0.6, half)).toBeCloseTo(1.39, 12)
    // power factor: soft 0.85, half 1.00, full 1.15; safe-zone curve at 0.30 = 0.92 + 0.21·(0.30/0.48)
    const at30 = 0.92 + (0.21 * 0.3) / 0.48
    expect(spinEffect(0.3, 0)).toBeCloseTo(at30 * 0.85, 12)
    expect(spinEffect(0.3, POWER_MAX)).toBeCloseTo(at30 * 1.15, 12)
    expect(spinEffect(0.3, POWER_MAX * 2)).toBeCloseTo(at30 * 1.15, 12) // clamped
    // the whole multiplier is clamped to [0.75, 1.50]: the rim at full power would be 1.39 × 1.15 = 1.5985
    expect(spinEffect(10, POWER_MAX)).toBeCloseTo(1.5, 12)
    expect(spinEffect(0, 0)).toBeCloseTo(0.92 * 0.85, 12)
    expect(spinEffect(0, 0)).toBeGreaterThanOrEqual(0.75)
    expect(spinEffect(10, POWER_MAX)).toBeLessThanOrEqual(1.5)
    // the AI's ±0.25 offset keeps its P6c multiplier (≈1.0294 at half power): 0.92 + 0.21·(0.25/0.48) = 1.029375
    expect(spinEffect(0.25, half)).toBeCloseTo(1.029375, 12)
    // P6d is still stronger than P6b everywhere (old safe 0.85→1.00, risk 1.00→1.25, clamp [0.7, 1.45])
    const old = (n: number, p: number) => {
      const nn = Math.max(0, n)
      const region = nn <= 0.36 ? 0.85 + 0.15 * (nn / 0.36) : nn < 0.6 ? 1 + 0.25 * ((nn - 0.36) / 0.24) : 1.25
      return Math.min(1.45, Math.max(0.7, region * (0.85 + 0.3 * Math.min(1, Math.max(0, p / POWER_MAX)))))
    }
    for (const n of [0, 0.2, 0.36, 0.45, 0.6]) {
      for (const p of [0, 3, POWER_MAX]) expect(spinEffect(n, p), `n=${n} p=${p}`).toBeGreaterThan(old(n, p) - 1e-12)
    }
    // bad input never throws or turns NaN
    expect(spinEffect(Number.NaN, Number.NaN)).toBeCloseTo(0.92 * 0.85, 12)
    expect(spinEffect(-5, -5)).toBeCloseTo(0.92 * 0.85, 12)
    // a non-finite power counts as no power (centre factor 0.85), like miscueChance
    expect(spinEffect(0.5, Number.POSITIVE_INFINITY)).toBeCloseTo((1.13 + 0.26 * (0.02 / 0.12)) * 0.85, 12)
  })
  it('is monotone non-decreasing in the offset and in the power', () => {
    for (const p of [0, 1, POWER_MAX / 2, POWER_MAX]) {
      let prev = -1
      for (let n = 0; n <= 0.8; n += 0.005) {
        const v = spinEffect(n, p)
        expect(v, `norm ${n} at power ${p}`).toBeGreaterThanOrEqual(prev - 1e-12)
        prev = v
      }
    }
    for (const n of [0, 0.25, 0.5, 0.55, 0.6]) {
      let prev = -1
      for (let p = 0; p <= POWER_MAX; p += 0.2) {
        const v = spinEffect(n, p)
        expect(v, `power ${p} at norm ${n}`).toBeGreaterThanOrEqual(prev - 1e-12)
        prev = v
      }
    }
  })
  it('centre < safe edge < outer risk band at any power', () => {
    for (const p of [0, POWER_MAX / 2, POWER_MAX]) {
      expect(spinEffect(0, p)).toBeLessThan(spinEffect(0.36, p))
      expect(spinEffect(0.36, p)).toBeLessThan(spinEffect(0.6, p))
    }
  })
})

describe('spinEffect in the stroke (strikeCue)', () => {
  const spinAt = (b: number, power: number) => {
    const w = lone()
    strikeCue(w, shot({ power, b, miscue: false }))
    return w.balls[0]!.w.y
  }
  it('the outer risk band gives more spin than the safe edge, and full power more than a soft stroke', () => {
    expect(Math.abs(spinAt(0.55, 4))).toBeGreaterThan(Math.abs(spinAt(0.45, 4)))
    expect(Math.abs(spinAt(0.6, POWER_MAX))).toBeGreaterThan(Math.abs(spinAt(0.5, POWER_MAX)))
    expect(Math.abs(spinAt(0.4, POWER_MAX))).toBeGreaterThan(Math.abs(spinAt(0.4, 1)))
    expect(Math.abs(spinAt(0.2, POWER_MAX))).toBeGreaterThan(Math.abs(spinAt(0.2, 1)))
    // and the exact curve is the one on the ball: w.y = SPIN_CALIBRATION · P/I · b·R · spinEffect(b, power)
    const power = 4
    const b = 0.55
    const invEff = 1 / m + ((b * R) * (b * R)) / I
    const P = ((1 + CUE.eTip) * power) / (1 / CUE.mass + invEff)
    expect(Math.abs(spinAt(b, power))).toBeCloseTo(SPIN_CALIBRATION * (P / I) * b * R * spinEffect(b, power), 9)
  })
  it('spinEffect touches only the spin: linear speed and squirt direction are unchanged, a miscue still clears spin', () => {
    // the rigid-body impulse speed (without any spin multiplier): invEff = 1/m + |r × c|²/I, |r × c|² = R²(a² + b²) at elev 0
    const linear = (a: number, b: number, power: number) => {
      const invEff = 1 / m + (R * R * (a * a + b * b)) / I
      const P = ((1 + CUE.eTip) * power) / (1 / CUE.mass + invEff)
      return P / m
    }
    expect(strikeCue(lone(), shot({ power: 4, b: 0.3, miscue: false })).speed).toBeCloseTo(linear(0, 0.3, 4), 12)
    expect(strikeCue(lone(), shot({ power: 4, a: 0.3, b: 0.2, miscue: false })).speed).toBeCloseTo(linear(0.3, 0.2, 4), 12)
    const w = lone()
    strikeCue(w, shot({ power: 4, a: 0.3, b: 0.2, miscue: false }))
    const v = w.balls[0]!.v
    const dir = cueLaunchDir({ x: 1, y: 0 }, 0.3, 4)
    const len = Math.sqrt(v.x * v.x + v.y * v.y)
    expect(v.x / len).toBeCloseTo(dir.x, 12)
    expect(v.y / len).toBeCloseTo(dir.y, 12)
    const wm = lone()
    strikeCue(wm, shot({ power: 4, b: 0.6, miscue: true }))
    expect(wm.balls[0]!.w).toEqual({ x: 0, y: 0, z: 0 })
  })
  it('miscueChance uses the P6d curve (safe circle 0.48, 50 % power factor at zero power)', () => {
    expect(miscueChance(0.48, POWER_MAX)).toBe(0)
    expect(miscueChance(0.5, POWER_MAX)).toBeCloseTo(0.02, 12)
    expect(miscueChance(0.53, POWER_MAX)).toBeCloseTo(0.08, 12)
    expect(miscueChance(0.55, POWER_MAX)).toBeCloseTo(0.18, 12)
    expect(miscueChance(0.58, POWER_MAX)).toBeCloseTo(0.4, 12)
    expect(miscueChance(0.6, POWER_MAX)).toBeCloseTo(0.6, 12)
    expect(miscueChance(0.55, 0)).toBeCloseTo(0.09, 12)
  })
})

describe('cueLaunchDir: the one squirt source for strikeCue and the aim guide', () => {
  const norm = (x: number, y: number) => {
    const l = Math.sqrt(x * x + y * y)
    return { x: x / l, y: y / l }
  }
  it('is the plain unit direction without side spin', () => {
    const d = norm(3, 4)
    expect(cueLaunchDir(d, 0)).toEqual({ x: d.x, y: d.y })
    expect(cueLaunchDir({ x: 2, y: 0 }, Number.NaN)).toEqual({ x: 1, y: 0 })
    expect(() => cueLaunchDir({ x: 0, y: 0 }, 0.3)).not.toThrow()
    expect(cueLaunchDir({ x: 0, y: 0 }, 0.3)).toEqual({ x: 0, y: 0 })
  })
  it('turns away from the hit side by CUE.squirt·a·powerFactor (a clamped to ±0.6), mirrored for ±a, and strikeCue uses exactly it', () => {
    const d = { x: 1, y: 0 }
    const left = cueLaunchDir(d, 0.5)
    const right = cueLaunchDir(d, -0.5)
    const ang = CUE.squirt * 0.5 // default power = POWER_MAX → power factor 1
    const nl = Math.sqrt(1 + ang * ang)
    expect(left.y).toBeCloseTo(ang / nl, 12) // rgt = (dy, −dx) = (0, −1): sy = 0 − squirt·a·(−1) = +squirt·a, then normalised
    expect(left.x).toBeCloseTo(1 / nl, 12)
    expect(right.y).toBeCloseTo(-left.y, 12)
    expect(left.x).toBeCloseTo(right.x, 12)
    // clamped: a = 0.9 behaves like a = 0.6
    expect(cueLaunchDir(d, 0.9)).toEqual(cueLaunchDir(d, 0.6))
    for (const a of [-0.5, -0.2, 0, 0.2, 0.5]) {
      const w = lone()
      strikeCue(w, shot({ power: 5, a, b: 0.3, miscue: false }))
      const v = w.balls[0]!.v
      const got = norm(v.x, v.y)
      const want = cueLaunchDir({ x: 1, y: 0 }, a, 5)
      expect(got.x).toBeCloseTo(want.x, 12)
      expect(got.y).toBeCloseTo(want.y, 12)
    }
  })
  it('squirt grows with power: 0.25× at zero power, 0.58× at 45 %, 1× at full power (soft strokes deflect far less)', () => {
    const d = { x: 1, y: 0 }
    expect(squirtPower(0)).toBeCloseTo(0.25, 12)
    expect(squirtPower(POWER_MAX)).toBeCloseTo(1, 12)
    expect(squirtPower(0.45 * POWER_MAX)).toBeCloseTo(0.25 + 0.75 * 0.45, 12)
    expect(squirtPower(2 * POWER_MAX)).toBeCloseTo(1, 12) // clamped
    expect(squirtPower(-5)).toBeCloseTo(0.25, 12)
    const off = (p: number) => Math.abs(cueLaunchDir(d, 0.5, p).y)
    expect(off(1.5)).toBeLessThan(off(4))
    expect(off(4)).toBeLessThan(off(6))
    expect(off(6)).toBeLessThanOrEqual(off(POWER_MAX))
    const k15 = CUE.squirt * 0.5 * (0.25 + (0.75 * 1.5) / POWER_MAX)
    expect(off(1.5)).toBeCloseTo(k15 / Math.sqrt(1 + k15 * k15), 12)
    // a = 0 never deflects, at any power
    expect(cueLaunchDir(d, 0, 1.5)).toEqual(d)
  })
})
