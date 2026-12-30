import { describe, expect, it } from 'vitest'
import { padIntents, pollGamepads, type PadLike } from '../../client/src/input/gamepad.ts'
import { Aim, BREAK_PULL_GAIN, COMPUTER, displayPowerPercent, PAD_PULL_DEFAULT, PAD_PULL_MIN, PAD_POWER_TIME, PAD_STEP, padPercent, padPullNext, PlayerAims, POWER_MAX, power, PULL_MAX } from '../../client/src/input/aim.ts'
import { PadRouter, POWER_REPEAT_AFTER, POWER_REPEAT_EVERY, type PadContext, type PadEnv } from '../../client/src/app/pad-ui.ts'

type Pad = PadLike & { id: string; index: number; connected: boolean }
const pad = (): Pad => ({ id: 'pad', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) })
const press = (p: Pad, ...is: number[]): Pad => ({ ...p, buttons: p.buttons.map((b, j) => (is.includes(j) ? { pressed: true, value: 1 } : b)) })
const stick = (p: Pad, x: number, y: number): Pad => ({ ...p, axes: [x, y, 0, 0] })
const rstick = (p: Pad, x: number, y: number): Pad => ({ ...p, axes: [0, 0, x, y] })

function env(ctx: PadContext = 'table') {
  const log: string[] = []
  let pads: Pad[] = [pad()]
  let context = ctx
  let focus = false
  const e: PadEnv & { log: string[]; set(p: Pad[]): void; ctx(c: PadContext): void; focus(on: boolean): void } = {
    log,
    set: (p) => (pads = p),
    ctx: (c) => (context = c),
    focus: (on) => (focus = on),
    poll: () => pollGamepads(pads),
    context: () => context,
    pause: () => log.push('pause'),
    cycleCam: () => log.push('cam'),
    replay: () => log.push('replay'),
    skipReplay: () => log.push('skip'),
    repick: () => log.push('repick'),
    placeBy: () => log.push('placeBy'),
    placeHere: () => log.push('placeHere'),
    move: (scope, dir) => log.push(`move ${scope} ${dir}`),
    activate: (scope) => log.push(`activate ${scope}`),
    back: (scope) => log.push(`back ${scope}`),
    tableTargets: () => false,
    focused: () => focus,
    cancelPull: () => log.push('cancelPull'),
  }
  return e
}

