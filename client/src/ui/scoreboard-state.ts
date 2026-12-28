/**
 * State of the collapsible scoreboard (pure). On a phone in a narrow (portrait) viewport the scoreboard starts
 * collapsed so the table is clear; on a wide screen or with a mouse it is always shown. Aiming, pulling or touching
 * the table collapses it again on a phone.
 */
export type BoardMode = 'always' | 'collapsible'

/** `collapsible` on a touch screen in a narrow viewport (coarse pointer and width ≤ 700 px), else `always`. */
export function boardMode(coarse: boolean, narrow: boolean): BoardMode {
  return coarse && narrow ? 'collapsible' : 'always'
}

/** Whether the scoreboard is open when a game/session starts: always open unless it is collapsible. */
export function initialBoardOpen(mode: BoardMode): boolean {
  return mode === 'always'
}

/** A click on the toggle flips the scoreboard. */
export function toggleBoard(open: boolean): boolean {
  return !open
}

/** Whether the scoreboard should be open after the person starts aiming/touching the table. */
export function boardAfterAim(mode: BoardMode, open: boolean): boolean {
  return mode === 'collapsible' ? false : open
}

/** i18n key of the toggle's accessible label: "show" while collapsed, "hide" while open. */
export function boardToggleLabelKey(open: boolean): 'score.show' | 'score.hide' {
  return open ? 'score.hide' : 'score.show'
}
