import type { Vec2 } from '../../../shared/sim/index.ts'
import { segmentDistance } from '../render/picking.ts'
import { FINE, PULL_MAX } from './aim.ts'
import { pullFullForPointer } from './pull-axis.ts'

/**
 * Mouse and touch on the table. A press on the cue ball (within twice its radius on screen, at least a 44 px target)
 * or on the cue (touch: within TOUCH_CUE_PAD_PX) starts a pull-back: the movement along the cue's backward axis (on
 * screen) pulls the cue, the release strikes (input/aim.ts `PullGesture`; the mouse with the deepest pull, a finger with
 * the pull it is on). Other drags turn the aim: in the aim camera by the sideways drag, in the overview cameras round the
 * cue ball on the cloth. Shift, or a second finger resting on the screen, makes the pull and the turn fine (1/10); two
 * fingers moving together turn finely too. Two fingers that BOTH move apart or together are a pinch: reserved for zoom,
 * not consumed here (a resting finger plus a moving one never is).
 * With ball in hand (`placing`) a press/drag/release on the cloth places the cue ball instead. In training a ball can
 * be moved: Alt + drag, or a long press (LONG_PRESS_MS without moving) on it. A placed cue ball in hand can be picked
 * up again until the stroke (`canRepick`): Alt + drag or a long press on it (the press on it is the pull otherwise);
 * where no cue is up (the 8-ball call) a drag on it moves it at once. `signal` unbinds everything.
 */

/** Half the smallest touch target (CSS px). */
export const MIN_TARGET_PX = 22
/** Touch: the cue shaft's grab distance (CSS px), a little wider than a mouse's. */
export const TOUCH_CUE_PAD_PX = 28
/** A finger that moved less than this (px) since it went down counts as resting (fine, never half of a pinch). */
export const REST_PX = 6
/** Aim-camera turn per pixel of sideways drag (rad). Finer than before: coarse turns are a tap away. */
export const TURN_PER_PX = 0.0016
/** Touch aim: sub-threshold turn increments wait in an accumulator so finger jitter cancels instead of dragging the aim. */
export const TURN_DEADBAND = 0.0012
/** A turn pointer that moved at most this many CSS px and lifts is a tap (tap the table to point the cue there). */
export const TAP_AIM_SLOP = 10
/** Touch pull: single-event pull changes above this share of PULL_MAX are deliberate and pass unfiltered. */
const PULL_FILTER_STEP = 0.06
/** Two fingers whose distance changes by more than this fraction (or 24 px) are a pinch. */
export const PINCH_FRACTION = 0.12

/**
 * Velocity-adaptive touch aiming gain (pure). Slow finger drags drop to 0.3× for razor-sharp micro-aiming with one
 * thumb; brisk swipes ramp up to 2.2× so a player can swing around the table in a single swipe.
 */
export function touchAimGain(pxPerMs: number): number {
  if (!Number.isFinite(pxPerMs) || pxPerMs <= 0) return 1
  if (pxPerMs <= 0.12) return 0.3
  if (pxPerMs <= 0.35) return 0.3 + ((pxPerMs - 0.12) / (0.35 - 0.12)) * 0.7
  const t = Math.min(1, (pxPerMs - 0.35) / 0.85)
  return 1 + t * 1.2
}

/** Subtle haptic tick on supported mobile browsers (safe no-op elsewhere). */
export function haptic(ms: number): void {
  try {
    navigator.vibrate?.(ms)
  } catch {
    // ignore blocked / unsupported vibrate
  }
}

export function grabsBall(pxDist: number, ballRadiusPx: number): boolean {
  return pxDist <= Math.max(MIN_TARGET_PX, 2 * ballRadiusPx)
}

/** Two fingers that each moved `ma` / `mb` px since they went down can only be a pinch if both moved. */
export function bothMoved(ma: number, mb: number): boolean {
  return ma > REST_PX && mb > REST_PX
}

export function isPinch(d0: number, d1: number): boolean {
  const ch = Math.abs(d1 - d0)
  return ch > 24 || ch > PINCH_FRACTION * d0
}

