import { t } from '../i18n.ts'
import { txt } from './retext.ts'

/** Portrait phones (touch, narrow): the only devices that see the landscape tip and try a lock. */
export const ROTATE_QUERY = '(orientation: portrait) and (pointer: coarse) and (max-width: 700px)'

/**
 * Pure rule behind the Play-button lock: only a touch phone held upright and at most 700 px wide.
 * Desktop (no coarse pointer) and landscape phones never try to lock or enter fullscreen.
 */
export function shouldLockLandscape(o: { touch: boolean; width: number; height: number }): boolean {
  return o.touch && o.width <= 700 && o.height > o.width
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
  /** Play pressed (a real click): on a portrait touch phone ask for fullscreen, then lock landscape. */
  enterGame(): void
  /** Back to the start menu: release the orientation lock and leave a fullscreen we entered. */
  leaveGame(): void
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

/**
 * The landscape hint for portrait phones (a non-blocking top pill) plus the best-effort landscape lock on Play.
 * Everything browser-specific is silent: where fullscreen or orientation.lock is missing (iOS Safari in a tab), the
 * game simply stays in portrait with the tip. Desktop and native app shell never call any of it.
 */
export function createRotateHint(o: { menuOpen: () => boolean }): RotateController {
  const root = document.getElementById('rotate-hint')
  const label = document.getElementById('rotate-text')
  if (label) txt(label, () => t('rotate.text'))
  const mq = window.matchMedia(ROTATE_QUERY)
  let inMenu = o.menuOpen()
  let lockWanted = false
  let locked = false
  let enteredFullscreen = false
  let pointerRetried = false

  const touchPhone = (): boolean => window.matchMedia('(pointer: coarse)').matches && window.innerWidth <= 700
  const isFullscreen = (): boolean => {
    const d = document as WebkitDoc
    return !!(d.fullscreenElement || d.webkitFullscreenElement)
  }
  /** The in-game pill: shown while the phone is upright (and no lock succeeded). Menu has its own inline tip. */
  const sync = (): void => {
    if (!root) return
    const show = mq.matches && !locked && !inMenu
    root.hidden = !show
    root.setAttribute('aria-hidden', show ? 'false' : 'true')
  }
  const tryLock = (): void => {
    if (locked) return
    try {
      const so = (screen as Screen & { orientation?: OrientationLike }).orientation
      if (!so || typeof so.lock !== 'function') return
      const p = so.lock('landscape')
      if (p && typeof (p as Promise<void>).then === 'function') {
        ;(p as Promise<void>).then(
          () => {
            locked = true
            sync()
          },
          () => {
            /* rejected (needs fullscreen / gesture / unsupported): keep the tip, stay playable */
          },
        )
      } else {
        locked = true
        sync()
      }
    } catch {
      /* unsupported or blocked: silent fallback to the non-blocking tip */
    }
  }
  const afterFullscreen = (): void => {
    if (!lockWanted || locked) return
    if (isFullscreen()) enteredFullscreen = true
    tryLock()
  }
  const requestFullscreenThenLock = (): void => {
    const el = document.documentElement as WebkitEl
    let req: (() => Promise<void> | void) | undefined
    try {
      req = el.requestFullscreen ?? el.webkitRequestFullscreen
    } catch {
      req = undefined
    }
    if (!req) {
      tryLock()
      return
    }
    try {
      const r = req.call(el)
      if (r && typeof (r as Promise<void>).then === 'function') {
        ;(r as Promise<void>).then(afterFullscreen, () => {
          if (lockWanted && !locked) tryLock()
        })
      } else afterFullscreen()
    } catch {
      if (lockWanted && !locked) tryLock()
    }
  }

  const onPointer = (): void => {
    if (inMenu || !lockWanted || locked || pointerRetried) return
    if (!mq.matches || !touchPhone()) return
    pointerRetried = true
    // second gesture inside the game: retry fullscreen (if it never took) and the lock once
    if (!isFullscreen() && !enteredFullscreen) requestFullscreenThenLock()
    else tryLock()
  }
  const onFsChange = (): void => {
    if (isFullscreen()) {
      if (!inMenu) enteredFullscreen = true
      if (lockWanted && !locked) tryLock()
    } else {
      enteredFullscreen = false
      if (locked) {
        locked = false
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
      sync()
    },
    enterGame() {
      if (!shouldLockLandscape({ touch: touchPhone(), width: window.innerWidth, height: window.innerHeight })) return
      lockWanted = true
      locked = false
      pointerRetried = false
      requestFullscreenThenLock()
    },
    leaveGame() {
      lockWanted = false
      pointerRetried = false
      locked = false
      try {
        const so = (screen as Screen & { orientation?: OrientationLike }).orientation
        if (so && typeof so.unlock === 'function') so.unlock()
      } catch {
        /* no orientation API: nothing to unlock */
      }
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
