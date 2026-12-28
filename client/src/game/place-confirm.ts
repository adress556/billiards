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

/** Whether the confirm button is enabled: two-step mode, placing, a valid preview and no refused pointer spot. */
export function confirmEnabled(o: { twoStep: boolean; placing: boolean; previewValid: boolean; pointerGood: boolean }): boolean {
  return o.twoStep && o.placing && o.previewValid && o.pointerGood
}

/** The confirm button's outcome: commits only a valid preview, rejects anything else (with a hint). */
export function confirmOutcome(valid: boolean): 'commit' | 'reject' {
  return valid ? 'commit' : 'reject'
}
