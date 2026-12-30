import { num, onLang, t, tf } from '../i18n.ts'
import { ELEV_MAX_DEG, elevStep, elevView, SPIN_SAFE_MAX } from '../input/aim.ts'
import { spinDotPercent, spinFromPointer, spinRisk } from './spin-geometry.ts'

/**
 * The spin disc and the elevation slider (bottom right). The disc is the cue ball seen from behind: a tap or a drag
 * sets the tip position (a right, b up): the disc radius is SPIN_MAX (0.6), so the rim is 0.6 and the safe circle
 * (SPIN_SAFE_MAX = 0.48, 80 % of the diameter) is drawn inside as a dark dashed ring; with focus the arrow keys move it
 * and Enter centres it. Inside the safe circle the disc shows no warning at all; towards the rim a CSS variable
 * `--risk` (0…1, see `spinRisk`) drives a deep red rim glow with an inner glow, but only while the disc is being
 * adjusted (pointer drag or arrow keys): release / key-up drops `--risk` back to 0 and the glow fades out in 250 ms;
 * aria-label / title still describe the risk zone and entering it still gives one light haptic tick. The slider sets the cue elevation in degrees (0–71°, ELEV_MAX_DEG); it cannot go below the current
 * minimum (the cue has to clear a rail or a ball), and when that minimum lifts the cue the slider shows it. The thumb
 * and the label always show the elevation the stroke uses; the wish is kept by the session and comes back when the
 * minimum falls again. The ↺ button (top left of the panel) resets the spin and the elevation. Once a controller was
 * used, a line above the panel (`#pad-power`) shows its set power in percent (visibility only, written at rest when it
 * changes).
 */
export interface SpinDeps {
  /** Current spin (a, b) and elevation (sine), the minimum (sine); the controller's power in percent (null: no pad used). */
  read(): { a: number; b: number; elev: number; wish: number; min: number; power?: number | null }
  setSpin(a: number, b: number): void
  /** The wished elevation as a sine. */
  setElev(sine: number): void
  /** Spin to the centre, the elevation back to the default. */
  reset(): void
  spinMax: number
  /** Debug only (`&stickythumb=1`): the old thumb that stays lifted while the slider has focus (the e2e counter variant). */
  stickyThumb?: boolean
}

/** The ↺ glyph: an arc open at the top, its head at the right end pointing back into the gap (drawn in currentColor). */
const RESET_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">'
  + '<path d="M9.61 5.92A7 7 0 1 0 15.5 6.44" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>'
  + '<path d="M13.25 5.14L17.94 4.62L15.14 9.46Z" fill="currentColor" stroke="currentColor" stroke-width="1" stroke-linejoin="round"/></svg>'

const deg = Math.PI / 180
const fmt = (x: number) => num(Math.abs(x), 2)

/** Accessible text of a spin position: "Effet: rechts 0,20, oben 0,10" (or "Mitte"). */
export function spinText(a: number, b: number): string {
  const parts: string[] = []
  if (Math.abs(a) >= 0.005) parts.push(`${t(a > 0 ? 'spin.right' : 'spin.left')} ${fmt(a)}`)
  if (Math.abs(b) >= 0.005) parts.push(`${t(b > 0 ? 'spin.high' : 'spin.low')} ${fmt(b)}`)
  return `${t('spin.label')}: ${parts.length ? parts.join(', ') : t('spin.centre')}`
}

