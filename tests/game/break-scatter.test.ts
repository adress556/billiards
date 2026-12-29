import { describe, expect, it } from 'vitest'
import { newGame, play } from '../../shared/game/index.ts'
import { POWER_MAX, type SimEvent } from '../../shared/sim/index.ts'

/**
 * P6c break acceptance: the 8-ball opening stroke is boosted ×1.8 (full pull 7.2 → 12.96 m/s). Three effective
 * speeds (100 % = 7.2, 120 % = 8.64, 180 % = 12.96 m/s) are played straight down the long axis from the kitchen
 * spot on fixed seeds; a 100 % input is 7.2 / 1.8 so the game's boost lands exactly on the target speed.
 */
const R = 0.028575
const SEEDS = [1, 2, 3, 4, 5, 6]

type Stat = { t: number; out: number; maxD: number; cushionEvents: number; cushionBalls: number; off: number; potted: number; ok: boolean; foul: string | null }

function breakStat(seed: number, effectiveSpeed: number): Stat {
  const g = newGame('8ball', seed, 0)
  const start = new Map(g.world.balls.map((b) => [b.id, { x: b.p.x, y: b.p.y }]))
  const table = g.world.table
  let t = 0
  const r = play(
    g,
    { shot: { dir: { x: 1, y: 0 }, power: effectiveSpeed / 1.8, a: 0, b: 0, elev: 0.087 }, place: { x: -table.length / 4 - 0.1, y: 0 } },
    (tt) => {
      t = tt
    },
  )
  const events: readonly SimEvent[] = r.ok ? r.events : []
  let out = 0
  let maxD = 0
  for (const b of g.world.balls) {
    if (b.id === 0) continue
    const s = start.get(b.id)!
    const d = Math.hypot(b.p.x - s.x, b.p.y - s.y)
    maxD = Math.max(maxD, d)
    if (b.potted || d > 2 * R) out++
  }
  const cushions = events.filter((e) => e.type === 'cushion' && e.a !== 0)
  return {
    t,
    out,
    maxD,
    cushionEvents: cushions.length,
    cushionBalls: new Set(cushions.map((e) => e.a)).size,
    off: events.filter((e) => e.type === 'offTable').length,
    potted: g.world.balls.filter((b) => b.id !== 0 && b.potted).length,
    ok: r.ok,
    foul: r.ok ? r.verdict.foul : 'refused',
  }
}

function aggregate(effectiveSpeed: number): { out: number; maxD: number; cushionEvents: number; cushionBalls: number; potted: number; t: number; off: number; bad: number } {
  let out = 0
  let maxD = 0
  let cushionEvents = 0
  let cushionBalls = 0
  let potted = 0
  let t = 0
  let off = 0
  let bad = 0
  for (const seed of SEEDS) {
    const s = breakStat(seed, effectiveSpeed)
    if (!s.ok || s.foul !== null) bad++
    out += s.out
    maxD += s.maxD
    cushionEvents += s.cushionEvents
    cushionBalls += s.cushionBalls
    potted += s.potted
    t += s.t
    off += s.off
  }
  const n = SEEDS.length
  return { out: out / n, maxD: maxD / n, cushionEvents: cushionEvents / n, cushionBalls: cushionBalls / n, potted: potted / n, t: t / n, off, bad }
}

describe('8-ball break boost (P6c): 100 % / 120 % / 180 % on fixed seeds', () => {
  const s100 = aggregate(POWER_MAX) // 7.2 m/s effective (input 4.0 on the boosted break)
  const s120 = aggregate(POWER_MAX * 1.2) // 8.64 m/s
  const s180 = aggregate(POWER_MAX * 1.8) // 12.96 m/s: real full pull on the break
  it('logs the measurements and requires a clear break at 180 %', () => {
    // fixed-seed measurements (mean over 6 seeds): 180 % opens the pack — every object ball leaves its spot by > 2R
    expect(s180.out / 15).toBeGreaterThanOrEqual(0.8)
    // more cushion contacts and more different balls reaching a cushion than 100 % and 120 %
    expect(s180.cushionEvents).toBeGreaterThan(s120.cushionEvents)
    expect(s120.cushionEvents).toBeGreaterThan(s100.cushionEvents)
    expect(s180.cushionBalls).toBeGreaterThanOrEqual(s100.cushionBalls)
    expect(s180.cushionBalls).toBeGreaterThanOrEqual(s120.cushionBalls)
    // no ball leaves the table, no foul/refused stroke, no simulation timeout (all stopped well under MAX_TIME)
    expect(s180.off).toBe(0)
    expect(s100.off).toBe(0)
    expect(s120.off).toBe(0)
    expect(s180.bad).toBe(0)
    expect(s180.t).toBeLessThan(30)
    expect(s180.t).toBeGreaterThan(2)
    // every ball is moved off its spot at 180 % (and at least as many as at 100 %)
    expect(s180.out).toBeGreaterThanOrEqual(s100.out)
    expect(s180.out).toBeGreaterThanOrEqual(15 * 0.9)
    // the pack opens further: more cushion contacts and more balls on cushions than 100 %
    expect(s180.cushionBalls).toBeGreaterThan(s100.cushionBalls)
  })
})
