import { describe, expect, it } from 'vitest'
import { makeTable } from '../../shared/sim/table.ts'
import { CUE, POWER_MAX, SPIN_CALIBRATION, miscueChance, spinEffect, strikeCue } from '../../shared/sim/index.ts'
import type { Shot, World } from '../../shared/sim/index.ts'
import type { Ball } from '../../shared/sim/types.ts'
import { miscueRollFor, rollMiscue } from '../../shared/game/index.ts'

const pool = makeTable('pool')
const { R, m } = pool
const I = 0.4 * m * R * R

const ball = (id: number, x = 0, y = 0): Ball => ({ id, p: { x, y }, v: { x: 0, y: 0 }, w: { x: 0, y: 0, z: 0 }, z: 0, vz: 0, potted: false })
const lone = (): World => ({ table: pool, balls: [ball(0)] })
const shot = (s: Partial<Shot>): Shot => ({ dir: { x: 1, y: 0 }, power: 4, a: 0, b: 0, elev: 0, ...s })

describe('miscueChance: probability curve', () => {
  it('is 0 up to the safe radius 0.48 (80 % of the rim) and spans the documented points at full power', () => {
    for (const n of [0, 0.2, 0.3, 0.48]) expect(miscueChance(n, POWER_MAX)).toBe(0)
    expect(miscueChance(0.49, POWER_MAX)).toBeCloseTo(0.01, 12)
    expect(miscueChance(0.50, POWER_MAX)).toBeCloseTo(0.02, 12)
    expect(miscueChance(0.53, POWER_MAX)).toBeCloseTo(0.08, 12)
    expect(miscueChance(0.55, POWER_MAX)).toBeCloseTo(0.18, 12)
    expect(miscueChance(0.58, POWER_MAX)).toBeCloseTo(0.40, 12)
    expect(miscueChance(0.60, POWER_MAX)).toBeCloseTo(0.60, 12)
  })
  it('is monotone non-decreasing in norm and in power, and the power factor lies in 0.5–1.0', () => {
    let prev = -1
    for (let n = 0; n <= 0.85; n += 0.005) {
      const c = miscueChance(n, POWER_MAX)
      expect(c).toBeGreaterThanOrEqual(prev - 1e-12)
      prev = c
    }
    for (const n of [0.5, 0.53, 0.55, 0.58, 0.6]) {
      let last = -1
      for (let p = 0; p <= POWER_MAX; p += 0.2) {
        const c = miscueChance(n, p)
        expect(c).toBeGreaterThanOrEqual(last - 1e-12)
        last = c
      }
      // soft strokes are half as likely as full-power ones at the same offset
      expect(miscueChance(n, 0)).toBeCloseTo(0.5 * miscueChance(n, POWER_MAX), 12)
    }
    expect(miscueChance(0.55, -1)).toBeCloseTo(0.5 * 0.18, 12)
    expect(miscueChance(0.55, 100)).toBeCloseTo(0.18, 12)
    // soft strokes stay on the same half-chance factor: 0.60 at 0 power is 0.30
    expect(miscueChance(0.6, 0)).toBeCloseTo(0.30, 12)
  })
  it('no miscue inside the safe radius (≤ 0.48) even with the lowest roll; a roll under the chance miscues in the risk band', () => {
    expect(strikeCue(lone(), shot({ a: 0.48, b: 0, miscueRoll: 0, power: POWER_MAX })).miscue).toBe(false)
    expect(strikeCue(lone(), shot({ a: 0.46, b: 0, miscueRoll: 0, power: POWER_MAX })).miscue).toBe(false)
    expect(strikeCue(lone(), shot({ a: 0.3, b: 0.3, miscueRoll: 0, power: POWER_MAX })).miscue).toBe(false) // norm ≈ 0.424 ≤ 0.48
    expect(strikeCue(lone(), shot({ a: 0.33, b: 0.34, miscueRoll: 0, power: POWER_MAX })).miscue).toBe(false) // norm ≈ 0.474 ≤ 0.48
    // 0.55 at full power: 18 % chance → roll 0.01 miscues, roll 0.5 does not
    expect(strikeCue(lone(), shot({ a: 0.55, b: 0, miscueRoll: 0.01, power: POWER_MAX })).miscue).toBe(true)
    expect(strikeCue(lone(), shot({ a: 0.55, b: 0, miscueRoll: 0.5, power: POWER_MAX })).miscue).toBe(false)
    // a stroke inside the safe circle never miscues, even with roll 0 at full power
    expect(strikeCue(lone(), shot({ a: 0.4, b: 0.1, miscueRoll: 0, power: POWER_MAX })).miscue).toBe(false) // norm ≈ 0.412
  })
})

