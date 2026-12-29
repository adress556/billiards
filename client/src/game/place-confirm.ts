/**
 * Pure two-step ball-in-hand placement state (touch screens): a pointer release only moves the preview; the
 * separate confirm button commits it, and only while the preview is on a legal spot.
 */
export type PlaceRelease = 'preview' | 'commit' | 'reject'

/** What releasing a pointer on the cloth does: desktop commits at once, touch only keeps the preview. */
export function placeRelease(twoStep: boolean, valid: boolean): PlaceRelease {
  if (!valid) return 'reject'
  return twoStep ? 'preview' : 'commit'
}

/**
 * Whether the confirm button is shown/enabled: two-step mode, placing, a valid preview, no refused pointer spot, the
 * finger not dragging the cue ball right now (`dragging`), and at least one press/drag has finished (`hasInteracted`;
 * omitted = true for the old callers). The button hides while the ball is held and appears after the release.
 */
export function confirmEnabled(o: { twoStep: boolean; placing: boolean; previewValid: boolean; pointerGood: boolean; dragging?: boolean; hasInteracted?: boolean }): boolean {
  if (!o.twoStep || !o.placing || !o.previewValid || !o.pointerGood) return false
  if (o.dragging) return false
  if (o.hasInteracted === false) return false
  return true
}

/** The confirm button's outcome: commits only a valid preview, rejects anything else (with a hint). */
export function confirmOutcome(valid: boolean): 'commit' | 'reject' {
  return valid ? 'commit' : 'reject'
}
