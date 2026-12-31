import { onLang, t } from '../i18n.ts'

/**
 * The aiming scale (bottom centre): a fine degree ruler with 1°/5°/10° ticks, a precise numeric angle readout and
 * left/right nudge buttons. Drag the ruler for 0.06°/px micro-aiming, tap a chevron for 0.2° steps (hold to repeat).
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
/** Ruler zoom: one degree is this many CSS pixels on the strip. */
const PX_PER_DEG = 5.5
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
  ruler.setAttribute('aria-orientation', 'horizontal')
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

  // Ruler drag: relative, 0.06° per CSS px, independent of the strip's zoom.
  let dragId: number | null = null
  let lastX = 0
  ruler.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    dragId = e.pointerId
    lastX = e.clientX
    ruler.setPointerCapture?.(e.pointerId)
    e.preventDefault()
  })
  ruler.addEventListener('pointermove', (e) => {
    if (dragId !== e.pointerId) return
    const dx = e.clientX - lastX
    lastX = e.clientX
    if (dx !== 0) d.nudge(-dx * AIM_DRAG_DEG_PER_PX)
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
    const center = cssW / 2
    const half = cssW / 2 / PX_PER_DEG
    const lo = Math.floor(deg - half) - 1
    const hi = Math.ceil(deg + half) + 1
    ctx.font = '600 9px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'top'
    for (let k = lo; k <= hi; k++) {
      const x = center + (k - deg) * PX_PER_DEG
      if (x < -10 || x > cssW + 10) continue
      const major = k % 5 === 0
      const ten = k % 10 === 0
      ctx.strokeStyle = major ? 'rgba(246,241,230,.9)' : 'rgba(246,241,230,.36)'
      ctx.lineWidth = major ? 1.4 : 1
      ctx.beginPath()
      ctx.moveTo(x, 0)
      ctx.lineTo(x, ten ? 12 : major ? 9 : 5)
      ctx.stroke()
      if (ten && x > 16 && x < cssW - 16) {
        const label = ((k % 360) + 360) % 360
        ctx.fillStyle = 'rgba(246,241,230,.68)'
        ctx.fillText(`${label}°`, x, 14)
      }
    }
    // centre hairline and gold pointer
    ctx.strokeStyle = '#f0c27a'
    ctx.lineWidth = 1.4
    ctx.beginPath()
    ctx.moveTo(center, 0)
    ctx.lineTo(center, cssH - 9)
    ctx.stroke()
    ctx.fillStyle = '#f0c27a'
    ctx.beginPath()
    ctx.moveTo(center - 5, cssH)
    ctx.lineTo(center + 5, cssH)
    ctx.lineTo(center, cssH - 7)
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