describe('miscueChance: deterministic roll and simulation', () => {
  it('miscueRollFor is a pure fixed-seed roll in [0, 1)', () => {
    for (const [seed, no, seat] of [[1, 0, 0], [1, 1, 0], [42, 7, 1], [0xdeadbeef, 99, 0]] as const) {
      const r = miscueRollFor(seed, no, seat)
      expect(r).toBeGreaterThanOrEqual(0)
      expect(r).toBeLessThan(1)
      expect(miscueRollFor(seed, no, seat)).toBe(r) // repeatable (worker / replay / re-simulation)
    }
    const a = miscueRollFor(1, 0, 0)
    const rolls = [miscueRollFor(1, 1, 0), miscueRollFor(2, 0, 0), miscueRollFor(1, 0, 1)]
    expect(rolls.some((r) => r !== a)).toBe(true)
  })
  it('rollMiscue is deterministic and matches the chance threshold', () => {
    for (let i = 0; i < 50; i++) {
      const a = 0.3 + (i % 7) * 0.05
      const b = 0.1
      const first = rollMiscue(7, i, i % 2, a, b, 5)
      expect(rollMiscue(7, i, i % 2, a, b, 5)).toEqual(first)
      expect(first.miscue).toBe(first.roll < miscueChance(Math.hypot(a, b), 5))
    }
  })
  it('zero risk at the centre and inside 0.48, high risk at the 0.60 edge (statistical)', () => {
    let safe = 0
    for (let i = 0; i < 200; i++) if (rollMiscue(3, i, 0, 0.25, 0.25, POWER_MAX).miscue) safe++
    expect(safe).toBe(0) // norm ≈ 0.354 < 0.48
    let edge48 = 0
    for (let i = 0; i < 200; i++) if (rollMiscue(3, i, 0, 0.48, 0, POWER_MAX).miscue) edge48++
    expect(edge48).toBe(0)
    let edge = 0
    for (let i = 0; i < 2000; i++) if (rollMiscue(3, i, 0, 0.6, 0, POWER_MAX).miscue) edge++
    expect(edge / 2000).toBeGreaterThan(0.5)
    expect(edge / 2000).toBeLessThan(0.7)
  })
  it('miscue clears spin and keeps 0.3 × speed; a safe edge stroke keeps its spin', () => {
    const base = shot({ power: 5, a: 0.3, b: 0, miscue: false })
    const ref = strikeCue(lone(), base).speed
    const wm = lone()
    const rm = strikeCue(wm, shot({ ...base, miscue: true }))
    expect(rm.miscue).toBe(true)
    expect(rm.speed).toBeCloseTo(CUE.miscueKeep * ref, 9)
    expect(wm.balls[0]!.w).toEqual({ x: 0, y: 0, z: 0 })
    const ws = lone()
    const rs = strikeCue(ws, base)
    expect(rs.miscue).toBe(false)
    expect(Math.abs(ws.balls[0]!.w.z)).toBeGreaterThan(0)
    // miscueRoll path at 0.55 (18 % at full power): low roll miscues and clears spin, high roll does not
    const hi = lone()
    expect(strikeCue(hi, shot({ power: POWER_MAX, a: 0.55, b: 0, miscueRoll: 0.01 })).miscue).toBe(true)
    expect(hi.balls[0]!.w).toEqual({ x: 0, y: 0, z: 0 })
    const lo = lone()
    expect(strikeCue(lo, shot({ power: POWER_MAX, a: 0.55, b: 0, miscueRoll: 0.99 })).miscue).toBe(false)
    expect(lo.balls[0]!.w.z).toBeGreaterThan(0)
  })
  it('legacy strokes without miscue fields keep the old deterministic rule (norm > CUE.miscue)', () => {
    expect(strikeCue(lone(), shot({ a: 0.5, b: 0.2 })).miscue).toBe(false) // 0.538 < 0.55
    expect(strikeCue(lone(), shot({ a: 0.5, b: 0.4 })).miscue).toBe(true) // 0.64 > 0.55
    expect(strikeCue(lone(), shot({ a: 0.54, b: 0 })).miscue).toBe(false)
  })
})

describe('spin calibration', () => {
  it('scales the angular velocity by 0.71 (about 29 % softer) with unchanged linear speed', () => {
    expect(SPIN_CALIBRATION).toBeGreaterThanOrEqual(0.7)
    expect(SPIN_CALIBRATION).toBeLessThanOrEqual(0.8)
    const c = lone()
    const rc = strikeCue(c, shot({ power: 4 }))
    const expected = ((1 + CUE.eTip) * 4) / (1 / CUE.mass + 1 / m) / m
    expect(rc.speed).toBeCloseTo(expected, 9)
    // b = 0.3, elev 0, a = 0: r × c = (0, b·R, 0), so w.y = SPIN_CALIBRATION · P/I · b·R · spinEffect(0.3, 4)
    const w = lone()
    strikeCue(w, shot({ power: 4, b: 0.3, miscue: false }))
    const invEff = 1 / m + ((0.3 * R) * (0.3 * R)) / I
    const P = ((1 + CUE.eTip) * 4) / (1 / CUE.mass + invEff)
    expect(w.balls[0]!.w.y).toBeCloseTo(SPIN_CALIBRATION * (P / I) * 0.3 * R * spinEffect(0.3, 4), 9)
    expect(Math.abs(w.balls[0]!.w.y)).toBeLessThan((P / I) * 0.3 * R) // softer than the raw impulse
  })
  it('mid-low offsets give moderate spin; the safe edge (0.48) gives more than the middle of the safe zone', () => {
    const spinAt = (b: number) => {
      const w = lone()
      strikeCue(w, shot({ power: 4, b, miscue: false }))
      return w.balls[0]!.w.y
    }
    const low = spinAt(0.25)
    const mid = spinAt(0.35)
    expect(low).toBeGreaterThan(0)
    expect(mid).toBeGreaterThan(low)
    const safeEdge = spinAt(0.48)
    expect(Math.abs(safeEdge)).toBeGreaterThan(Math.abs(mid))
  })
})
