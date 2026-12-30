import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { bindPointer, TOUCH_CUE_PAD_PX, TURN_PER_PX, type PointerDeps } from '../../client/src/input/pointer.ts'
import { BREAK_PULL_GAIN, FINE, PULL_MAX } from '../../client/src/input/aim.ts'
import { bindZoom } from '../../client/src/input/zoom.ts'

type Ev = Event & { clientX: number; clientY: number; pointerId: number; pointerType: string; button: number; altKey: boolean; shiftKey: boolean }
const ev = (type: string, x: number, y: number, id: number, pointerType = 'touch'): Ev =>
  Object.assign(new Event(type, { cancelable: true }), { clientX: x, clientY: y, pointerId: id, pointerType, button: 0, altKey: false, shiftKey: false }) as Ev

describe('touch: pull at the cue ball, a resting second finger for fine', () => {
  // A full touch pull maps to 340 screen px (the largest adaptive full distance) on a 1200×800 view.
  const FULL_PX = 340
  const PX_PER_M = FULL_PX / PULL_MAX
  const pxToM = (px: number) => px / PX_PER_M
  let win: EventTarget & { setTimeout: typeof setTimeout; clearTimeout: typeof clearTimeout; innerWidth: number; innerHeight: number }
  beforeEach(() => {
    // looked up at call time, so vi.useFakeTimers() reaches the pointer's long-press timers
    const st = ((f: () => void, ms?: number) => setTimeout(f, ms)) as unknown as typeof setTimeout
    const ct = ((h: ReturnType<typeof setTimeout>) => clearTimeout(h)) as typeof clearTimeout
    win = Object.assign(new EventTarget(), { setTimeout: st, clearTimeout: ct, innerWidth: 1200, innerHeight: 800 })
    vi.stubGlobal('window', win)
    vi.stubGlobal('navigator', { vibrate: () => true })
  })
  afterEach(() => vi.unstubAllGlobals())

  function setup(cue: { a: { x: number; y: number }; b: { x: number; y: number }; r: number } | null = null, repickable = false, pullGain?: number) {
    const canvas = new EventTarget() as unknown as HTMLCanvasElement
    const log = { pulls: [] as number[], releases: [] as (boolean | undefined)[], begins: 0, cancels: 0, turns: [] as { angle: number; fine: boolean }[], repicks: 0 }
    const d: PointerDeps = {
      canRepick: () => repickable,
      repick: () => { log.repicks++; return true },
      place: () => {},
      canvas,
      canAim: () => true,
      aimCam: () => true,
      cueBall: () => ({ x: 200, y: 200, r: 10 }),
      cueOnScreen: () => cue,
      pullAxis: () => ({ back: { x: 0, y: 1 }, pxPerM: PX_PER_M }),
      ...(pullGain === undefined ? {} : { pullGain: () => pullGain }),
      cloth: () => null,
      cueSim: () => ({ x: 0, y: 0 }),
      keysBusy: () => false,
      turn: (angle, fine) => log.turns.push({ angle, fine }),
      beginPull: () => { log.begins++ },
      pull: (m) => log.pulls.push(m),
      release: (atNow) => log.releases.push(atNow),
      cancel: () => { log.cancels++ },
    }
    bindPointer(d)
    const down = (x: number, y: number, id: number, t?: string) => canvas.dispatchEvent(ev('pointerdown', x, y, id, t))
    const move = (x: number, y: number, id: number, t?: string) => win.dispatchEvent(ev('pointermove', x, y, id, t))
    const up = (x: number, y: number, id: number, t?: string) => win.dispatchEvent(ev('pointerup', x, y, id, t))
    const cancel = (x: number, y: number, id: number) => win.dispatchEvent(ev('pointercancel', x, y, id))
    return { log, down, move, up, cancel }
  }

  it('touch on the cue ball pulls and the release strikes at the finger', () => {
    const { log, down, move, up } = setup()
    down(200, 200, 1)
    move(200, 260, 1)
    move(200, 240, 1)
    up(200, 240, 1)
    expect(log.begins).toBe(1)
    expect(log.pulls.at(-1)).toBeCloseTo(pxToM(40), 9)
    expect(log.releases).toEqual([true])
    expect(log.turns).toEqual([])
  })

  it('P6d: break pull gain (1.65×) needs only about 61 % of the normal travel for a full pull — touch and mouse alike', () => {
    expect(BREAK_PULL_GAIN).toBe(1.65)
    // touch: at 60 % of the old full travel the pull is already 99 % (display 198 %), at 61 % it clamps at PULL_MAX
    const br = setup(null, false, BREAK_PULL_GAIN)
    br.down(200, 200, 1)
    br.move(200, 200 + 0.6 * FULL_PX, 1)
    expect(br.log.pulls.at(-1)!).toBeCloseTo(PULL_MAX * 0.6 * BREAK_PULL_GAIN, 6)
    br.move(200, 200 + 0.61 * FULL_PX, 1)
    expect(br.log.pulls.at(-1)!).toBe(PULL_MAX)
    // without the gain the same travel is 60 % of the pull
    const nm = setup()
    nm.down(200, 200, 1)
    nm.move(200, 200 + 0.6 * FULL_PX, 1)
    expect(nm.log.pulls.at(-1)!).toBeCloseTo(0.6 * PULL_MAX, 9)
    // mouse: the fixed pixel-per-metre mapping is divided by the gain as well (a mouse pull has no adaptive distance)
    const ms = setup(null, false, BREAK_PULL_GAIN)
    ms.down(200, 200, 1, 'mouse')
    ms.move(200, 200 + (0.6 / BREAK_PULL_GAIN) * FULL_PX, 1, 'mouse')
    expect(ms.log.pulls.at(-1)!).toBeCloseTo(0.6 * PULL_MAX, 6)
    ms.move(200, 200 + FULL_PX, 1, 'mouse')
    expect(ms.log.pulls.at(-1)!).toBe(PULL_MAX)
    const ms0 = setup()
    ms0.down(200, 200, 1, 'mouse')
    ms0.move(200, 200 + 0.6 * FULL_PX, 1, 'mouse')
    expect(ms0.log.pulls.at(-1)!).toBeCloseTo(0.6 * PULL_MAX, 9)
  })

  it(`touch on the cue shaft within ${TOUCH_CUE_PAD_PX} px pulls`, () => {
    const { log, down } = setup({ a: { x: 200, y: 210 }, b: { x: 200, y: 400 }, r: 6 })
    down(200 + TOUCH_CUE_PAD_PX - 3, 300, 1)
    expect(log.begins).toBe(1)
  })

  it('touch away from the ball still turns', () => {
    const { log, down, move } = setup()
    down(400, 300, 1)
    move(420, 300, 1)
    expect(log.begins).toBe(0)
    expect(log.turns.length).toBeGreaterThan(0)
  })

  it('a resting second finger makes the pull fine; lifting it gives normal speed back without a jump', () => {
    const { log, down, move, up } = setup()
    down(200, 200, 1)
    move(200, 240, 1)
    expect(log.pulls.at(-1)).toBeCloseTo(pxToM(40), 9)
    down(50, 50, 2)
    const finePull = pxToM(40) + pxToM(100) * FINE
    move(200, 340, 1)
    expect(log.pulls.at(-1)).toBeCloseTo(finePull, 9)
    up(50, 50, 2)
    expect(log.pulls.at(-1)).toBeCloseTo(finePull, 9)
    move(200, 350, 1)
    expect(log.pulls.at(-1)).toBeCloseTo(Math.min(PULL_MAX, finePull + pxToM(10)), 9)
    up(200, 350, 1)
    expect(log.releases).toEqual([true])
    expect(log.turns).toEqual([])
    expect(log.cancels).toBe(0)
  })

  it('lifting the first finger while the second rests ends the pull; the second finger then does nothing', () => {
    const { log, down, move, up } = setup()
    down(200, 200, 1)
    move(200, 240, 1)
    down(50, 50, 2)
    up(200, 240, 1)
    expect(log.releases).toEqual([true])
    move(120, 50, 2)
    move(200, 50, 2)
    up(200, 50, 2)
    expect(log.turns).toEqual([])
    expect(log.begins).toBe(1)
    expect(log.releases).toEqual([true])
  })

  it('a second finger still resting after the stroke is let go with it: fresh fingers turn and go fine as usual', () => {
    const { log, down, move, up } = setup()
    down(200, 200, 1)
    move(200, 240, 1)
    down(50, 50, 2)
    up(200, 240, 1)
    down(400, 300, 3)
    down(100, 600, 4)
    move(380, 300, 3)
    expect(log.turns.at(-1)?.fine).toBe(true)
    up(50, 50, 2)
  })

  it('a second finger resting while one finger turns makes that finger turn fine', () => {
    const { log, down, move } = setup()
    down(400, 300, 1)
    down(100, 600, 2)
    move(380, 300, 1)
    const t = log.turns.at(-1)!
    expect(t.fine).toBe(true)
    expect(t.angle).toBeCloseTo(20 * TURN_PER_PX, 9)
  })

  it('a resting finger plus a moving finger is never a pinch: the turn goes on', () => {
    const { log, down, move } = setup()
    down(300, 300, 1)
    down(100, 300, 2)
    for (let x = 310; x <= 430; x += 10) move(x, 300, 1)
    expect(log.turns.length).toBeGreaterThanOrEqual(12)
    expect(log.turns.every((t) => t.fine)).toBe(true)
  })

  it('two fingers moving apart are a pinch: no turn', () => {
    const { log, down, move } = setup()
    down(300, 300, 1)
    down(200, 300, 2)
    for (let k = 1; k <= 6; k++) {
      move(300 + k * 10, 300, 1)
      move(200 - k * 10, 300, 2)
    }
    // at most the first sub-threshold steps may have turned before the pinch was seen
    const late = log.turns.length
    move(380, 300, 1)
    move(120, 300, 2)
    expect(log.turns.length).toBe(late)
  })

  it('ball in hand: a fine pull (second finger down at once, slow) is never turned into a pick-up of the cue ball', () => {
    vi.useFakeTimers()
    try {
      const { log, down, move, up } = setup(null, true)
      down(200, 200, 1)
      down(50, 50, 2)
      for (let i = 1; i <= 6; i++) {
        move(200, 200 + i, 1)
        vi.advanceTimersByTime(150)
      }
      expect(log.repicks).toBe(0)
      expect(log.cancels).toBe(0)
      up(50, 50, 2)
      move(200, 230, 1)
      up(200, 230, 1)
      expect(log.releases).toEqual([true])
    } finally {
      vi.useRealTimers()
    }
  })

  it('ball in hand: a slow Shift (fine) mouse pull counts its travel on screen, not the scaled pull', () => {
    vi.useFakeTimers()
    try {
      const { log, down } = setup(null, true)
      down(200, 200, 1, 'mouse')
      for (let i = 1; i <= 6; i++) {
        win.dispatchEvent(Object.assign(ev('pointermove', 200, 200 + i, 1, 'mouse'), { shiftKey: true }))
        vi.advanceTimersByTime(150)
      }
      expect(log.repicks).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('ball in hand: two fingers on the placed cue ball held still never pick it up', () => {
    vi.useFakeTimers()
    try {
      const { log, down, up } = setup(null, true)
      down(200, 200, 1)
      down(50, 50, 2)
      vi.advanceTimersByTime(1500)
      expect(log.repicks).toBe(0)
      expect(log.cancels).toBe(0)
      up(50, 50, 2)
      up(200, 200, 1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('pointercancel mid touch pull cancels and strikes nothing', () => {
    const { log, down, move, cancel } = setup()
    down(200, 200, 1)
    move(200, 260, 1)
    cancel(200, 260, 1)
    expect(log.cancels).toBe(1)
    expect(log.releases).toEqual([])
  })

  it('a mouse release keeps the deepest pull (no atNow)', () => {
    const { log, down, move, up } = setup()
    down(200, 200, 1, 'mouse')
    move(200, 260, 1, 'mouse')
    up(200, 260, 1, 'mouse')
    expect(log.releases).toHaveLength(1)
    expect(log.releases[0]).toBeFalsy()
  })
})

describe('zoom: a pinch needs both fingers to move', () => {
  let win: EventTarget & { setTimeout: typeof setTimeout; clearTimeout: typeof clearTimeout }
  beforeEach(() => {
    win = Object.assign(new EventTarget(), { setTimeout, clearTimeout })
    vi.stubGlobal('window', win)
  })
  afterEach(() => vi.unstubAllGlobals())

  function setup() {
    const canvas = new EventTarget() as unknown as HTMLCanvasElement
    const zooms: number[] = []
    bindZoom(canvas, { zoom: (f) => zooms.push(f), blocked: () => false })
    const down = (x: number, y: number, id: number) => canvas.dispatchEvent(ev('pointerdown', x, y, id))
    const move = (x: number, y: number, id: number) => win.dispatchEvent(ev('pointermove', x, y, id))
    return { zooms, down, move }
  }

  it('a resting finger plus a pulling finger never zooms', () => {
    const { zooms, down, move } = setup()
    down(200, 200, 1)
    down(60, 60, 2)
    for (let y = 210; y <= 400; y += 10) move(200, y, 1)
    expect(zooms).toEqual([])
  })

  it('a finger that turned first, then rests, plus a second finger moving is no pinch', () => {
    const { zooms, down, move } = setup()
    down(300, 300, 1)
    for (let x = 290; x >= 200; x -= 10) move(x, 300, 1)
    down(100, 500, 2)
    for (let y = 490; y >= 400; y -= 10) move(100, y, 2)
    expect(zooms).toEqual([])
  })

  it('no pinch while a pull is held (blocked), even when the resting finger drifts', () => {
    const canvas = new EventTarget() as unknown as HTMLCanvasElement
    const zooms: number[] = []
    let pulling = false
    bindZoom(canvas, { zoom: (f) => zooms.push(f), blocked: () => pulling })
    canvas.dispatchEvent(ev('pointerdown', 200, 200, 1))
    pulling = true
    canvas.dispatchEvent(ev('pointerdown', 60, 60, 2))
    for (let y = 210; y <= 400; y += 10) win.dispatchEvent(ev('pointermove', 200, y, 1))
    win.dispatchEvent(ev('pointermove', 68, 60, 2))
    for (let y = 410; y <= 500; y += 10) win.dispatchEvent(ev('pointermove', 200, y, 1))
    pulling = false
    win.dispatchEvent(ev('pointermove', 200, 510, 1))
    expect(zooms).toEqual([])
  })

  it('two fingers spreading zoom', () => {
    const { zooms, down, move } = setup()
    down(300, 300, 1)
    down(200, 300, 2)
    for (let k = 1; k <= 6; k++) {
      move(300 + k * 10, 300, 1)
      move(200 - k * 10, 300, 2)
    }
    expect(zooms.length).toBeGreaterThan(0)
  })
})
