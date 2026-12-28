import { describe, expect, it } from 'vitest'
import { CANCEL_PULL, PULL_MAX, PullGesture, pullOf, tapGuard } from '../../client/src/input/aim.ts'
import { PULL_FULL_FRACTION, PULL_FULL_MAX, PULL_FULL_MIN, pullAxisFor, pullFullPx, pullPxPerM } from '../../client/src/input/pull-axis.ts'

/** A drag of `px` pixels along a unit screen direction. */
const drag = (px: number, back = { x: 0, y: 1 }) => ({ x: back.x * px, y: back.y * px })

describe('pull axis: fixed screen mapping', () => {
  it('a full pull is short side × 0.50, clamped to 160–340 px', () => {
    expect(PULL_FULL_FRACTION).toBe(0.5)
    expect(PULL_FULL_MIN).toBe(160)
    expect(PULL_FULL_MAX).toBe(340)
    expect(pullFullPx(390, 844)).toBeCloseTo(390 * 0.5, 9) // portrait phone: 195 px
    expect(pullFullPx(844, 390)).toBeCloseTo(390 * 0.5, 9) // landscape phone: same short side
    expect(pullFullPx(280, 500)).toBe(PULL_FULL_MIN) // small phone clamps up to 160
    expect(pullFullPx(1920, 1080)).toBe(PULL_FULL_MAX) // desktop clamps down to 340
    expect(pullFullPx(NaN, 500)).toBe(PULL_FULL_MIN)
  })
  it('the same screen drag gives the same pull in every camera (mapping depends only on the view size)', () => {
    // the camera changes the projected cue direction and length, not the size-only mapping
    const a = pullAxisFor({ x: 0, y: 14 }, 390, 844) // steep camera: short projection of the butt
    const b = pullAxisFor({ x: 12, y: 140 }, 390, 844) // flat camera: long projection
    expect(a.pxPerM).toBe(b.pxPerM)
    expect(a.pxPerM).toBeCloseTo(pullFullPx(390, 844) / PULL_MAX, 12)
    const pa = pullOf(drag(100, a.back), a.back, a.pxPerM)
    const pb = pullOf(drag(100, b.back), b.back, b.pxPerM)
    expect(pa).toBeCloseTo(pb, 12)
    // another viewport with the same short side (rotated) gives the same pull for the same drag
    const c = pullAxisFor({ x: 1, y: 0 }, 844, 390)
    expect(pullOf(drag(100, c.back), c.back, c.pxPerM)).toBeCloseTo(pa, 12)
  })
  it('dragging a full pull distance reaches PULL_MAX and more clamps to it; the pull grows monotonically', () => {
    const { back, pxPerM } = pullAxisFor({ x: 0, y: 1 }, 390, 844)
    const full = pullFullPx(390, 844)
    expect(pullOf(drag(full), back, pxPerM)).toBeCloseTo(PULL_MAX, 12)
    expect(pullOf(drag(full * 3), back, pxPerM)).toBe(PULL_MAX)
    let last = -1
    for (let px = 0; px <= full; px += 4) {
      const p = pullOf(drag(px), back, pxPerM)
      expect(p).toBeGreaterThanOrEqual(last)
      last = p
    }
    // a forward drag or sideways motion is no pull
    expect(pullOf(drag(-80), back, pxPerM)).toBe(0)
    expect(pullOf({ x: 100, y: 0 }, back, pxPerM)).toBe(0)
  })
  it('degenerate projection falls back to a downward axis with the same mapping', () => {
    const a = pullAxisFor({ x: 0, y: 0.4 }, 390, 844)
    expect(a.back).toEqual({ x: 0, y: 1 })
    expect(a.pxPerM).toBeCloseTo(pullFullPx(390, 844) / PULL_MAX, 12)
    expect(pullAxisFor(null, 390, 844).back).toEqual({ x: 0, y: 1 })
  })
  it('the direction is the screen-space backward cue axis', () => {
    const a = pullAxisFor({ x: 3, y: 4 }, 390, 844)
    expect(a.back.x).toBeCloseTo(0.6, 12)
    expect(a.back.y).toBeCloseTo(0.8, 12)
  })
  it('keeps the 10 px tap guard and the soft-stroke threshold', () => {
    const pxPerM = pullPxPerM(390, 844)
    const guard = tapGuard(pxPerM)
    expect(guard).toBeCloseTo(10 / pxPerM, 12)
    expect(guard).toBeGreaterThan(CANCEL_PULL)
    const tap = new PullGesture(guard)
    tap.move(pullOf(drag(6), { x: 0, y: 1 }, pxPerM))
    expect(tap.release()).toBeNull() // a 6 px drift of a tap is no stroke
    const pull = new PullGesture(guard)
    pull.move(pullOf(drag(60), { x: 0, y: 1 }, pxPerM))
    expect(pull.release()).toBeCloseTo(60 / pxPerM, 12)
    // a soft stroke at the guard is well below mid power
    const soft = new PullGesture(guard)
    soft.move(guard)
    expect(soft.release()).toBeCloseTo(guard, 12)
    expect(guard / PULL_MAX).toBeLessThan(0.1)
  })
})