describe('pad power: the right stick up/down (and RB + right stick for spin)', () => {
  it('pulling right stick down/back raises power, pushing up lowers; left stick aims cleanly; RB switches right stick to spin', () => {
    expect(padIntents(rstick(pad(), 0, 1)).power).toBe(1)
    expect(padIntents(rstick(pad(), 0, -1)).power).toBe(-1)
    expect(padIntents(rstick(pad(), 0, 0.1)).power).toBe(0) // inside the dead zone
    // left stick never alters power (even diagonally)
    expect(padIntents(stick(pad(), 0.5, -0.8)).power).toBe(0)
    expect(padIntents(stick(pad(), 0.5, -0.8)).turn).toBeLessThan(0)
    // holding RB switches right stick to spin and keeps power at 0
    const sp = padIntents(press(rstick(pad(), 1, -1), 5))
    expect(sp.power).toBe(0)
    expect(sp.spinX).toBe(1)
    expect(sp.spinY).toBe(1)
  })
  it('full deflection takes about 0.6 s from 0 to 100 %, arms at 3 % on pull, disarms to 0 below 3 %', () => {
    expect(PAD_POWER_TIME).toBe(0.6)
    // from 0 %, pulling arms at least at 3 % (PAD_PULL_MIN)
    expect(padPullNext(0, 1, 0, true, 0.01)).toBeCloseTo(PAD_PULL_MIN, 9)
    expect(padPullNext(0, -1, 0, false, 0.1)).toBe(0)
    const up = padPullNext(0, 1, 0, false, 0.3)
    expect(up).toBeCloseTo(PULL_MAX / 2, 9)
    expect(padPullNext(up, -1, 0, false, 0.15)).toBeCloseTo(PULL_MAX / 4, 9)
    expect(padPullNext(PULL_MAX * 0.9, 1, 0, false, 1)).toBe(PULL_MAX)
    // pushing below 3 % disarms back to 0 %
    expect(padPullNext(PULL_MAX * 0.1, -1, 0, false, 1)).toBe(0)
    // LB: 10x finer (FINE = 0.1)
    expect(padPullNext(0.1, 1, 0, true, 0.2) - 0.1).toBeCloseTo((PULL_MAX / 0.6) * 0.2 * 0.1, 9)
  })
  it('P6d: break pull gain makes the stick / D-pad 1.65× faster (full pull in ~0.36 s instead of 0.6 s)', () => {
    expect(BREAK_PULL_GAIN).toBe(1.65)
    // normal: half pull after 0.3 s
    expect(padPullNext(0, 1, 0, false, 0.3)).toBeCloseTo(PULL_MAX / 2, 9)
    // break gain: the same 0.3 s is already 82.5 % of the pull; 0.6/1.65 s reaches full pull
    expect(padPullNext(0, 1, 0, false, 0.3, BREAK_PULL_GAIN)).toBeCloseTo(PULL_MAX * 0.5 * BREAK_PULL_GAIN, 9)
    expect(padPullNext(0, 1, 0, false, PAD_POWER_TIME / BREAK_PULL_GAIN, BREAK_PULL_GAIN)).toBe(PULL_MAX)
    // D-pad steps are scaled by the gain as well; LB fine stays 10× finer
    expect(padPullNext(PULL_MAX * 0.5, 0, 1, false, 0, BREAK_PULL_GAIN)).toBeCloseTo(Math.min(PULL_MAX, PULL_MAX * 0.5 + PAD_STEP * PULL_MAX * BREAK_PULL_GAIN), 9)
    expect(padPullNext(0.1, 1, 0, true, 0.2, BREAK_PULL_GAIN) - 0.1).toBeCloseTo((PULL_MAX / PAD_POWER_TIME) * 0.2 * 0.1 * BREAK_PULL_GAIN, 9)
    // bad gain falls back to 1
    expect(padPullNext(0, 1, 0, false, 0.3, Number.NaN)).toBeCloseTo(PULL_MAX / 2, 9)
    expect(padPullNext(0, 1, 0, false, 0.3, 0)).toBeCloseTo(PULL_MAX / 2, 9)
  })
  it('a D-pad step is 1 % of the pull range (0.1 % with LB fine); the percent shown is rounded', () => {
    expect(PAD_STEP).toBe(0.01)
    expect(padPullNext(PULL_MAX * 0.5, 0, 1, false, 0)).toBeCloseTo(PULL_MAX * 0.51, 9)
    expect(padPullNext(PULL_MAX * 0.5, 0, -3, false, 0)).toBeCloseTo(PULL_MAX * 0.47, 9)
    expect(padPullNext(PULL_MAX * 0.5, 0, 1, true, 0)).toBeCloseTo(PULL_MAX * 0.501, 9)
    expect(padPullNext(PULL_MAX * 0.5, 0, -5, true, 0)).toBeCloseTo(PULL_MAX * 0.495, 9)
    expect(padPercent(PULL_MAX * 0.604)).toBe(60)
    expect(padPercent(PAD_PULL_DEFAULT)).toBe(0)
    expect(padPercent(PAD_PULL_MIN)).toBe(3)
  })
  it('displayPowerPercent (P6d): effective power over POWER_MAX — 100 % at full pull, 200 % when the 8-ball break boost applies', () => {
    expect(displayPowerPercent(0)).toBe(0)
    expect(displayPowerPercent(-1)).toBe(0)
    expect(displayPowerPercent(Number.NaN)).toBe(0)
    expect(displayPowerPercent(POWER_MAX)).toBe(100)
    expect(displayPowerPercent(POWER_MAX * 2)).toBe(200)
    expect(displayPowerPercent(POWER_MAX * 1.8)).toBe(180)
    // monotone in the pull; the pull gesture and power(pull) are unchanged (power(0.5·PULL_MAX) still 7.2·0.5^1.05)
    let prev = -1
    for (let p = 0; p <= PULL_MAX; p += 0.005) {
      const v = displayPowerPercent(power(p))
      expect(v).toBeGreaterThanOrEqual(prev)
      prev = v
    }
    expect(power(PULL_MAX)).toBeCloseTo(POWER_MAX, 12)
    expect(displayPowerPercent(power(PULL_MAX))).toBe(100)
    expect(displayPowerPercent(power(PULL_MAX) * 2)).toBe(200)
    // the boosted scale stays proportional for smaller pulls (display only)
    expect(displayPowerPercent(power(PULL_MAX / 2) * 2)).toBe(Math.round(2 * (power(PULL_MAX / 2) / POWER_MAX) * 100))
  })
})

