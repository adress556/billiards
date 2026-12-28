import { describe, expect, it } from 'vitest'
import { boardAfterAim, boardMode, boardToggleLabelKey, initialBoardOpen, toggleBoard } from '../../client/src/ui/scoreboard-state.ts'

describe('collapsible scoreboard state', () => {
  it('is collapsible only on a coarse pointer in a narrow viewport; desktop and landscape stay always-open', () => {
    expect(boardMode(true, true)).toBe('collapsible') // phone portrait
    expect(boardMode(true, false)).toBe('always') // phone landscape / tablet wide
    expect(boardMode(false, true)).toBe('always') // narrow desktop window with a mouse
    expect(boardMode(false, false)).toBe('always')
  })
  it('starts collapsed on a phone, always open on desktop', () => {
    expect(initialBoardOpen('collapsible')).toBe(false)
    expect(initialBoardOpen('always')).toBe(true)
  })
  it('the toggle flips open/closed', () => {
    expect(toggleBoard(false)).toBe(true)
    expect(toggleBoard(true)).toBe(false)
  })
  it('aiming/pulling/touching the table collapses it only when collapsible', () => {
    expect(boardAfterAim('collapsible', true)).toBe(false)
    expect(boardAfterAim('collapsible', false)).toBe(false)
    expect(boardAfterAim('always', true)).toBe(true)
  })
  it('the accessible label key follows the open state', () => {
    expect(boardToggleLabelKey(false)).toBe('score.show')
    expect(boardToggleLabelKey(true)).toBe('score.hide')
  })
})
