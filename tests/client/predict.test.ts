import { describe, expect, it } from 'vitest'
import { cueLaunchDir, makeTable } from '../../shared/sim/index.ts'
import type { Vec2 } from '../../shared/sim/index.ts'
import { BOUNCE_LEN, CUE_AFTER_LEN, GUIDE_LEN_FACTORS, OBJECT_LEN, firstContact, guideLenFactor, guideLines, guideScale } from '../../client/src/aim/predict.ts'

const table = makeTable('pool')
const R = table.R
const ball = (id: number, x: number, y: number, potted = false) => ({ id, p: { x, y }, potted })
const world = (...balls: ReturnType<typeof ball>[]) => ({ balls })
const X: Vec2 = { x: 1, y: 0 }
const len = (v: Vec2) => Math.hypot(v.x, v.y)

describe('firstContact', () => {
  it('a straight hit: the ghost ball is 2R in front of the object ball', () => {
    const c = firstContact(world(ball(0, -0.5, 0), ball(1, 0.2, 0)), table, 0, X)
    expect(c).toMatchObject({ kind: 'ball', id: 1 })
    if (c?.kind !== 'ball') throw new Error()
    expect(c.ghost.x).toBeCloseTo(0.2 - 2 * R, 9)
    expect(c.ghost.y).toBeCloseTo(0, 9)
    expect(c.t).toBeCloseTo(0.7 - 2 * R, 9)
  })

  it('a half-ball hit sends the object ball 30° off the stroke direction', () => {
    const c = firstContact(world(ball(0, -0.5, 0), ball(1, 0.2, R)), table, 0, X)
    if (c?.kind !== 'ball') throw new Error()
    const g = guideLines({ x: -0.5, y: 0 }, c, X)
    const o = g.objectDir!
    expect(len(o)).toBeCloseTo(0.25, 9)
    expect(Math.acos(o.x / len(o)) * (180 / Math.PI)).toBeCloseTo(30, 6)
    expect(o.y).toBeGreaterThan(0) // up, away from the line
    // the cue ball goes the other way, at right angles to the object ball
    const a = g.cueAfter!
    expect(a.x * o.x + a.y * o.y).toBeCloseTo(0, 9)
    expect(a.y).toBeLessThan(0)
  })

  it('a ball whose distance from the line is above 2R is missed (the cushion is hit instead)', () => {
    const c = firstContact(world(ball(0, -0.5, 0), ball(1, 0.2, 2 * R + 0.001)), table, 0, X)
    expect(c?.kind).toBe('cushion')
    const just = firstContact(world(ball(0, -0.5, 0), ball(1, 0.2, 2 * R - 0.001)), table, 0, X)
    expect(just?.kind).toBe('ball')
  })

  it('potted balls and balls behind the cue ball are ignored', () => {
    expect(firstContact(world(ball(0, 0, 0), ball(1, 0.3, 0, true)), table, 0, X)?.kind).toBe('cushion')
    expect(firstContact(world(ball(0, 0, 0), ball(1, -0.3, 0)), table, 0, X)?.kind).toBe('cushion')
  })

  it('a cushion hit mirrors the direction (angle in = angle out)', () => {
    const dir = { x: Math.SQRT1_2, y: Math.SQRT1_2 }
    const from = { x: 0, y: 0 }
    const c = firstContact(world(ball(0, 0, 0)), table, 0, dir)
    if (c?.kind !== 'cushion') throw new Error()
    expect(table.cushions[c.seg]!.kind).toBe('cushion')
    // contact: the cue ball centre stops R from the rail
    expect(c.point.y).toBeCloseTo(table.width / 2, 6)
    const g = guideLines(from, c, dir)
    expect(g.cuePath).toHaveLength(3)
    const [, hit, out] = g.cuePath as [Vec2, Vec2, Vec2]
    expect(hit.y).toBeCloseTo(table.width / 2 - R, 6)
    expect(len({ x: out.x - hit.x, y: out.y - hit.y })).toBeCloseTo(0.4, 9)
    expect((out.x - hit.x) / 0.4).toBeCloseTo(Math.SQRT1_2, 9)
    expect((out.y - hit.y) / 0.4).toBeCloseTo(-Math.SQRT1_2, 9)
  })

  it('the cue ball touching another ball and aimed at it: contact at t = 0', () => {
    const c = firstContact(world(ball(0, 0, 0), ball(1, 2 * R, 0)), table, 0, X)
    expect(c).toMatchObject({ kind: 'ball', id: 1, t: 0 })
    const away = firstContact(world(ball(0, 0, 0), ball(1, 2 * R, 0)), table, 0, { x: -1, y: 0 })
    expect(away?.kind).toBe('cushion')
  })

  it('a pocket jaw is hit like a cushion, and so is a segment endpoint', () => {
    // aim a ball just off the middle pocket's jaw: find a jaw and shoot at its end point from straight above
    const jaw = table.cushions.find((s) => s.kind === 'jaw')!
    const tip = jaw.a
    const from = { x: tip.x + jaw.n.x * 0.3, y: tip.y + jaw.n.y * 0.3 }
    // aim exactly at the end point, along the jaw's normal
    const dir = { x: -jaw.n.x, y: -jaw.n.y }
    const c = firstContact(world(ball(0, from.x, from.y)), table, 0, dir)
    expect(c?.kind).toBe('cushion')
    if (c?.kind !== 'cushion') return
    expect(table.cushions[c.seg]).toBeDefined()
    // the ball centre ends up at distance R from the jaw (line or end point), never inside it
    const g = { x: from.x + dir.x * c.t, y: from.y + dir.y * c.t }
    const d = Math.min(...table.cushions.map((s) => distToSeg(g, s.a, s.b)))
    expect(d).toBeGreaterThan(R - 1e-6)
    expect(d).toBeLessThan(R + 1e-6)
  })

  it('the endpoint case: a shot that grazes only the end of a segment reflects off the radial normal', () => {
    // a synthetic table with one short segment, so only its end can be hit
    const seg = { a: { x: 0, y: 0 }, b: { x: 0, y: 1 }, n: { x: -1, y: 0 }, kind: 'jaw' as const }
    const t2 = { ...table, cushions: [seg] }
    // moving along +y below the segment, at x = 0.5 R: hits the end point (0, 0)
    const c = firstContact(world(ball(0, 0.5 * R, -1)), t2, 0, { x: 0, y: 1 })
    if (c?.kind !== 'cushion') throw new Error('expected a cushion contact')
    expect(c.t).toBeCloseTo(1 - Math.sqrt(R * R - 0.25 * R * R), 9)
    expect(len(c.normal)).toBeCloseTo(1, 9)
    expect(c.normal.x).toBeGreaterThan(0)
    expect(c.normal.y).toBeLessThan(0)
  })

  it('a stroke straight into a full ball: the cue ball stops (no cueAfter)', () => {
    const c = firstContact(world(ball(0, -0.5, 0), ball(1, 0.2, 0)), table, 0, X)
    if (c?.kind !== 'ball') throw new Error()
    const g = guideLines({ x: -0.5, y: 0 }, c, X)
    expect(g.cueAfter).toBeUndefined()
    expect(g.objectDir!.x).toBeCloseTo(0.25, 9)
    expect(g.cuePath).toHaveLength(2)
  })
})