/** The angle (rad, counter-clockwise) from (p0 − c) to (p1 − c) on the cloth. */
export function angleAround(c: Vec2, p0: Vec2, p1: Vec2): number {
  const a0 = Math.atan2(p0.y - c.y, p0.x - c.x)
  const a1 = Math.atan2(p1.y - c.y, p1.x - c.x)
  let d = a1 - a0
  while (d > Math.PI) d -= 2 * Math.PI
  while (d < -Math.PI) d += 2 * Math.PI
  return d
}

type Px = { x: number; y: number }

export interface PointerDeps {
  canvas: HTMLCanvasElement
  /** Aiming is possible now (aim phase, no stroke on its way, graphics there). */
  canAim(): boolean
  /** The aim camera is on (sideways drag turns). */
  aimCam(): boolean
  cueBall(): { x: number; y: number; r: number }
  /** The resting cue on screen (tip, butt, radius px) or null. */
  cueOnScreen(): { a: Px; b: Px; r: number } | null
  /** The backward cue axis on screen (unit) and pixels per metre of pull along it. */
  pullAxis(): { back: Px; pxPerM: number }
  /** Pull sensitivity multiplier now (`BREAK_PULL_GAIN` on an 8-ball break's first stroke, else 1; default 1). */
  pullGain?(): number
  cloth(e: { clientX: number; clientY: number }): Vec2 | null
  cueSim(): Vec2
  /** The keyboard / gamepad is drawing the cue: presses are ignored. */
  keysBusy(): boolean
  turn(angle: number, fine: boolean): void
  /** A tap on the cloth/table: point the cue straight at this spot (off-cloth ignored); `ball` is the ball tapped, if any. */
  aimAt?(p: Vec2, ball?: number | null): void
  /** A pull starts; `pxPerM` sets its tap guard (10 px on screen). */
  beginPull(pxPerM: number): void
  pull(metres: number): void
  /** The pull is let go: `atNow` (a finger) strikes with the pull it is on, else with the deepest pull. */
  release(atNow?: boolean): void
  cancel(): void
  /** Ball in hand: a press, drag and release on the cloth place the cue ball (instead of aiming). */
  placing?(): boolean
  /** `p` = the point on the cloth under the pointer (null: off the cloth). */
  place?(p: Vec2 | null, stage: 'down' | 'move' | 'up' | 'cancel'): void
  /** Training: balls can be moved (Alt + drag, or a long press on a ball). */
  canMove?(): boolean
  /** The ball under a screen point (within the touch target), or null. */
  ballAt?(p: Px): number | null
  moveBall?(id: number, p: Vec2 | null, stage: 'down' | 'move' | 'up' | 'cancel'): void
  /** Ball in hand placed and not struck yet: the cue ball can be picked up again. */
  canRepick?(): boolean
  /** Takes the placed cue ball back into the hand (then `placing` is true); false if refused. */
  repick?(): boolean
}

/** A press held this long without moving (ms) on a ball picks it up (training). */
export const LONG_PRESS_MS = 450
/**
 * A press held this long without pulling (ms) on a placed cue ball in hand picks it up again. Longer than the training
 * long press: someone easing the cue back for a soft stroke may hold almost still at first.
 */
export const REPICK_PRESS_MS = 600
/** Movement (px) along the pull axis that makes a press on the placed cue ball a pull, not a pick-up. */
export const REPICK_PULL_PX = 2
/** Movement (px) that makes a press a drag rather than a long press. */
export const LONG_PRESS_SLOP = 8

type Drag =
  | { kind: 'place'; id: number }
  | { kind: 'move'; id: number; ball: number }
  /** `fine`: the pointer id of a second finger resting on the screen (fine while it is down), or null. */
  | {
      kind: 'pull'
      id: number
      from: Px
      last: Px
      /** The drawn pull (shown / struck): filtered on touch so finger jitter cannot make the power jump. */
      pull: number
      /** The unfiltered accumulated pull. */
      raw: number
      back: Px
      pxPerM: number
      touch: boolean
      fine: number | null
      lastT: number
      lastSign: number
      reversals: number
    }
  | { kind: 'turn'; id: number; down: Px; last: Px; lastT: number; lastCloth: Vec2 | null; touch: boolean; turned: boolean }
  | { kind: 'two'; ids: [number, number]; d0: number; start: [Px, Px]; last: [Px, Px]; pinch: boolean }

