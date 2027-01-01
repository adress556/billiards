import { onLang, t } from '../i18n.ts'

/**
 * The aiming scale (right edge, vertical): a fine degree ruler with 1°/5°/10° ticks, a precise numeric angle readout
 * and nudge buttons. Drag the ruler up/down for 0.06°/px micro-aiming, tap a chevron for 0.2° steps (hold to repeat).
 * Coarse turns are a tap on the table (input/pointer.ts `aimAt`), so this widget is only for precise pocket-line work.
 */
export interface AimScaleDeps {
  /** Current aim direction in radians (sim space) and whether the magnetic detent currently holds. */
  read(): { angle: number; snapped?: boolean }
  /** Turns the aim by `deg` degrees; positive = left on screen, negative = right. */
  nudge(deg: number): void
}

/** One tap of a chevron. */
export const AIM_STEP_DEG = 0.2
/** Ruler drag sensitivity: one CSS pixel is 0.06° (1° needs ~17 px of drag). */
export const AIM_DRAG_DEG_PER_PX = 0.06
/** Ruler drag commits a nudge only after this many degrees were accumulated (2 px at 0.06°/px): a resting finger's jitter cancels. */
export const AIM_DRAG_COMMIT_DEG = 0.12
/** Ruler zoom: one degree is this many CSS pixels on the vertical strip. */
const PX_PER_DEG = 4.8
const CHEVRON_L = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M14.5 5.5L8 12l6.5 6.5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>'
const CHEVRON_R = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M9.5 5.5L16 12l-6.5 6.5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>'

const normDeg = (rad: number): number => {
  const d = ((rad * 180) / Math.PI) % 360
  return d < 0 ? d + 360 : d
}

