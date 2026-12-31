import { describe, expect, it } from 'vitest'
import { ELEV_MAX, ELEV_MAX_DEG, clampSpin, cueClears, minElevation, railWidth, SPIN_MAX } from '../../shared/game/index.ts'
import * as clientAim from '../../client/src/input/aim.ts'
import { tableDims } from '../../client/src/render/table-geom.ts'
import { makeTable, type World } from '../../shared/sim/index.ts'
import type { Vec2 } from '../../shared/sim/index.ts'

describe('cue reach (shared/game/cue-reach.ts)', () => {
  it('ELEV_MAX is the literal sin(71°)', () => {
    expect(ELEV_MAX_DEG).toBe(71)
    expect(Math.abs(ELEV_MAX - Math.sin((71 * Math.PI) / 180))).toBeLessThan(1e-15)
  })
  it('the rail width agrees with the client table geometry on both tables', () => {
    for (const kind of ['pool', 'snooker'] as const) {
      const t = makeTable(kind)
      expect(railWidth(t), kind).toBe(tableDims(t).rail)
    }
  })
  it('the client re-exports the shared functions and constants (one implementation)', () => {
    expect(clientAim.minElevation).toBe(minElevation)
    expect(clientAim.cueClears).toBe(cueClears)
    expect(clientAim.clampSpin).toBe(clampSpin)
    expect(clientAim.ELEV_MAX).toBe(ELEV_MAX)
    expect(clientAim.SPIN_MAX).toBe(SPIN_MAX)
  })
  it('clampSpin keeps offsets on the disc and points outside on its rim', () => {
    expect(clampSpin(0.3, -0.2)).toEqual({ a: 0.3, b: -0.2 })
    const c = clampSpin(3, 4)
    expect(c.a).toBeCloseTo(0.36, 15)
    expect(c.b).toBeCloseTo(0.48, 15)
  })
  it('a cue ball in a corner pocket mouth can be played out across the table', () => {
    const t = makeTable('pool')
    const hx = t.length / 2
    const hy = t.width / 2
    const cue = { x: hx - 0.04, y: -(hy - 0.04) }
    const dir: Vec2 = { x: -1, y: 1 }
    const world = { table: t, balls: [{ id: 0, p: cue, z: 0, potted: false }] } as unknown as World
    expect(cueClears(world, 0, dir, 0)).toBe(true)
    expect(minElevation(world, 0, dir)).toBeLessThan(ELEV_MAX)
  })
  it('a cue ball in a middle pocket mouth can be played down the table', () => {
    const t = makeTable('pool')
    const hy = t.width / 2
    const cue = { x: 0.01, y: hy - 0.04 }
    const dir: Vec2 = { x: 0, y: -1 }
    const world = { table: t, balls: [{ id: 0, p: cue, z: 0, potted: false }] } as unknown as World
    expect(cueClears(world, 0, dir, 0)).toBe(true)
    expect(minElevation(world, 0, dir)).toBeLessThan(ELEV_MAX)
  })
})