describe('P6 guides: length scales with the table, lines stay on the cloth', () => {
  const snooker = makeTable('snooker')
  it('snooker lines are longer by table.length / 2.54 (≈ 1.405), pool stays as it was', () => {
    const scale = snooker.length / 2.54
    expect(scale).toBeGreaterThan(1.39)
    expect(scale).toBeLessThan(1.42)
    expect(guideScale(table)).toBe(1)
    expect(guideScale(snooker)).toBeCloseTo(scale, 12)
    const c = firstContact(world(ball(0, -0.5, 0), ball(1, 0.2, R)), table, 0, X)
    if (c?.kind !== 'ball') throw new Error()
    // pool: unchanged constants
    const pool = guideLines({ x: -0.5, y: 0 }, c, X, 3, { table, b: 0, power: 1 })
    expect(len(pool.objectDir!)).toBeCloseTo(OBJECT_LEN, 9)
    expect(len(pool.cueAfter!)).toBeCloseTo(CUE_AFTER_LEN, 9)
    // snooker: the same geometry, scaled lengths (no clipping in the middle of the table)
    const sn = guideLines({ x: -0.5, y: 0 }, c, X, 3, { table: snooker, b: 0, power: 1 })
    expect(len(sn.objectDir!)).toBeCloseTo(OBJECT_LEN * scale, 9)
    expect(len(sn.cueAfter!)).toBeCloseTo(CUE_AFTER_LEN * scale, 9)
    // and the bounce line: bounce 0.4 × scale
    const dir = { x: Math.SQRT1_2, y: Math.SQRT1_2 }
    const cc = firstContact(world(ball(0, 0, 0)), table, 0, dir)
    if (cc?.kind !== 'cushion') throw new Error()
    const pb = guideLines({ x: 0, y: 0 }, cc, dir, 3, { table })
    const hit = pb.cuePath[1]!
    const out = pb.cuePath[2]!
    expect(len({ x: out.x - hit.x, y: out.y - hit.y })).toBeCloseTo(BOUNCE_LEN, 9)
    const sb = guideLines({ x: 0, y: 0 }, cc, dir, 3, { table: snooker })
    const shit = sb.cuePath[1]!
    const sout = sb.cuePath[2]!
    expect(len({ x: sout.x - shit.x, y: sout.y - shit.y })).toBeCloseTo(BOUNCE_LEN * guideScale(snooker), 9)
  })
  it('object and cue-ball lines never run through a rail: they are cut at the playable cloth', () => {
    const hx = snooker.length / 2 - snooker.R
    const hy = snooker.width / 2 - snooker.R
    // a slow line with nothing hit stops at the cushion instead of crossing it
    const free = guideLines({ x: hx - 0.05, y: 0 }, null, X, 3, { table: snooker })
    expect(free.cuePath[1]!.x).toBeCloseTo(hx, 9)
    expect(free.cuePath[1]!.y).toBeCloseTo(0, 9)
    const freeUp = guideLines({ x: 0, y: hy - 0.2 }, null, { x: 0.3, y: 1 }, 3, { table: snooker })
    expect(freeUp.cuePath[1]!.y).toBeLessThanOrEqual(hy + 1e-9)
    expect(freeUp.cuePath[1]!.y).toBeCloseTo(hy, 9)
    expect(freeUp.cuePath[1]!.x).toBeLessThanOrEqual(hx + 1e-9)
    // cut at the cushion: Δy = 0.2, Δx = 0.2 × (0.3 / 1)
    expect(freeUp.cuePath[1]!.x).toBeCloseTo(0.06, 9)
    expect(len({ x: freeUp.cuePath[1]!.x, y: freeUp.cuePath[1]!.y - (hy - 0.2) })).toBeCloseTo(0.2 * Math.sqrt(1.09), 9)
    // an object ball right under the top cushion hit upwards: the object line is cut at the cushion
    const cueY = hy - 0.01 - 1.5 * snooker.R
    const cObj = firstContact(world(ball(0, -0.5, cueY), ball(1, 0.2, hy - 0.01)), snooker, 0, X)
    if (cObj?.kind !== 'ball') throw new Error()
    const up = guideLines({ x: -0.5, y: cueY }, cObj, X, 3, { table: snooker })
    const oe = up.objectDir!
    const endY = cObj.ball.y + oe.y
    expect(endY).toBeCloseTo(hy, 9)
    expect(endY).toBeLessThanOrEqual(hy + 1e-9)
    expect(oe.y).toBeGreaterThan(0)
    expect(len(oe)).toBeLessThan(OBJECT_LEN * guideScale(snooker))
    expect(len(oe)).toBeGreaterThan(0)
    // a cushion bounce near a corner stays inside the cloth
    const dir = { x: 0.6, y: 0.8 }
    const start = { x: hx - 0.6, y: hy - 0.4 }
    const cc = firstContact(world(ball(0, start.x, start.y)), snooker, 0, dir)
    if (cc?.kind !== 'cushion') throw new Error()
    const g = guideLines(start, cc, dir, 3, { table: snooker })
    const end = g.cuePath[2]!
    expect(Math.abs(end.x)).toBeLessThanOrEqual(hx + 1e-9)
    expect(Math.abs(end.y)).toBeLessThanOrEqual(hy + 1e-9)
  })
})

