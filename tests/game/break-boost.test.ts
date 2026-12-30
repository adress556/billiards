import { describe, expect, it } from 'vitest'
import {
  BREAK_POWER_BOOST,
  effectivePower,
  effectiveShot,
  isEightBreak,
  newGame,
  play,
  type Game,
  type PlayInput,
} from '../../shared/game/index.ts'
import { aiMove } from '../../shared/ai/index.ts'
import { displayPowerPercent, power, PULL_MAX } from '../../client/src/input/aim.ts'
import { POWER_MAX, STRIKE_POWER_MAX, miscueChance, spinEffect, squirtPower, strikeCue, type Shot, type Vec2 } from '../../shared/sim/index.ts'

const DIR: Vec2 = { x: 1, y: 0 }
const shot = (power: number, extra: Partial<Shot> = {}): Shot => ({ dir: DIR, power, a: 0, b: 0, elev: 0.087, ...extra })
const PLACE = { x: -0.8, y: 0 }

/** Cue-ball velocity right after the strike (frame 0 of `play`, after `strikeCue`, before the first cloth step). */
function launchSpeed(g: Game, input: PlayInput): number {
  let v: Vec2 | null = null
  const r = play(g, input, (t, w) => {
    if (t === 0 && v === null) v = { x: w.balls[0]!.v.x, y: w.balls[0]!.v.y }
  })
  expect(r.ok).toBe(true)
  return Math.hypot(v!.x, v!.y)
}

