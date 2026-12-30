import { describe, expect, it } from 'vitest'
import { spinDotPercent, spinFromPointer, spinRisk } from '../../client/src/ui/spin-geometry.ts'
import { SPIN_MAX, SPIN_SAFE_MAX } from '../../client/src/input/aim.ts'

describe('spin disc geometry: the disc radius stands for SPIN_MAX (0.6)', () => {
  const R = 50
  it('the centre maps to no spin and the rim to 0.6 in the pointer direction', () => {
    const c = spinFromPointer(0, 0, R, SPIN_MAX)
    expect(c.a).toBe(0)
    expect(c.b).toBeCloseTo(0, 12)
    const right = spinFromPointer(R, 0, R, SPIN_MAX)
    expect(right.a).toBeCloseTo(0.6, 12)
    expect(right.b).toBeCloseTo(0, 12)
    const up = spinFromPointer(0, -R, R, SPIN_MAX)
    expect(up.a).toBeCloseTo(0, 12)
    expect(up.b).toBeCloseTo(0.6, 12)
    const diag = spinFromPointer(R / 2, R / 2, R, SPIN_MAX)
    expect(diag.a).toBeCloseTo(0.3, 12)
    expect(diag.b).toBeCloseTo(-0.3, 12)
  })
  it('points outside the disc clamp onto the rim (norm 0.6), never beyond', () => {
    for (const [dx, dy] of [[3 * R, 0], [0, 5 * R], [R, R], [-2 * R, -2 * R]] as const) {
      const s = spinFromPointer(dx, dy, R, SPIN_MAX)
      expect(Math.hypot(s.a, s.b)).toBeCloseTo(SPIN_MAX, 9)
    }
  })
  it('the dot sits at 50 % + offset/SPIN_MAX × 50 %, so the rim reaches the disc edge', () => {
    expect(spinDotPercent(0, 0, SPIN_MAX)).toEqual({ left: 50, top: 50 })
    const r = spinDotPercent(SPIN_MAX, 0, SPIN_MAX)
    expect(r.left).toBeCloseTo(100, 9)
    expect(r.top).toBeCloseTo(50, 9)
    const u = spinDotPercent(0, SPIN_MAX, SPIN_MAX)
    expect(u.left).toBeCloseTo(50, 9)
    expect(u.top).toBeCloseTo(0, 9)
    const d = spinDotPercent(0, -SPIN_MAX, SPIN_MAX)
    expect(d.top).toBeCloseTo(100, 9)
    const half = spinDotPercent(0.3, 0, SPIN_MAX)
    expect(half.left).toBeCloseTo(75, 9)
    // an out-of-range value (never produced by the disc) is clamped to the rim, not drawn outside the disc
    expect(spinDotPercent(0.9, 0, SPIN_MAX).left).toBeCloseTo(100, 9)
  })
  it('the safe circle drawn inside the disc is SPIN_SAFE_MAX / SPIN_MAX of its diameter (0.48 / 0.60 = 80 %)', () => {
    expect(SPIN_SAFE_MAX).toBe(0.48)
    expect(SPIN_MAX).toBe(0.6)
    expect((SPIN_SAFE_MAX / SPIN_MAX) * 100).toBeCloseTo(80, 6)
    // the 0.48..0.60 band is the outer 10 % of the radius on every side: visible, hit-able with the dot at 0.48..0.60
    const at = (x: number) => spinDotPercent(x, 0, SPIN_MAX).left
    expect(at(SPIN_SAFE_MAX)).toBeCloseTo(90, 6)
    expect(at(SPIN_MAX) - at(SPIN_SAFE_MAX)).toBeCloseTo(10, 6)
    // the dot may still be dragged onto the rim (0.60)
    expect(spinFromPointer(R, 0, R, SPIN_MAX).a).toBeCloseTo(0.6, 12)
  })
})

describe('spin disc risk (P6d): 0 in the safe circle (80 %), rising continuously to 1 on the rim', () => {
  it('is exactly 0 up to SPIN_SAFE_MAX (0.48), 0.5 at the middle of the risk band and 1 at SPIN_MAX (0.6)', () => {
    for (const n of [0, 0.1, 0.2, 0.48]) expect(spinRisk(n, SPIN_MAX)).toBe(0)
    expect(spinRisk(0.51, SPIN_MAX)).toBeCloseTo(0.25, 12)
    expect(spinRisk(0.54, SPIN_MAX)).toBeCloseTo(0.5, 12)
    expect(spinRisk(0.57, SPIN_MAX)).toBeCloseTo(0.75, 12)
    expect(spinRisk(0.6, SPIN_MAX)).toBe(1)
    // clamped beyond the rim / below zero / bad input
    expect(spinRisk(0.9, SPIN_MAX)).toBe(1)
    expect(spinRisk(-0.3, SPIN_MAX)).toBe(0)
    expect(spinRisk(Number.NaN, SPIN_MAX)).toBe(0)
    expect(spinRisk(Number.POSITIVE_INFINITY, SPIN_MAX)).toBe(0) // bad input never raises a warning
    expect(spinRisk(0.5, 0.36)).toBe(0) // degenerate disc (safe > max): no risk band
  })
  it('is monotone non-decreasing and continuous in norm (no jump at the safe edge)', () => {
    let prev = 0
    for (let n = 0; n <= 0.7; n += 0.001) {
      const r = spinRisk(n, SPIN_MAX)
      expect(r).toBeGreaterThanOrEqual(prev - 1e-12)
      expect(r - prev).toBeLessThan(0.01) // at most 1/0.12 per 0.001 ≈ 0.00834
      prev = r
    }
    expect(spinRisk(SPIN_SAFE_MAX + 1e-9, SPIN_MAX)).toBeLessThan(1e-6)
    expect(spinRisk(SPIN_SAFE_MAX + 1e-12, SPIN_MAX)).toBeLessThan(1e-9)
    // deterministic
    expect(spinRisk(0.54, SPIN_MAX)).toBe(spinRisk(0.54, SPIN_MAX))
  })
})