describe('P9 guides: side spin bends the launch line, vertical tip offset shapes the cue ball line', () => {
  it('a = ±0.5 shifts the ghost ball left/right exactly as cueLaunchDir does; a = 0 is unchanged', () => {
    const w = world(ball(0, -0.5, 0), ball(1, 0.2, 0))
    const zero = firstContact(w, table, 0, cueLaunchDir(X, 0))
    if (zero?.kind !== 'ball') throw new Error()
    expect(zero.ghost.x).toBeCloseTo(0.2 - 2 * R, 9)
    expect(zero.ghost.y).toBeCloseTo(0, 12)
    for (const a of [0.5, -0.5]) {
      const launch = cueLaunchDir(X, a)
      const c = firstContact(w, table, 0, launch)
      if (c?.kind !== 'ball') throw new Error()
      // the guide's ghost lies on the launch line at the contact distance
      expect(c.ghost.x).toBeCloseTo(-0.5 + launch.x * c.t, 9)
      expect(c.ghost.y).toBeCloseTo(launch.y * c.t, 9)
      expect(Math.sign(c.ghost.y)).toBe(Math.sign(launch.y))
      expect(Math.sign(c.ghost.y)).toBe(a > 0 ? 1 : -1)
      const g = guideLines({ x: -0.5, y: 0 }, c, launch)
      expect(g.cuePath[1]).toEqual(c.ghost)
      expect(g.objectDir).toBeDefined()
    }
    const left = firstContact(w, table, 0, cueLaunchDir(X, 0.5))
    const right = firstContact(w, table, 0, cueLaunchDir(X, -0.5))
    if (left?.kind !== 'ball' || right?.kind !== 'ball') throw new Error()
    // mirrored left/right
    expect(left.ghost.y).toBeCloseTo(-right.ghost.y, 12)
    expect(left.ghost.y).not.toBeCloseTo(0, 6)
    expect(left.ball.x).toBeCloseTo(0.2, 12)
  })
  it('b > 0 (follow) and b < 0 (draw) give different cue-ball lines, growing with |b| and power', () => {
    const c = firstContact(world(ball(0, -0.5, 0), ball(1, 0.2, R)), table, 0, X)
    if (c?.kind !== 'ball') throw new Error()
    const g = (b: number, power: number) => guideLines({ x: -0.5, y: 0 }, c, X, 3, { table, b, power })
    const plus = g(0.5, 0.7)
    const zero = g(0, 0.7)
    const minus = g(-0.5, 0.7)
    for (const x of [plus, zero, minus]) expect(x.objectDir).toBeDefined()
    // the object ball's line is the line of centres: never changed by b
    expect(plus.objectDir!.x).toBeCloseTo(zero.objectDir!.x, 12)
    expect(plus.objectDir!.y).toBeCloseTo(zero.objectDir!.y, 12)
    expect(len(plus.objectDir!)).toBeCloseTo(len(zero.objectDir!), 12)
    // the cue ball's line differs: follow pulls it along the centres, draw the other way
    expect(plus.cueAfter).toBeDefined()
    expect(minus.cueAfter).toBeDefined()
    const nx = c.ball.x - c.ghost.x
    const ny = c.ball.y - c.ghost.y
    const nl = Math.hypot(nx, ny)
    const proj = (v: Vec2) => (v.x * nx + v.y * ny) / nl
    expect(proj(plus.cueAfter!)).toBeGreaterThan(proj(zero.cueAfter!))
    expect(proj(zero.cueAfter!)).toBeGreaterThan(proj(minus.cueAfter!))
    expect(len(plus.cueAfter!)).toBeGreaterThan(len(zero.cueAfter!))
    expect(len(zero.cueAfter!)).toBeGreaterThan(len(minus.cueAfter!))
    // stronger |b| and stronger power bend/lengthen the follow line more
    const weak = g(0.2, 0.7)
    const strong = g(0.5, 0.7)
    expect(proj(strong.cueAfter!) - proj(zero.cueAfter!)).toBeGreaterThan(proj(weak.cueAfter!) - proj(zero.cueAfter!))
    const soft = g(0.5, 0.2)
    const hard = g(0.5, 1)
    expect(proj(hard.cueAfter!)).toBeGreaterThan(proj(soft.cueAfter!))
    expect(len(hard.cueAfter!)).toBeGreaterThan(len(soft.cueAfter!))
    const drawSoft = g(-0.5, 0.2)
    const drawHard = g(-0.5, 1)
    expect(proj(drawHard.cueAfter!)).toBeLessThan(proj(drawSoft.cueAfter!))
    // straight full-ball hit with strong draw: the cue ball comes back (opposite to the stroke)
    const full = firstContact(world(ball(0, -0.5, 0), ball(1, 0.2, 0)), table, 0, X)
    if (full?.kind !== 'ball') throw new Error()
    const back = guideLines({ x: -0.5, y: 0 }, full, X, 3, { table, b: -0.5, power: 1 })
    expect(back.cueAfter).toBeDefined()
    expect(back.cueAfter!.x).toBeLessThan(0)
    const fwd = guideLines({ x: -0.5, y: 0 }, full, X, 3, { table, b: 0.5, power: 1 })
    expect(fwd.cueAfter).toBeDefined()
    expect(fwd.cueAfter!.x).toBeGreaterThan(0)
  })
})

