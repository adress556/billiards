import { describe, expect, it } from 'vitest'
import { confirmEnabled, confirmOutcome, placeRelease } from '../../client/src/game/place-confirm.ts'

describe('two-step ball in hand (touch screens)', () => {
  it('releasing a valid drag only previews on a touch screen; a mouse release commits at once; an invalid spot is refused', () => {
    expect(placeRelease(true, true)).toBe('preview')
    expect(placeRelease(false, true)).toBe('commit')
    expect(placeRelease(true, false)).toBe('reject')
    expect(placeRelease(false, false)).toBe('reject')
  })
  it('the confirm button is enabled only with two-step placing on and a valid preview', () => {
    const base = { twoStep: true, placing: true, previewValid: true, pointerGood: true }
    expect(confirmEnabled(base)).toBe(true)
    expect(confirmEnabled({ ...base, twoStep: false })).toBe(false)
    expect(confirmEnabled({ ...base, placing: false })).toBe(false)
    expect(confirmEnabled({ ...base, previewValid: false })).toBe(false) // an invalid / overlapping spot: disabled
    expect(confirmEnabled({ ...base, pointerGood: false })).toBe(false)
  })
  it('the button hides while the ball is dragged and before the first interaction; it shows after the release', () => {
    const base = { twoStep: true, placing: true, previewValid: true, pointerGood: true }
    expect(confirmEnabled({ ...base, dragging: true, hasInteracted: true })).toBe(false) // held: hidden
    expect(confirmEnabled({ ...base, dragging: false, hasInteracted: false })).toBe(false) // entering the phase: hidden
    expect(confirmEnabled({ ...base, dragging: true, hasInteracted: false })).toBe(false)
    expect(confirmEnabled({ ...base, dragging: false, hasInteracted: true })).toBe(true) // after pointerup
    expect(confirmEnabled({ ...base, dragging: false, hasInteracted: true, previewValid: false })).toBe(false) // bad spot: disabled
    expect(confirmEnabled({ ...base, dragging: false, hasInteracted: true, pointerGood: false })).toBe(false)
  })
  it('the placement is committed only by the confirm step, and only with a valid spot', () => {
    expect(confirmOutcome(true)).toBe('commit')
    expect(confirmOutcome(false)).toBe('reject')
    // drag + release on touch: preview only (no commit yet)
    const release = placeRelease(true, true)
    expect(release).toBe('preview')
    // button state follows the preview validity
    const enabled = confirmEnabled({ twoStep: true, placing: true, previewValid: true, pointerGood: true })
    expect(enabled).toBe(true)
    expect(confirmOutcome(enabled)).toBe('commit')
    // a refused preview leaves the button disabled and the confirm refused
    const bad = confirmEnabled({ twoStep: true, placing: true, previewValid: false, pointerGood: false })
    expect(bad).toBe(false)
    expect(confirmOutcome(bad)).toBe('reject')
  })
})
