import { describe, expect, it } from 'vitest'
import { boardMode, boardOnTurnChange, boardToggleLabelKey, initialBoardOpen, toggleBoard } from '../../client/src/ui/scoreboard-state.ts'

describe('collapsible scoreboard state', () => {
  it('is collapsible on every device (phone landscape, phone portrait, desktop alike)', () => {
    expect(boardMode()).toBe('collapsible')
  })
  it('starts open on every device', () => {
    expect(initialBoardOpen(boardMode())).toBe(true)
  })
  it('the toggle flips open/closed', () => {
    expect(toggleBoard(false)).toBe(true)
    expect(toggleBoard(true)).toBe(false)
  })
  it('a turn change leaves it as the person left it: collapsed stays collapsed, open stays open', () => {
    expect(boardOnTurnChange(false)).toBe(false)
    expect(boardOnTurnChange(true)).toBe(true)
    // only a click on the toggle opens it again
    expect(toggleBoard(boardOnTurnChange(false))).toBe(true)
  })
  it('the accessible label key follows the open state', () => {
    expect(boardToggleLabelKey(false)).toBe('score.show')
    expect(boardToggleLabelKey(true)).toBe('score.hide')
  })
})