describe('8-ball break power boost (P6d): only the opening stroke, ×2 (7.2 → 14.4 m/s, HUD 200 %)', () => {
  it('isEightBreak: true only for an 8-ball game at shot 0 in the break phase (all three rules)', () => {
    for (const eightRules of ['chinese', 'wpa', 'pub'] as const) expect(isEightBreak(newGame('8ball', 1, 0, { eightRules }))).toBe(true)
    const after = newGame('8ball', 1, 0)
    after.shotNo = 1
    expect(isEightBreak(after)).toBe(false)
    const open = newGame('8ball', 1, 0)
    open.rules = { ...(open.rules as Extract<Game['rules'], { kind: '8ball' }>), phase: 'open' }
    expect(isEightBreak(open)).toBe(false)
    expect(isEightBreak(newGame('snooker', 1, 0))).toBe(false)
  })
  it('effectivePower / effectiveShot: power × 2 on the 8-ball break, identity everywhere else', () => {
    expect(BREAK_POWER_BOOST).toBe(2)
    const g = newGame('8ball', 1, 0)
    expect(effectivePower(g, POWER_MAX)).toBeCloseTo(14.4, 10)
    expect(effectivePower(g, 4)).toBeCloseTo(8, 10)
    const s = shot(4, { a: 0.2, b: -0.1 })
    const e = effectiveShot(g, s)
    expect(e).not.toBe(s)
    expect(e).toEqual({ ...s, power: 8 })
    // no boost: the very same shot object comes back
    const later = newGame('8ball', 1, 0)
    later.shotNo = 1
    expect(effectiveShot(later, s)).toBe(s)
    expect(effectivePower(later, 4)).toBe(4)
    const sn = newGame('snooker', 1, 0)
    expect(effectiveShot(sn, s)).toBe(s)
    expect(effectivePower(sn, POWER_MAX)).toBe(POWER_MAX)
  })
  it('play(): the opening 8-ball stroke launches twice as fast as shot 1 with the same input; snooker is unchanged', () => {
    const g = newGame('8ball', 1, 0)
    const later = newGame('8ball', 1, 0)
    later.shotNo = 1
    const input: PlayInput = { shot: shot(4), place: PLACE }
    const v0 = launchSpeed(g, input)
    const v1 = launchSpeed(later, input)
    expect(v0 / v1).toBeCloseTo(2, 9)
    // full pull: 7.2 → 14.4 stays below the strike clamp (16)
    const full = newGame('8ball', 1, 0)
    const fullLater = newGame('8ball', 1, 0)
    fullLater.shotNo = 1
    const vFull = launchSpeed(full, { shot: shot(POWER_MAX), place: PLACE })
    const vMax = launchSpeed(fullLater, { shot: shot(POWER_MAX), place: PLACE })
    expect(vFull / vMax).toBeCloseTo(2, 9)
    // snooker opening stroke: identical with the same input (no boost)
    const snIn: PlayInput = { shot: shot(2), place: { x: -1.15, y: 0.1 } }
    const vs = launchSpeed(newGame('snooker', 1, 0), snIn)
    const again = launchSpeed(newGame('snooker', 1, 0), snIn)
    expect(vs).toBe(again)
  })
  it('AI opening break goes through the same entry: its simulated launch is the boosted one', () => {
    const g = newGame('8ball', 3, 0)
    const m = aiMove(g, 2, 11)
    if (m.kind !== 'shot') throw new Error('expected a break stroke')
    expect(isEightBreak(g)).toBe(true)
    // the stroke it chose, played on the untouched game (shot 0 = boosted) and on a copy at shot 1 (not boosted)
    const v = launchSpeed(structuredClone(g), m.input)
    const later = structuredClone(g)
    later.shotNo = 1
    const vNo = launchSpeed(later, m.input)
    // (not to 9 digits: the side spin's squirt share is clamped at POWER_MAX, so the launch direction differs in the 5th decimal)
    expect(v / vNo).toBeCloseTo(2, 6)
    // and `play` really strikes `effectiveShot(g, input.shot)`
    const w = { table: structuredClone(g.world.table), balls: g.world.balls.map((b) => ({ ...b, p: { ...b.p }, v: { x: 0, y: 0 }, w: { x: 0, y: 0, z: 0 }, z: 0, vz: 0 })) }
    w.balls.find((b) => b.id === 0)!.p = { ...m.input.place! }
    strikeCue(w, effectiveShot(g, m.input.shot))
    const b = w.balls.find((b) => b.id === 0)!
    expect(Math.hypot(b.v.x, b.v.y)).toBeCloseTo(v, 9)
  })
  it('strike clamp is 16 (14.4 fits); miscue / spin / squirt use the power share clamped at POWER_MAX', () => {
    const g = newGame('8ball', 1, 0)
    const p = effectivePower(g, POWER_MAX)
    expect(STRIKE_POWER_MAX).toBe(16)
    expect(p).toBeLessThan(STRIKE_POWER_MAX)
    expect(p).toBeCloseTo(14.4, 10)
    for (const norm of [0, 0.36, 0.4, 0.5, 0.6]) {
      expect(miscueChance(norm, p)).toBe(miscueChance(norm, POWER_MAX))
      expect(spinEffect(norm, p)).toBe(spinEffect(norm, POWER_MAX))
    }
    expect(squirtPower(p)).toBe(1)
    // a 16 m/s strike is accepted and equals any larger value; 14.4 is below it and still faster than 8.64
    const w = { table: g.world.table, balls: g.world.balls.map((b) => ({ ...b, v: { x: 0, y: 0 }, w: { x: 0, y: 0, z: 0 } })) }
    const a = strikeCue(structuredClone(w), shot(STRIKE_POWER_MAX))
    const b = strikeCue(structuredClone(w), shot(50))
    expect(a.speed).toBeCloseTo(b.speed, 12)
    const full = strikeCue(structuredClone(w), shot(p))
    expect(full.speed).toBeLessThan(a.speed)
    expect(full.speed).toBeGreaterThan(strikeCue(structuredClone(w), shot(8.64)).speed)
    expect(full.speed).toBeGreaterThan(strikeCue(structuredClone(w), shot(12.96)).speed)
    // the boosted break also stays in the same error regime as a full pull (no extra miscue / spin from the boost)
    expect(miscueChance(0.5, p)).toBe(miscueChance(0.5, POWER_MAX))
  })
  it('HUD power percent: 200 % at full pull on the opening 8-ball break, 100 % after it and in snooker', () => {
    const full = power(PULL_MAX) // 7.2 m/s, unchanged pull curve
    const br = newGame('8ball', 1, 0)
    const after = newGame('8ball', 1, 0)
    after.shotNo = 1
    const sn = newGame('snooker', 1, 0)
    expect(displayPowerPercent(effectivePower(br, full))).toBe(200)
    expect(displayPowerPercent(effectivePower(after, full))).toBe(100)
    expect(displayPowerPercent(effectivePower(sn, full))).toBe(100)
    // 120 % break input (4.32 m/s) shows 120 %: effective = 4.32 × 2 = 8.64
    expect(displayPowerPercent(effectivePower(br, POWER_MAX * 1.2 / 2))).toBe(120)
    // one 8-ball break with a given input is twice the speed of the same input on any later stroke
    expect(displayPowerPercent(effectivePower(br, POWER_MAX * 0.5))).toBe(100)
    // half pull on a normal stroke stays on the same power(pull) curve as before (display only)
    expect(displayPowerPercent(effectivePower(after, power(PULL_MAX / 2)))).toBe(Math.round((power(PULL_MAX / 2) / POWER_MAX) * 100))
  })
})