describe('P6b guides: length button (short / standard / long / auto)', () => {
  it('fixed factors 0.6 / 1 / 1.5; auto picks 1.3 / 1.0 / 0.7 by contact distance over the table length', () => {
    expect(GUIDE_LEN_FACTORS).toEqual({ short: 0.6, mid: 1, long: 1.5 })
    expect(guideLenFactor('short', null)).toBe(0.6)
    expect(guideLenFactor('mid', null)).toBe(1)
    expect(guideLenFactor('long', null)).toBe(1.5)
    const c = firstContact(world(ball(0, -0.5, 0), ball(1, 0.2, R)), table, 0, X)
    if (c?.kind !== 'ball') throw new Error()
    const L = table.length
    const at = (t: number) => ({ ...c, t })
    expect(guideLenFactor('auto', at(0.24 * L), table)).toBe(1.3)
    expect(guideLenFactor('auto', at(0.25 * L), table)).toBe(1.0) // band boundary belongs to the middle band
    expect(guideLenFactor('auto', at(0.49 * L), table)).toBe(1.0)
    expect(guideLenFactor('auto', at(0.5 * L), table)).toBe(0.7)
    expect(guideLenFactor('auto', at(0.8 * L), table)).toBe(0.7)
    // no contact / no table / bad length / bad t: standard
    expect(guideLenFactor('auto', null, table)).toBe(1)
    expect(guideLenFactor('auto', at(0.1 * L))).toBe(1)
    expect(guideLenFactor('auto', at(0.1 * L), { length: 0 })).toBe(1)
    expect(guideLenFactor('auto', at(Number.NaN), table)).toBe(1)
    // deterministic
    expect(guideLenFactor('auto', at(0.3 * L), table)).toBe(guideLenFactor('auto', at(0.3 * L), table))
  })
  it('lenFactor multiplies the object line, the cue-ball after line, the cushion bounce and the free line', () => {
    const c = firstContact(world(ball(0, -0.5, 0), ball(1, 0.2, R)), table, 0, X)
    if (c?.kind !== 'ball') throw new Error()
    const g = (lf: number) => guideLines({ x: -0.5, y: 0 }, c, X, 3, { table, b: 0, power: 0.5, lenFactor: lf })
    // half-ball hit at the table centre: nothing is clipped
    const base = g(1)
    expect(len(base.objectDir!)).toBeCloseTo(OBJECT_LEN, 9)
    expect(len(base.cueAfter!)).toBeCloseTo(CUE_AFTER_LEN, 9)
    for (const lf of [0.6, 1.5]) {
      const v = g(lf)
      expect(len(v.objectDir!)).toBeCloseTo(OBJECT_LEN * lf, 9)
      expect(len(v.cueAfter!)).toBeCloseTo(CUE_AFTER_LEN * lf, 9)
    }
    // cushion bounce
    const dir = { x: Math.SQRT1_2, y: Math.SQRT1_2 }
    const cc = firstContact(world(ball(0, 0, 0)), table, 0, dir)
    if (cc?.kind !== 'cushion') throw new Error()
    const bounce = (lf: number) => {
      const p = guideLines({ x: 0, y: 0 }, cc, dir, 3, { table, lenFactor: lf })
      return len({ x: p.cuePath[2]!.x - p.cuePath[1]!.x, y: p.cuePath[2]!.y - p.cuePath[1]!.y })
    }
    expect(bounce(1)).toBeCloseTo(BOUNCE_LEN, 9)
    expect(bounce(0.6)).toBeCloseTo(BOUNCE_LEN * 0.6, 9)
    expect(bounce(1.5)).toBeCloseTo(BOUNCE_LEN * 1.5, 9)
    // free line (nothing hit): far × lenFactor (0.4 m so even the 1.5× line stays on the cloth)
    const free = (lf: number) => guideLines({ x: 0, y: 0 }, null, X, 0.4, { table, lenFactor: lf })
    expect(len(free(1).cuePath[1]!)).toBeCloseTo(0.4, 9)
    expect(len(free(0.6).cuePath[1]!)).toBeCloseTo(0.4 * 0.6, 9)
    expect(len(free(1.5).cuePath[1]!)).toBeCloseTo(0.4 * 1.5, 9)
    // a free line that would cross the rail is still cut at the playable cloth
    expect(len(guideLines({ x: 0, y: 0 }, null, X, 3, { table, lenFactor: 1.5 }).cuePath[1]!)).toBeCloseTo(table.length / 2 - table.R, 9)
    // an invalid factor falls back to 1
    expect(g(Number.NaN)).toEqual(base)
    expect(g(0)).toEqual(base)
    expect(g(-2)).toEqual(base)
  })
  it('snooker: the table scale and lenFactor multiply, and the long line still stays on the cloth', () => {
    const snooker = makeTable('snooker')
    const scale = guideScale(snooker)
    const c = firstContact(world(ball(0, -0.5, 0), ball(1, 0.2, R)), snooker, 0, X)
    if (c?.kind !== 'ball') throw new Error()
    for (const lf of [0.6, 1, 1.5]) {
      const g = guideLines({ x: -0.5, y: 0 }, c, X, 3, { table: snooker, b: 0, power: 1, lenFactor: lf })
      expect(len(g.objectDir!)).toBeCloseTo(OBJECT_LEN * scale * lf, 9)
      expect(len(g.cueAfter!)).toBeCloseTo(CUE_AFTER_LEN * scale * lf, 9)
    }
    const hx = snooker.length / 2 - snooker.R
    const hy = snooker.width / 2 - snooker.R
    const dir = { x: 0.3, y: 1 }
    const near = { x: 0.5, y: hy - 0.05 } // well away from the middle pocket and the corners
    const cc = firstContact(world(ball(0, near.x, near.y)), snooker, 0, dir)
    if (cc?.kind !== 'cushion') throw new Error()
    const g = guideLines(near, cc, dir, 3, { table: snooker, lenFactor: 1.5 })
    for (const p of g.cuePath) {
      expect(Math.abs(p.x)).toBeLessThanOrEqual(hx + 1e-9)
      expect(Math.abs(p.y)).toBeLessThanOrEqual(hy + 1e-9)
    }
  })
})

function distToSeg(p: Vec2, a: Vec2, b: Vec2): number {
  const abx = b.x - a.x
  const aby = b.y - a.y
  const k = Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby) / (abx * abx + aby * aby)))
  return Math.hypot(p.x - (a.x + abx * k), p.y - (a.y + aby * k))
}