describe('PadRouter: the power control at the table', () => {
  it('the right stick passes its power rate at the table only (not while placing)', () => {
    const e = env('table')
    const r = new PadRouter(e)
    e.set([rstick(pad(), 0, 1)])
    r.frame(0)
    expect(r.intents().power).toBe(1)
    e.ctx('place')
    r.frame(10)
    expect(r.intents().power).toBe(0)
  })
  it('D-pad ↑/↓ zooms directly at the table (no LB needed) and steps no power', () => {
    expect([POWER_REPEAT_AFTER, POWER_REPEAT_EVERY]).toEqual([400, 60])
    const e = env('table')
    const r = new PadRouter(e)
    r.frame(0)
    e.set([press(pad(), 12)])
    r.frame(10)
    expect(r.intents().zoom).toBe(-1)
    expect(r.intents().powerStep).toBe(0)
    e.set([press(pad(), 13)])
    r.frame(20)
    expect(r.intents().zoom).toBe(1)
    expect(r.intents().powerStep).toBe(0)
  })
  it('LB + D-pad ↑/↓ also zooms and steps nothing', () => {
    const e = env('table')
    const r = new PadRouter(e)
    r.frame(0)
    e.set([press(pad(), 4, 13)])
    r.frame(10)
    expect(r.intents().zoom).toBe(1)
    expect(r.intents().powerStep).toBe(0)
    e.set([press(pad(), 4, 12)])
    r.frame(500)
    expect(r.intents().zoom).toBe(-1)
    expect(r.intents().powerStep).toBe(0)
  })
  it('D-pad ↑/↓ does not zoom in modal, call, place or replay contexts', () => {
    for (const c of ['call', 'place', 'replay'] as const) {
      const e = env(c)
      const r = new PadRouter(e)
      e.set([press(pad(), 12)])
      r.frame(10)
      expect(r.intents().zoom).toBe(0)
      expect(r.intents().powerStep).toBe(0)
    }
  })
  it('with a table button focused the D-pad moves the focus, it does not step', () => {
    const e = env('table')
    const r = new PadRouter(e)
    e.focus(true)
    r.frame(0)
    e.set([press(pad(), 12)])
    r.frame(10)
    expect(r.intents().powerStep).toBe(0)
    expect(e.log).toEqual(['move table up'])
  })
  it('A tapped: exactly one stroke, however long it is held; never a pull', () => {
    const e = env('table')
    const r = new PadRouter(e)
    r.frame(0)
    const strikes: boolean[] = []
    for (let t = 10; t < 2000; t += 16) {
      e.set([press(pad(), 0)])
      r.frame(t)
      strikes.push(r.intents().strike)
      expect(r.intents().pull).toBe(false)
    }
    expect(strikes.filter(Boolean)).toHaveLength(1)
    expect(strikes[0]).toBe(true)
    e.set([pad()])
    r.frame(2100)
    expect(r.intents().strike).toBe(false)
    e.set([press(pad(), 0)])
    r.frame(2116)
    expect(r.intents().strike).toBe(true)
  })
  it('an A the UI uses is no stroke: a dialog, a focused table button, placing', () => {
    for (const ctx of ['modal', 'place', 'call', 'replay'] as const) {
      const e = env(ctx)
      const r = new PadRouter(e)
      r.frame(0)
      e.set([press(pad(), 0)])
      r.frame(10)
      expect(r.intents().strike, ctx).toBe(false)
      e.ctx('table')
      r.frame(20)
      expect(r.intents().strike, ctx).toBe(false)
    }
    const e = env('table')
    e.focus(true)
    const r = new PadRouter(e)
    r.frame(0)
    e.set([press(pad(), 0)])
    r.frame(10)
    expect(r.intents().strike).toBe(false)
    expect(e.log).toEqual(['activate table'])
  })
  it('`hold` (the old control, debug &padhold=1): A held is the pull, the D-pad zooms, the stick sets no power', () => {
    const e = env('table')
    const r = new PadRouter(e, { hold: true })
    r.frame(0)
    e.set([stick(press(pad(), 0, 12), 0, -1)])
    r.frame(10)
    expect(r.intents()).toMatchObject({ pull: true, strike: false, power: 0, powerStep: 0, zoom: -1 })
  })
})

describe('pad power per person', () => {
  it('starts unarmed at 0 %; armed from 3 %; resetPadPull disarms cleanly for the next turn', () => {
    const aim = new Aim({ x: 1, y: 0 })
    expect(aim.padPull).toBe(0)
    expect(aim.padArmed).toBe(false)
    const people = new PlayerAims()
    people.use('p0', aim)
    aim.setPadPull(PULL_MAX * 0.8)
    expect(aim.padArmed).toBe(true)
    people.use('p1', aim)
    expect(aim.padPull).toBe(0)
    aim.setPadPull(PULL_MAX * 0.2)
    people.use(COMPUTER, aim)
    aim.setPadPull(PULL_MAX) // whatever the computer's turn does to it is not kept
    people.use('p0', aim)
    expect(aim.padPull).toBeCloseTo(PULL_MAX * 0.8, 12)
    aim.resetPadPull()
    expect(aim.padPull).toBe(0)
    expect(aim.padArmed).toBe(false)
    people.use('p1', aim)
    expect(aim.padPull).toBeCloseTo(PULL_MAX * 0.2, 12)
    aim.setSpin(0.3, 0.2)
    aim.reset()
    expect(aim.state.a).toBe(0)
    expect(aim.padPull).toBeCloseTo(PULL_MAX * 0.2, 12)
  })
  it('below 3 % disarms to 0; above PULL_MAX clamps to PULL_MAX', () => {
    const aim = new Aim({ x: 1, y: 0 })
    aim.setPadPull(0)
    expect(aim.padPull).toBe(0)
    expect(aim.padArmed).toBe(false)
    aim.setPadPull(PAD_PULL_MIN)
    expect(aim.padArmed).toBe(true)
    aim.setPadPull(9)
    expect(aim.padPull).toBe(PULL_MAX)
  })
})
