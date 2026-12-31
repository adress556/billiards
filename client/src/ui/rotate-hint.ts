import { t } from '../i18n.ts'
import { txt } from './retext.ts'
import type { OrientPref } from './settings.ts'

/** Portrait phones (touch, narrow): the only devices that see the landscape tip and try a lock. */
export const ROTATE_QUERY = '(orientation: portrait) and (pointer: coarse) and (max-width: 700px)'

export type Orient = 'landscape' | 'portrait'

/**
 * Pure rule behind the Play-button lock: only a touch phone held upright and at most 700 px wide.
 * Desktop (no coarse pointer) and landscape phones never try to lock or enter fullscreen.
 */
export function shouldLockLandscape(o: { touch: boolean; width: number; height: number }): boolean {
  return o.touch && o.width <= 700 && o.height > o.width
}

/** The screen orientation shown by the toggle button (landscape when wider than tall). */
export function currentOrientation(width: number, height: number): Orient {
  return width > height ? 'landscape' : 'portrait'
}

/** The orientation an explicit toggle asks for: the other one. */
export function nextOrientation(current: Orient): Orient {
  return current === 'landscape' ? 'portrait' : 'landscape'
}

/**
 * What Play asks for, respecting the stored preference (`orient`):
 * - `auto`: the old default — a touch phone held upright asks for landscape;
 * - `portrait`: never locks (the person chose to play upright);
 * - `landscape`: any touch phone (upright or already sideways, up to 700 px on its short side) asks for landscape.
 * Desktop (no touch) never locks.
 */
export function playLockTarget(pref: OrientPref, o: { touch: boolean; width: number; height: number }): Orient | null {
  if (!o.touch || pref === 'portrait') return null
  if (pref === 'landscape') return o.width <= 700 || o.height <= 500 ? 'landscape' : null
  return shouldLockLandscape(o) ? 'landscape' : null
}

type WebkitDoc = Document & {
  webkitFullscreenElement?: Element | null
  webkitExitFullscreen?: () => Promise<void> | void
}
type WebkitEl = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void }
type OrientationLike = { lock?: (o: string) => Promise<void> | void; unlock?: () => void }

export interface RotateController {
  /** Start menu open (true) or in game (false): picks the tip text and whether the top pill shows. */
  setMenu(open: boolean): void
  /** Play pressed (a real click): ask for the orientation the settings allow (see `playLockTarget`). */
  enterGame(): void
  /** Back to the start menu: release the orientation lock and leave a fullscreen we entered. */
  leaveGame(): void
  /** The stored preference (settings `orient`): Play respects it. */
  setPref(pref: OrientPref): void
  /**
   * The orientation button: request `target` (fullscreen, then lock; unlock first). Resolves false where the
   * browser cannot lock the orientation (no API, rejected, not fullscreen-capable) — never throws.
   */
  request(target: Orient): Promise<boolean>
}

let controller: RotateController | null = null

/** Called from the Play button's click handler (still inside the user gesture). Never throws, never blocks. */
export function forceLandscapeOnPlay(): void {
  controller?.enterGame()
}

/** The small "landscape is nicer" pill at the top of the start menu; hidden by CSS outside portrait phones. */
export function menuRotateTip(): HTMLElement | null {
  if (!controller) return null
  const tip = document.createElement('p')
  tip.className = 'rotate-tip'
  txt(tip, () => t('rotate.title'))
  return tip
}

const orientationApi = (): OrientationLike | null => {
  try {
    const so = (screen as Screen & { orientation?: OrientationLike }).orientation
    return so && typeof so.lock === 'function' ? so : null
  } catch {
    return null
  }
}

/**
 * The landscape hint for portrait phones (a non-blocking top pill), the best-effort lock on Play and the manual
 * orientation switch of the top-right button. Everything browser-specific is silent: where fullscreen or
 * orientation.lock is missing (iOS Safari in a tab, many desktop browsers) the game simply stays as it is with the tip;
 * `request` resolves false so the caller can show a non-blocking note. Desktop and the native app shell never call any of it.
 */
