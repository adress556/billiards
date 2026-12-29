import { describe, expect, it } from 'vitest'
import { spinDotPercent, spinFromPointer } from '../../client/src/ui/spin-geometry.ts'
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
  it('the safe circle drawn inside the disc is SPIN_SAFE_MAX / SPIN_MAX of its diameter (0.36 / 0.60 = 60 %)', () => {
    expect(SPIN_SAFE_MAX).toBe(0.36)
    expect(SPIN_MAX).toBe(0.6)
    expect((SPIN_SAFE_MAX / SPIN_MAX) * 100).toBeCloseTo(60, 6)
    // the 0.36..0.60 band is the outer 20 % of the radius on every side: visible, hit-able with the dot at 0.36..0.60
    const at = (x: number) => spinDotPercent(x, 0, SPIN_MAX).left
    expect(at(SPIN_SAFE_MAX)).toBeCloseTo(80, 6)
    expect(at(SPIN_MAX) - at(SPIN_SAFE_MAX)).toBeCloseTo(20, 6)
    // the dot may still be dragged onto the rim (0.60)
    expect(spinFromPointer(R, 0, R, SPIN_MAX).a).toBeCloseTo(0.6, 12)
  })
})
