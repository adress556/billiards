import { deviceClass } from '../app/device.ts'
import { t } from '../i18n.ts'
import { txt } from './retext.ts'

/** Portrait phones (touch, narrow): the layer asks to turn the device sideways. */
export const ROTATE_QUERY = '(orientation: portrait) and (pointer: coarse) and (max-width: 700px)'
/** "Continue in portrait" holds for the rest of this tab session. */
const ROTATE_OK_KEY = 'billard-rotate-ok'

/**
 * The landscape-first hint: a phone held upright (portrait, touch, ≤ 700 px) sees an overlay asking to rotate;
 * "Continue in portrait" dismisses it for this session and the portrait layout works as before.
 * In fullscreen / the installed app the first touch also asks for a landscape lock (kept quiet where unsupported).
 */
export function createRotateHint(): void {
  const root = document.getElementById('rotate-hint')
  if (!root) return
  const title = document.getElementById('rotate-title')
  const text = document.getElementById('rotate-text')
  const btn = document.getElementById('rotate-continue')
  if (title) txt(title, () => t('rotate.title'))
  if (text) txt(text, () => t('rotate.text'))
  if (btn) txt(btn, () => t('rotate.continue'))

  let dismissed = false
  try {
    dismissed = sessionStorage.getItem(ROTATE_OK_KEY) === '1'
  } catch {
    /* storage blocked: remember in memory only */
  }
  const mq = window.matchMedia(ROTATE_QUERY)
  const sync = (): void => {
    const show = mq.matches && !dismissed
    root.hidden = !show
    root.setAttribute('aria-hidden', show ? 'false' : 'true')
    if (show && btn) btn.focus({ preventScroll: true })
  }
  btn?.addEventListener('click', () => {
    dismissed = true
    try {
      sessionStorage.setItem(ROTATE_OK_KEY, '1')
    } catch {
      /* private mode without storage: the overlay stays closed until reload */
    }
    sync()
  })
  if (typeof mq.addEventListener === 'function') mq.addEventListener('change', sync)
  else if (typeof mq.addListener === 'function') mq.addListener(sync)
  sync()
  bindOrientationLock()
}

/** Whether the page runs as an installed app or in fullscreen (where an orientation lock is allowed). */
function isStandalone(): boolean {
  const nav = navigator as Navigator & { standalone?: boolean }
  return (
    document.fullscreenElement !== null ||
    window.matchMedia('(display-mode: fullscreen)').matches ||
    window.matchMedia('(display-mode: standalone)').matches ||
    nav.standalone === true
  )
}

/** On a phone in fullscreen / installed mode: the first gesture asks for landscape once; failures stay silent. */
function bindOrientationLock(): void {
  if (typeof navigator === 'undefined' || deviceClass(navigator) !== 'phone') return
  if (!window.matchMedia('(pointer: coarse)').matches) return
  const tryLock = (): boolean => {
    if (!isStandalone()) return false
    try {
      const so = screen.orientation as unknown as { lock?: (o: string) => Promise<void> } | undefined
      if (!so || typeof so.lock !== 'function') return true
      const p = so.lock('landscape')
      if (p && typeof p.catch === 'function') p.catch(() => {})
    } catch {
      /* unsupported (iOS Safari): stay as it is */
    }
    return true
  }
  const once = (): void => {
    if (!tryLock()) return
    window.removeEventListener('pointerdown', once, true)
    window.removeEventListener('keydown', once, true)
  }
  window.addEventListener('pointerdown', once, true)
  window.addEventListener('keydown', once, true)
}