export function createSpinUi(root: HTMLElement, d: SpinDeps): { update(visible: boolean): void } {
  root.innerHTML = ''
  root.hidden = false
  root.classList.add('off')
  const disc = document.createElement('button')
  disc.type = 'button'
  disc.id = 'spin-disc'
  const zoneText = (risk = false) =>
    `${t('spin.safe')} ≤ ${SPIN_SAFE_MAX.toFixed(2)} · ${t('spin.risk')} ${SPIN_SAFE_MAX.toFixed(2)}–${d.spinMax.toFixed(2)}${risk ? ` (${t('spin.riskNow')})` : ''}`
  disc.title = `${t('spin.help')} · ${zoneText()}`
  disc.style.setProperty('--safe', `${(SPIN_SAFE_MAX / d.spinMax) * 100}%`)
  disc.style.setProperty('--risk', '0')
  const ring = document.createElement('span')
  ring.className = 'spin-ring'
  const safe = document.createElement('span')
  safe.className = 'spin-safe'
  const dot = document.createElement('span')
  dot.className = 'spin-dot'
  disc.append(ring, safe, dot)
  const elevBox = document.createElement('label')
  elevBox.className = 'elev'
  const range = document.createElement('input')
  range.type = 'range'
  range.id = 'elev'
  range.min = '0'
  range.max = String(ELEV_MAX_DEG)
  range.step = '1'
  range.setAttribute('aria-label', t('elev.label'))
  range.setAttribute('aria-orientation', 'vertical')
  const out = document.createElement('output')
  out.htmlFor = 'elev'
  elevBox.append(range, out)
  const reset = document.createElement('button')
  reset.type = 'button'
  reset.id = 'spin-reset'
  reset.innerHTML = `<span class="spin-reset-face">${RESET_SVG}</span>`
  const label = () => {
    reset.setAttribute('aria-label', t('spin.reset'))
    reset.title = `${t('spin.reset')} (0)`
  }
  label()
  reset.addEventListener('click', () => {
    d.reset()
    show()
  })
  const power = document.createElement('div')
  power.id = 'pad-power'
  power.className = 'off'
  power.setAttribute('aria-live', 'off')
  root.append(disc, elevBox, reset, power)

  // the disc: the disc radius stands for SPIN_MAX (0.6); the pointer offset maps linearly and clamps onto the rim
  // entering the outer risk band gives one light haptic tick (where supported; silent no-op elsewhere)
  const inRisk = (a: number, b: number) => spinRisk(Math.hypot(a, b), d.spinMax) > 0
  let wasRisk = false
  const buzz = (ms: number) => {
    try {
      navigator.vibrate?.(ms)
    } catch {
      // blocked / unsupported
    }
  }
  const setFrom = (e: PointerEvent) => {
    const r = disc.getBoundingClientRect()
    const rad = r.width / 2
    const { a, b } = spinFromPointer(e.clientX - (r.left + rad), e.clientY - (r.top + rad), rad, d.spinMax)
    const risk = inRisk(a, b)
    if (risk && !wasRisk) buzz(8)
    wasRisk = risk
    d.setSpin(a, b)
  }
  let dragging: number | null = null
  // the red warning is only shown while the disc is being adjusted (drag or arrow keys); on release the CSS transition
  // fades it out (250 ms) because --risk drops back to 0 and the `adjusting` class is removed
  let keyAdjust = false
  let adjusting = false
  const syncAdjusting = () => {
    const on = dragging !== null || keyAdjust
    if (on === adjusting) return
    adjusting = on
    disc.classList.toggle('adjusting', on)
    last = ''
    show()
  }
  disc.addEventListener('pointerdown', (e) => {
    dragging = e.pointerId
    disc.setPointerCapture?.(e.pointerId)
    syncAdjusting()
    setFrom(e)
    e.preventDefault()
  })
  disc.addEventListener('pointermove', (e) => {
    if (dragging === e.pointerId) setFrom(e)
  })
  const stop = (e: PointerEvent) => {
    if (dragging === e.pointerId) {
      dragging = null
      syncAdjusting()
    }
  }
  disc.addEventListener('pointerup', stop)
  disc.addEventListener('pointercancel', stop)
  const endKey = (ev: Event) => {
    const e = ev as KeyboardEvent
    if (!keyAdjust) return
    if (ev.type === 'blur' || e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      keyAdjust = false
      syncAdjusting()
    }
  }
  disc.addEventListener('keyup', endKey)
  disc.addEventListener('blur', endKey)
  disc.addEventListener('keydown', (ev) => {
    const e = ev as KeyboardEvent
    const s = d.read()
    const step = e.shiftKey ? 0.01 : 0.05
    const m: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }
    const v = m[e.key]
    if (v) {
      keyAdjust = true
      syncAdjusting()
      d.setSpin(s.a + v[0], s.b + v[1])
      e.preventDefault()
      e.stopPropagation() // not the aim keys
    } else if (e.key === 'Enter') {
      keyAdjust = false
      syncAdjusting()
      d.setSpin(0, 0)
      e.preventDefault()
    }
  })
  // keys step from the wish (elevStep), not from the thumb: with the cue lifted the thumb shows the minimum
  range.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    const next = elevStep(e.key, d.read().wish)
    if (next === null) return
    e.preventDefault()
    d.setElev(next)
    last = ''
    show()
  })
  range.addEventListener('input', () => {
    d.setElev(Math.sin(Number(range.value) * deg))
    // the slider snaps back up to the minimum at once: the thumb moved, so the cached picture no longer holds
    last = ''
    show()
  })

  let last = ''
  /** The power percent the line shows (null: no pad used). */
  let shownPower: number | null = null
  onLang(() => {
    disc.title = `${t('spin.help')} · ${zoneText()}`
    range.setAttribute('aria-label', t('elev.label'))
    label()
    last = ''
  })
  function show(): void {
    const s = d.read()
    const { deg: e, minDeg: min, raised } = elevView(s.elev, s.wish, s.min)
    const pw = s.power ?? null
    const riskVal = spinRisk(Math.hypot(s.a, s.b), d.spinMax)
    const risk = riskVal > 0
    // inside the safe circle --risk is 0; in the risk band it is only shown while adjusting (drag / arrow keys)
    const shownRisk = adjusting ? riskVal : 0
    const key = `${s.a.toFixed(3)}|${s.b.toFixed(3)}|${e}|${min}|${raised}|${pw}|${riskVal.toFixed(3)}|${adjusting ? 1 : 0}`
    if (key === last) return
    last = key
    const at = spinDotPercent(s.a, s.b, d.spinMax)
    dot.style.left = `${at.left}%`
    dot.style.top = `${at.top}%`
    const text = spinText(s.a, s.b)
    disc.style.setProperty('--risk', shownRisk.toFixed(3))
    disc.classList.toggle('risk', risk)
    disc.dataset.zone = risk ? 'risk' : 'safe'
    disc.title = `${t('spin.help')} · ${zoneText(risk)}`
    disc.setAttribute('aria-label', `${text}. ${zoneText(risk)}. ${t('spin.help')}`)
    // the thumb is the elevation the stroke uses, like the label (the old one stayed lifted while focused: debug only)
    if (!d.stickyThumb || document.activeElement !== range || Number(range.value) < min) range.value = String(e)
    range.style.setProperty('--min', `${(min / ELEV_MAX_DEG) * 100}%`)
    range.setAttribute('aria-valuemin', String(min)) // the live minimum: below it the slider snaps back
    range.setAttribute('aria-valuetext', `${e}°${raised ? `, ${t('elev.raised')}` : ''}`)
    out.textContent = `${e}°`
    elevBox.classList.toggle('raised', raised)
    elevBox.title = raised ? t('elev.raised') : t('elev.label')
    shownPower = pw
    if (pw !== null) {
      power.textContent = tf('pad.power', { p: String(pw) })
      power.setAttribute('aria-label', tf('pad.powerLabel', { p: String(pw) }))
      power.classList.toggle('idle', pw === 0)
    }
  }

  return {
    update(visible: boolean): void {
      root.classList.toggle('off', !visible)
      // the ↺ follows the same rule as key 0: only while aiming (visibility only, the DOM rule during a stroke)
      reset.classList.toggle('off', !visible)
      if (visible) show()
      // a class toggle to the state it has is no DOM change: once per frame is free
      power.classList.toggle('off', !visible || shownPower === null)
    },
  }
}
