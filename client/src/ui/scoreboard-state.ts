/**
 * State of the collapsible scoreboard (pure). It is open when a game starts (on every device: phone portrait, phone
 * landscape and desktop alike); collapsing is only ever the person's click on the board. While collapsed, a compact
 * "score" button sits at the top centre; when open that button is hidden (nothing overlaps the board). A turn change
 * forces the board open again.
 */
export type BoardMode = 'collapsible'

/** The scoreboard is collapsible on every device (unified phone/desktop behaviour). */
export function boardMode(): BoardMode {
  return 'collapsible'
}

/** Whether the scoreboard is open when a game/session starts: always open (default expanded). */
export function initialBoardOpen(_mode: BoardMode): boolean {
  return true
}

/** A click on the toggle flips the scoreboard. */
export function toggleBoard(open: boolean): boolean {
  return !open
}

/** A turn change (new shooter / new shot) forces the scoreboard open. */
export function boardOnTurnChange(_open: boolean): boolean {
  return true
}

/** i18n key of the toggle's accessible label: "show" while collapsed, "hide" while open. */
export function boardToggleLabelKey(open: boolean): 'score.show' | 'score.hide' {
  return open ? 'score.hide' : 'score.show'
}