export function bindPointer(d: PointerDeps, signal?: AbortSignal): { active(): boolean } {
  const { canvas } = d
  const pts = new Map<number, Px>()
  let drag: Drag | null = null
  /** A pending long press: the pointer, where it went down, the ball under it and its timer. */
  let press: { id: number; at: Px; ball: number; timer: number; repick: boolean } | null = null
  /** Touch turn increments below TURN_DEADBAND wait here; opposite jitter cancels out before the aim moves. */
  let turnAccum = 0
  /** Starts a placement drag of the picked-up cue ball for pointer `id` at screen point `at`. */
  const repickDrag = (id: number, at: Px): boolean => {
    if (!d.repick?.()) return false
    drag = { kind: 'place', id }
    d.place?.(d.cloth({ clientX: at.x, clientY: at.y }), 'down')
    return true
  }
  const clearPress = () => {
    if (press) clearTimeout(press.timer)
    press = null
  }
  signal?.addEventListener('abort', clearPress)
  const on = <K extends keyof WindowEventMap>(t: Window | HTMLElement, type: K, f: (e: WindowEventMap[K]) => void) => t.addEventListener(type, f as EventListener, { signal })

  const midOf = (a: Px, b: Px): Px => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
  /** One turn step from screen point `from` to `to` (aim camera: sideways pixels; else round the cue ball on the cloth). */
  function turnStep(from: Px, to: Px, lastCloth: Vec2 | null, fine: boolean, touch = false, dtMs = 16): Vec2 | null {
    const speed = Math.hypot(to.x - from.x, to.y - from.y) / Math.max(4, Math.min(80, dtMs))
    if (d.aimCam()) {
      const gain = touch && !fine ? touchAimGain(speed) : 1
      let angle = -(to.x - from.x) * TURN_PER_PX * gain
      if (touch && !fine) {
        turnAccum += angle
        if (Math.abs(turnAccum) < TURN_DEADBAND) return null
        angle = turnAccum
        turnAccum = 0
      }
      d.turn(angle, fine)
      return null
    }
    const c = d.cloth({ clientX: to.x, clientY: to.y })
    if (c && lastCloth) {
      let angle = angleAround(d.cueSim(), lastCloth, c)
      if (touch && !fine) {
        // attenuate jitter when finger is close to the cue ball and smooth micro-adjustments
        const cb = d.cueBall()
        const distPx = Math.hypot(to.x - cb.x, to.y - cb.y)
        const nearScale = distPx < 64 ? 0.45 + 0.55 * (distPx / 64) : 1
        const speedScale = Math.min(1.15, touchAimGain(speed))
        angle *= nearScale * speedScale
        turnAccum += angle
        if (Math.abs(turnAccum) < TURN_DEADBAND) return c ?? lastCloth
        angle = turnAccum
        turnAccum = 0
      }
      d.turn(angle, fine)
    }
    return c ?? lastCloth
  }

  const grabsCue = (p: Px, touch: boolean): boolean => {
    const ball = d.cueBall()
    if (grabsBall(Math.hypot(p.x - ball.x, p.y - ball.y), ball.r)) return true
    const cue = d.cueOnScreen()
    return cue !== null && segmentDistance(p, cue.a, cue.b) <= Math.max(touch ? TOUCH_CUE_PAD_PX : MIN_TARGET_PX, cue.r)
  }
  /** A pull ends: its resting second finger is let go with it (it does nothing afterwards). */
  const endPull = (held: Drag & { kind: 'pull' }) => {
    if (held.fine !== null) {
      pts.delete(held.fine)
      canvas.releasePointerCapture?.(held.fine)
    }
  }

  on(canvas, 'pointerdown', (e) => {
    const p = { x: e.clientX, y: e.clientY }
    if (e.pointerType === 'mouse' && e.button !== 0) return
    if (!drag && d.placing?.()) {
      // ball in hand: the press puts the cue ball under the pointer, the drag moves it, the release places it
      pts.set(e.pointerId, p)
      canvas.setPointerCapture?.(e.pointerId)
      e.preventDefault()
      drag = { kind: 'place', id: e.pointerId }
      d.place?.(d.cloth(e), 'down')
      return
    }
    // ball in hand placed: a press on the cue ball may pick it up again
    const c0 = d.canRepick?.() && !drag ? d.cueBall() : null
    const onCueBall = c0 !== null && grabsBall(Math.hypot(p.x - c0.x, p.y - c0.y), c0.r)
    if (onCueBall && (e.altKey || !d.canAim())) {
      // Alt + drag, or no cue up to pull (the 8-ball call): the drag moves the cue ball at once
      pts.set(e.pointerId, p)
      canvas.setPointerCapture?.(e.pointerId)
      e.preventDefault()
      if (!repickDrag(e.pointerId, p)) {
        pts.delete(e.pointerId)
        canvas.releasePointerCapture?.(e.pointerId)
      }
      return
    }
    const ball = !drag && d.canMove?.() ? (d.ballAt?.(p) ?? null) : onCueBall ? 0 : null
    if (ball !== null && e.altKey) {
      // training: Alt + drag picks the ball up at once
      pts.set(e.pointerId, p)
      canvas.setPointerCapture?.(e.pointerId)
      e.preventDefault()
      drag = { kind: 'move', id: e.pointerId, ball }
      d.moveBall?.(ball, d.cloth(e), 'down')
      return
    }
    // only accepted pointers are tracked: not while aiming is off, the keys draw the cue, or a non-primary button
    if (!d.canAim() || d.keysBusy()) return
    const isTouch = e.pointerType !== 'mouse'
    if (drag?.kind === 'pull' && drag.touch && isTouch && drag.fine === null && e.pointerId !== drag.id) {
      // a second finger during a touch pull: fine while it rests on the screen, nothing else
      pts.set(e.pointerId, p)
      canvas.setPointerCapture?.(e.pointerId)
      e.preventDefault()
      drag.fine = e.pointerId
      clearPress() // a second finger says: this is a pull, not a long press to pick the ball up
      return
    }
    if (drag && !(drag.kind === 'turn' && pts.size === 1)) return // a third finger, or a finger during a pull
    pts.set(e.pointerId, p)
    canvas.setPointerCapture?.(e.pointerId)
    e.preventDefault()
    if (drag?.kind === 'turn') {
      // a second finger: a two-finger gesture (fine turn, or a pinch left to the zoom)
      const ids = [...pts.keys()] as [number, number]
      const [a, b] = [pts.get(ids[0])!, pts.get(ids[1])!]
      // the first finger counts from where it is now: its turn so far is done
      turnAccum = 0
      drag = { kind: 'two', ids, d0: Math.hypot(a.x - b.x, a.y - b.y), start: [a, b], last: [a, b], pinch: false }
      return
    }
    if (grabsCue(p, isTouch)) {
      const ax = d.pullAxis()
      const g0 = d.pullGain?.() ?? 1
      const gain = Number.isFinite(g0) && g0 > 0 ? Math.min(4, Math.max(0.25, g0)) : 1
      // a touch drag adapts its full pull distance to the room the finger has towards the screen edge along the cue's
      // backward axis, so even a cue pointing out of the screen can be pulled to 100 %; a mouse keeps the fixed mapping.
      // The break gain (P6d) shortens the travel needed for the full pull by the same factor for mouse and touch.
      let pxPerM = ax.pxPerM / gain
      if (isTouch) {
        const full = pullFullForPointer(p, ax.back, window.innerWidth, window.innerHeight, ax.pxPerM * PULL_MAX)
        pxPerM = Math.max(40, full / gain) / PULL_MAX
      }
      const now = e.timeStamp || performance.now()
      drag = {
        kind: 'pull', id: e.pointerId, from: p, last: p, pull: 0, raw: 0, back: ax.back, pxPerM,
        touch: isTouch, fine: null, lastT: now, lastSign: 0, reversals: 0,
      }
      turnAccum = 0
      d.beginPull(pxPerM)
      if (isTouch) haptic(6)
    } else {
      turnAccum = 0
      drag = { kind: 'turn', id: e.pointerId, down: p, last: p, lastT: e.timeStamp || performance.now(), lastCloth: d.cloth(e), touch: isTouch, turned: false }
    }
    if (ball !== null) {
      // training: a long press without moving picks the ball up (the drag it started is dropped); ball in hand: the
      // long press on the placed cue ball picks it up again
      const id = e.pointerId
      const repick = onCueBall && !d.canMove?.()
      press = {
        id,
        at: p,
        ball,
        repick,
        timer: window.setTimeout(() => {
          if (!press || press.id !== id || !drag || drag.kind === 'two' || drag.id !== id) return
          const at = pts.get(id) ?? press.at
          if (press.repick) {
            // ball in hand: the long press picks the placed cue ball up again; the pull it started is dropped first
            // (a pull in progress refuses the pick-up)
            press = null
            if (drag.kind === 'pull') {
              endPull(drag)
              d.cancel()
            }
            if (!d.canRepick?.() || !repickDrag(id, at)) drag = null
            return
          }
          if (drag.kind === 'pull') {
            endPull(drag)
            d.cancel()
          }
          drag = { kind: 'move', id, ball: press.ball }
          press = null
          d.moveBall?.(ball, d.cloth({ clientX: at.x, clientY: at.y }), 'down')
        }, repick ? REPICK_PRESS_MS : LONG_PRESS_MS),
      }
    }
  })

  // on the window: a capture lost on the way must not leave a drag hanging
  on(window, 'pointermove', (e) => {
    if (!pts.has(e.pointerId)) return
    const p = { x: e.clientX, y: e.clientY }
    pts.set(e.pointerId, p)
    if (press && press.id === e.pointerId && Math.hypot(p.x - press.at.x, p.y - press.at.y) > LONG_PRESS_SLOP) clearPress()
    if (!drag) return
    if (drag.kind === 'place') {
      if (e.pointerId === drag.id) d.place?.(d.cloth(e), 'move')
      return
    }
    if (drag.kind === 'move') {
      if (e.pointerId === drag.id) d.moveBall?.(drag.ball, d.cloth(e), 'move')
      return
    }
    if (!d.canAim()) {
      if (drag.kind === 'pull') {
        endPull(drag)
        d.cancel()
      }
      drag = null
      return
    }
    if (drag.kind === 'pull' && e.pointerId === drag.id) {
      const stepPx = (p.x - drag.last.x) * drag.back.x + (p.y - drag.last.y) * drag.back.y
      drag.last = p
      const fine = e.shiftKey || drag.fine !== null
      const prevRaw = drag.raw
      drag.raw = Math.max(0, Math.min(PULL_MAX, drag.raw + (stepPx / drag.pxPerM) * (fine ? FINE : 1)))
      const deltaRaw = drag.raw - prevRaw
      const now = e.timeStamp || performance.now()
      const dt = Math.max(0, (now - drag.lastT) / 1000)
      drag.lastT = now
      // Touch pull stability: deliberate drags and fine adjustments pass straight through; small, fast-changing
      // oscillations (finger tremor) alternate direction and are low-passed heavily instead of jumping the power.
      if (!drag.touch || fine || dt < 0.004) {
        drag.pull = drag.raw
        drag.lastSign = Math.abs(deltaRaw) > 1e-6 ? Math.sign(deltaRaw) : 0
        drag.reversals = 0
      } else if (Math.abs(deltaRaw) >= PULL_FILTER_STEP * PULL_MAX) {
        drag.pull = drag.raw
        drag.lastSign = Math.abs(deltaRaw) > 1e-6 ? Math.sign(deltaRaw) : 0
        drag.reversals = 0
      } else {
        const sign = Math.abs(deltaRaw) > 1e-6 ? Math.sign(deltaRaw) : 0
        if (sign !== 0) {
          if (drag.lastSign !== 0 && sign !== drag.lastSign) drag.reversals = Math.min(5, drag.reversals + 1)
          else drag.reversals = Math.max(0, drag.reversals - 1)
          drag.lastSign = sign
        }
        const alpha = drag.reversals >= 2 ? 0.12 : 0.6
        const diff = drag.raw - drag.pull
        if (Math.abs(diff) > 0.003 * PULL_MAX) drag.pull += diff * alpha
      }
      const m = drag.pull
      // a pull, however slow and small, is a stroke being drawn: the pending pick-up of the cue ball is off (from
      // REPICK_PULL_PX along the pull axis — below that a resting finger's jitter, which must not spoil a long press)
      // (on screen: a fine pull moves the finger as far as a normal one, it only adds less)
      const along = (p.x - drag.from.x) * drag.back.x + (p.y - drag.from.y) * drag.back.y
      if (along >= REPICK_PULL_PX && press?.repick && press.id === e.pointerId) clearPress()
      d.pull(m)
    } else if (drag.kind === 'turn' && e.pointerId === drag.id) {
      const nowT = e.timeStamp || performance.now()
      // A press that stays inside the tap slop is a tap-to-aim candidate: do not rotate yet, so finger jitter on a
      // tap never turns the cue (and the lift points straight at the tapped ball/spot). Crossing the slop starts a drag.
      if (!drag.turned && Math.hypot(p.x - drag.down.x, p.y - drag.down.y) <= TAP_AIM_SLOP) {
        drag.last = p
        drag.lastT = nowT
        return
      }
      drag.turned = true
      const fine = e.shiftKey
      drag.lastCloth = turnStep(drag.last, p, drag.lastCloth, fine, drag.touch, nowT - drag.lastT)
      drag.last = p
      drag.lastT = nowT
    } else if (drag.kind === 'two' && drag.ids.includes(e.pointerId)) {
      const i = drag.ids[0] === e.pointerId ? 0 : 1
      const j = 1 - i
      const other = pts.get(drag.ids[j]!)
      if (!other) return
      const start = drag.start
      const moved = (k: number, q: Px) => Math.hypot(q.x - start[k]!.x, q.y - start[k]!.y)
      const a = i === 0 ? p : other
      const b = i === 0 ? other : p
      if (!drag.pinch && bothMoved(moved(i, p), moved(j, other)) && isPinch(drag.d0, Math.hypot(a.x - b.x, a.y - b.y))) drag.pinch = true
      if (drag.pinch) return // a pinch: the zoom's (not consumed)
      // the other finger resting: this one turns finely; both moving together: their midpoint turns finely
      const from = moved(j, other) <= REST_PX ? drag.last[i]! : midOf(drag.last[0], drag.last[1])
      const to = moved(j, other) <= REST_PX ? p : midOf(a, b)
      turnStep(from, to, d.cloth({ clientX: from.x, clientY: from.y }), true)
      drag.last[i] = p
    }
  })

  const end = (e: PointerEvent, cancelled: boolean) => {
    pts.delete(e.pointerId)
    if (press?.id === e.pointerId) clearPress()
    if (!drag) return
    if (drag.kind === 'place' && e.pointerId === drag.id) {
      drag = null
      d.place?.(d.cloth(e), cancelled ? 'cancel' : 'up')
    } else if (drag.kind === 'move' && e.pointerId === drag.id) {
      const b = drag.ball
      drag = null
      d.moveBall?.(b, d.cloth(e), cancelled ? 'cancel' : 'up')
    } else if (drag.kind === 'pull' && e.pointerId === drag.fine) {
      drag.fine = null // the second finger lifted: normal speed again, the pull keeps its value
    } else if (drag.kind === 'pull' && e.pointerId === drag.id) {
      const held = drag
      drag = null
      endPull(held)
      if (cancelled || !d.canAim()) d.cancel()
      else d.release(held.touch)
    } else if (drag.kind === 'turn' && e.pointerId === drag.id) {
      const from = drag.down
      const tap = !drag.turned && Math.hypot(e.clientX - from.x, e.clientY - from.y) <= TAP_AIM_SLOP
      drag = null
      turnAccum = 0
      if (!cancelled && tap && d.canAim() && d.aimAt) {
        // aim at the spot where the finger went down, not at its final jittered lift point
        const at = d.cloth({ clientX: from.x, clientY: from.y })
        if (at) d.aimAt(at, d.ballAt?.(from) ?? null)
      }
    } else if (drag.kind === 'two' && drag.ids.includes(e.pointerId)) drag = null
  }
  on(window, 'pointerup', (e) => end(e, false))
  on(window, 'pointercancel', (e) => end(e, true))
  // The window lost focus (another app, an alert, a tab switch mid-drag): the pointer's up may never reach this page.
  // Every pointer is let go as by pointercancel, so a re-pick drag does not keep the camera hold and the safe area frozen.
  on(window, 'blur', () => {
    clearPress()
    turnAccum = 0
    const held = drag
    drag = null
    pts.clear()
    if (!held) return
    if (held.kind === 'place') d.place?.(null, 'cancel')
    else if (held.kind === 'move') d.moveBall?.(held.ball, null, 'cancel')
    else if (held.kind === 'pull') {
      endPull(held)
      d.cancel()
    }
  })
  return { active: () => drag !== null }
}