export function createAimScale(root: HTMLElement, d: AimScaleDeps): { update(visible: boolean): void } {
  root.innerHTML = ''
  root.hidden = false
  root.classList.add('off')

  const top = document.createElement('div')
  top.className = 'aim-top'
  const out = document.createElement('output')
  out.id = 'aim-angle'
  const snap = document.createElement('span')
  snap.id = 'aim-snap'
  snap.className = 'off'
  snap.textContent = t('aim.snapped')
  top.append(out, snap)

  const left = document.createElement('button')
  left.type = 'button'
  left.id = 'aim-left'
  left.className = 'aim-nudge'
  left.innerHTML = CHEVRON_L
  const right = document.createElement('button')
  right.type = 'button'
  right.id = 'aim-right'
  right.className = 'aim-nudge'
  right.innerHTML = CHEVRON_R

  const ruler = document.createElement('div')
  ruler.id = 'aim-ruler'
  ruler.setAttribute('role', 'slider')
  ruler.setAttribute('tabindex', '0')
  ruler.setAttribute('aria-orientation', 'vertical')
  const canvas = document.createElement('canvas')
  canvas.id = 'aim-ruler-canvas'
  ruler.append(canvas)
  root.append(top, left, ruler, right)

  let lastKey = ''
  const labels = () => {
    const step = String(AIM_STEP_DEG)
    left.setAttribute('aria-label', `${t('aim.left')} ${step}°`)
    left.title = `${t('aim.left')} ${step}°`
    right.setAttribute('aria-label', `${t('aim.right')} ${step}°`)
    right.title = `${t('aim.right')} ${step}°`
    ruler.setAttribute('aria-label', t('aim.scale'))
    ruler.title = t('aim.scaleHelp')
    snap.textContent = t('aim.snapped')
    snap.title = t('aim.snapped')
  }
  labels()
  onLang(() => {
    labels()
    lastKey = ''
    show()
  })

  // Chevron buttons: one step on press, repeat while held (starting after a short pause).
  const hold = (btn: HTMLButtonElement, dir: 1 | -1) => {
    let startTimer = 0
    let repeatTimer = 0
    let held = false
    const stop = () => {
      held = false
      clearTimeout(startTimer)
      clearInterval(repeatTimer)
    }
    btn.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return
      e.preventDefault()
      stop()
      held = true
      btn.setPointerCapture?.(e.pointerId)
      d.nudge(dir * AIM_STEP_DEG)
      startTimer = window.setTimeout(() => {
        repeatTimer = window.setInterval(() => {
          if (held) d.nudge(dir * AIM_STEP_DEG)
        }, 45)
      }, 260)
    })
    btn.addEventListener('pointerup', stop)
    btn.addEventListener('pointercancel', stop)
    btn.addEventListener('lostpointercapture', stop)
    btn.addEventListener('blur', stop)
    btn.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return
      e.preventDefault()
      e.stopPropagation()
      d.nudge(dir * AIM_STEP_DEG)
    })
  }
  hold(left, 1)
  hold(right, -1)

  // Ruler drag: vertical, relative, 0.06° per CSS px, independent of the strip's zoom. Dragging up turns left
  // (positive nudge, ticks then scroll down under the fixed gold pointer), dragging down turns right. Sub-commit
  // movement waits in dragAccum, so a finger resting on the strip with ±1 px tremor does not wiggle the aim line.
  let dragId: number | null = null
  let lastY = 0
  let dragAccum = 0
  ruler.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    dragId = e.pointerId
    lastY = e.clientY
    dragAccum = 0
    ruler.setPointerCapture?.(e.pointerId)
    e.preventDefault()
  })
  ruler.addEventListener('pointermove', (e) => {
    if (dragId !== e.pointerId) return
    const dy = e.clientY - lastY
    lastY = e.clientY
    if (dy === 0) return
    dragAccum += -dy * AIM_DRAG_DEG_PER_PX
    if (Math.abs(dragAccum) >= AIM_DRAG_COMMIT_DEG) {
      d.nudge(dragAccum)
      dragAccum = 0
    }
  })
  const endDrag = (e: PointerEvent) => {
    if (dragId === e.pointerId) dragId = null
  }
  ruler.addEventListener('pointerup', endDrag)
  ruler.addEventListener('pointercancel', endDrag)
  ruler.addEventListener('lostpointercapture', () => {
    dragId = null
  })
  ruler.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    const step = e.shiftKey ? 0.05 : AIM_STEP_DEG
    if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault()
      e.stopPropagation()
      d.nudge(step)
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault()
      e.stopPropagation()
      d.nudge(-step)
    }
  })

  function draw(deg: number, cssW: number, cssH: number): void {
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const w = Math.max(1, Math.round(cssW * dpr))
    const h = Math.max(1, Math.round(cssH * dpr))
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, cssW, cssH)
    const center = cssH / 2
    const half = cssH / 2 / PX_PER_DEG
    const lo = Math.floor(deg - half) - 1
    const hi = Math.ceil(deg + half) + 1
    ctx.font = '600 8.5px system-ui, sans-serif'
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    for (let k = lo; k <= hi; k++) {
      const y = center - (k - deg) * PX_PER_DEG
      if (y < -10 || y > cssH + 10) continue
      const major = k % 5 === 0
      const ten = k % 10 === 0
      const len = ten ? Math.min(12, cssW * 0.26) : major ? 8 : 5
      ctx.strokeStyle = major ? 'rgba(250,246,236,.94)' : 'rgba(250,246,236,.5)'
      ctx.lineWidth = major ? 1.35 : 1
      ctx.beginPath()
      ctx.moveTo(0, y)
      ctx.lineTo(len, y)
      ctx.stroke()
      if (ten && y > 7 && y < cssH - 7) {
        const label = ((k % 360) + 360) % 360
        ctx.fillStyle = 'rgba(250,246,236,.78)'
        ctx.fillText(`${label}°`, len + 3, y)
      }
    }
    // fixed gold pointer on the left edge, pointing right at the current angle; a soft hairline carries it across
    ctx.strokeStyle = 'rgba(240,194,122,.32)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(0, center)
    ctx.lineTo(cssW, center)
    ctx.stroke()
    const tip = Math.min(11, cssW * 0.3)
    ctx.fillStyle = '#f3c76e'
    ctx.beginPath()
    ctx.moveTo(0, center - 5)
    ctx.lineTo(tip, center - 5)
    ctx.lineTo(tip + 5, center)
    ctx.lineTo(tip, center + 5)
    ctx.lineTo(0, center + 5)
    ctx.closePath()
    ctx.fill()
  }

  function show(): void {
    const s = d.read()
    const deg = normDeg(s.angle)
    const cssW = canvas.clientWidth
    const cssH = canvas.clientHeight
    const key = `${deg.toFixed(2)}|${s.snapped ? 1 : 0}|${cssW}x${cssH}`
    if (key === lastKey) return
    lastKey = key
    out.textContent = `${deg.toFixed(1)}°`
    ruler.setAttribute('aria-valuemin', '0')
    ruler.setAttribute('aria-valuemax', '360')
    ruler.setAttribute('aria-valuenow', deg.toFixed(1))
    ruler.setAttribute('aria-valuetext', `${deg.toFixed(1)}°${s.snapped ? ` · ${t('aim.snapped')}` : ''}`)
    snap.classList.toggle('off', !s.snapped)
    if (cssW > 0 && cssH > 0) draw(deg, cssW, cssH)
  }

  return {
    update(visible: boolean): void {
      root.classList.toggle('off', !visible)
      if (visible) show()
    },
  }
}