export function createRotateHint(o: { menuOpen: () => boolean }): RotateController {
  const root = document.getElementById('rotate-hint')
  const label = document.getElementById('rotate-text')
  if (label) txt(label, () => t('rotate.text'))
  const mq = window.matchMedia(ROTATE_QUERY)
  let inMenu = o.menuOpen()
  let pref: OrientPref = 'auto'
  let wanted: Orient | null = null
  let locked = false
  let lockedTarget: Orient | null = null
  let locking: { target: Orient; promise: Promise<boolean> } | null = null
  let enteredFullscreen = false
  let pointerRetried = false

  const isTouchPhone = (): boolean => window.matchMedia('(pointer: coarse)').matches && Math.min(window.innerWidth, window.innerHeight) <= 700
  const isFullscreen = (): boolean => {
    const d = document as WebkitDoc
    return !!(d.fullscreenElement || d.webkitFullscreenElement)
  }
  const unlock = (): void => {
    try {
      const so = (screen as Screen & { orientation?: OrientationLike }).orientation
      if (so && typeof so.unlock === 'function') so.unlock()
    } catch {
      /* no orientation API: nothing to unlock */
    }
  }
  /** The in-game pill: shown while the phone is upright (and no lock succeeded, and the person did not pick portrait). */
  const sync = (): void => {
    if (!root) return
    const show = mq.matches && !locked && !inMenu && wanted !== 'portrait'
    root.hidden = !show
    root.setAttribute('aria-hidden', show ? 'false' : 'true')
  }
  const tryLock = (target: Orient): Promise<boolean> => {
    if (locked && lockedTarget === target) return Promise.resolve(true)
    if (locking && locking.target === target) return locking.promise
    const so = orientationApi()
    if (!so) return Promise.resolve(false)
    // some browsers reject a lock while another lock is still held: release first
    unlock()
    let promise: Promise<boolean>
    try {
      const p = so.lock!(target)
      if (p && typeof (p as Promise<void>).then === 'function') {
        promise = (p as Promise<void>).then(
          () => {
            locking = null
            locked = true
            lockedTarget = target
            sync()
            return true
          },
          () => {
            locking = null
            if (lockedTarget === target) {
              locked = false
              lockedTarget = null
            }
            sync()
            return false
          },
        )
      } else {
        locked = true
        lockedTarget = target
        sync()
        return Promise.resolve(true)
      }
    } catch {
      locked = false
      lockedTarget = null
      sync()
      return Promise.resolve(false)
    }
    locking = { target, promise }
    return promise
  }
  const requestFullscreenThenLock = (target: Orient): Promise<boolean> => {
    const el = document.documentElement as WebkitEl
    let req: (() => Promise<void> | void) | undefined
    try {
      req = el.requestFullscreen ?? el.webkitRequestFullscreen
    } catch {
      req = undefined
    }
    if (!req) return tryLock(target)
    return new Promise<boolean>((resolve) => {
      let done = false
      const finish = (ok: boolean): void => {
        if (done) return
        done = true
        resolve(ok)
      }
      const after = (): void => {
        if (isFullscreen()) enteredFullscreen = true
        tryLock(target).then(finish, () => finish(false))
      }
      try {
        const r = req!.call(el)
        if (r && typeof (r as Promise<void>).then === 'function') {
          ;(r as Promise<void>).then(after, () => {
            tryLock(target).then(finish, () => finish(false))
          })
        } else after()
      } catch {
        tryLock(target).then(finish, () => finish(false))
      }
    })
  }

  const onPointer = (): void => {
    if (inMenu || !wanted || locked || pointerRetried) return
    if (!isTouchPhone()) return
    pointerRetried = true
    // second gesture inside the game: retry fullscreen (if it never took) and the lock once
    if (!isFullscreen() && !enteredFullscreen) void requestFullscreenThenLock(wanted)
    else void tryLock(wanted)
  }
  const onFsChange = (): void => {
    if (isFullscreen()) {
      if (!inMenu) enteredFullscreen = true
      if (wanted && !locked) void tryLock(wanted)
    } else {
      enteredFullscreen = false
      if (locked) {
        locked = false
        lockedTarget = null
        sync()
      }
    }
  }
  const onMq = (): void => sync()

  document.addEventListener('fullscreenchange', onFsChange)
  document.addEventListener('webkitfullscreenchange', onFsChange)
  window.addEventListener('pointerdown', onPointer, true)
  if (typeof mq.addEventListener === 'function') mq.addEventListener('change', onMq)
  else if (typeof mq.addListener === 'function') mq.addListener(onMq)
  window.addEventListener('resize', onMq)

  controller = {
    setMenu(open: boolean) {
      inMenu = open
      if (open) {
        wanted = null
        if (locked) {
          locked = false
          lockedTarget = null
        }
      }
      sync()
    },
    setPref(p: OrientPref) {
      pref = p
    },
    enterGame() {
      const target = playLockTarget(pref, { touch: isTouchPhone(), width: window.innerWidth, height: window.innerHeight })
      if (!target) {
        wanted = null
        if (locked) {
          locked = false
          lockedTarget = null
        }
        sync()
        return
      }
      if (wanted === target && (locked || locking)) return
      wanted = target
      locked = false
      lockedTarget = null
      pointerRetried = false
      void requestFullscreenThenLock(target)
    },
    async request(target: Orient) {
      if (!orientationApi()) {
        // no orientation lock here: never pretend, release what might be held and let the caller show a note
        wanted = null
        locked = false
        lockedTarget = null
        unlock()
        sync()
        return false
      }
      wanted = target
      locked = false
      lockedTarget = null
      pointerRetried = false
      const ok = await requestFullscreenThenLock(target)
      if (!ok) {
        wanted = null
        locked = false
        lockedTarget = null
        unlock()
      }
      sync()
      return ok
    },
    leaveGame() {
      wanted = null
      pointerRetried = false
      locked = false
      lockedTarget = null
      unlock()
      try {
        const d = document as WebkitDoc
        if (enteredFullscreen && (d.fullscreenElement || d.webkitFullscreenElement)) {
          const exit = d.exitFullscreen ?? d.webkitExitFullscreen
          const r = exit?.call(d)
          if (r && typeof (r as Promise<void>).catch === 'function') (r as Promise<void>).catch(() => {})
        }
      } catch {
        /* exiting fullscreen failed: stay quiet */
      }
      enteredFullscreen = false
      sync()
    },
  }
  sync()
  return controller
}
