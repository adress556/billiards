import { describe, expect, it } from 'vitest'
import { legalTargetBalls, newGame } from '../../shared/game/index.ts'
import type { EightState, Game } from '../../shared/game/index.ts'

/** An 8-ball game with its rules state replaced (the pure highlight rule reads only kind, phase, turn, groups, balls). */
function pool8(edit: (r: EightState, g: Game) => void, variant?: 'wpa' | 'pub' | 'chinese'): Game {
  const g = newGame('8ball', 7, 0, variant ? { eightRules: variant } : {})
  edit(g.rules as EightState, g)
  return g
}

const pot = (g: Game, ...ids: number[]): void => {
  for (const b of g.world.balls) if (ids.includes(b.id)) b.potted = true
}

describe('legalTargetBalls: the shooter\'s legal object balls', () => {
  it('nothing on the break or on an open table', () => {
    const fresh = newGame('8ball', 7, 0)
    expect((fresh.rules as EightState).phase).toBe('break')
    expect(legalTargetBalls(fresh)).toEqual([])
    const open = pool8((r) => {
      r.phase = 'open'
      r.groups = [null, null]
    })
    expect(legalTargetBalls(open)).toEqual([])
  })
  it('the whole own group while balls of it are on the table (solids for player 0, stripes for player 1)', () => {
    const solids = pool8((r) => {
      r.phase = 'groups'
      r.groups = ['solids', 'stripes']
      r.turn = 0
    })
    expect(legalTargetBalls(solids)).toEqual([1, 2, 3, 4, 5, 6, 7])
    const stripes = pool8((r) => {
      r.phase = 'groups'
      r.groups = ['solids', 'stripes']
      r.turn = 1
    })
    expect(legalTargetBalls(stripes)).toEqual([9, 10, 11, 12, 13, 14, 15])
  })
  it('potted balls of the group drop out at once', () => {
    const g = pool8((r) => {
      r.phase = 'groups'
      r.groups = ['solids', 'stripes']
      r.turn = 0
    })
    pot(g, 3, 7)
    expect(legalTargetBalls(g)).toEqual([1, 2, 4, 5, 6])
  })
  it('only the 8 once the own group is cleared, and nothing once the 8 is gone too', () => {
    const g = pool8((r) => {
      r.phase = 'groups'
      r.groups = ['solids', 'stripes']
      r.turn = 0
    })
    pot(g, 1, 2, 3, 4, 5, 6, 7)
    expect(legalTargetBalls(g)).toEqual([8])
    pot(g, 8)
    expect(legalTargetBalls(g)).toEqual([])
  })
  it('switching the shooter switches the target set', () => {
    const g = pool8((r) => {
      r.phase = 'groups'
      r.groups = ['solids', 'stripes']
      r.turn = 0
    })
    pot(g, 2)
    expect(legalTargetBalls(g)).toEqual([1, 3, 4, 5, 6, 7])
    const r = g.rules as EightState
    r.turn = 1
    expect(legalTargetBalls(g)).toEqual([9, 10, 11, 12, 13, 14, 15])
    // the other side cleared its group: only the 8 for that shooter, the first shooter keeps the own group
    pot(g, 9, 10, 11, 12, 13, 14, 15)
    expect(legalTargetBalls(g)).toEqual([8])
    r.turn = 0
    expect(legalTargetBalls(g)).toEqual([1, 3, 4, 5, 6, 7])
  })
  it('the same rule for all three 8-ball variants (WPA, pub, Chinese)', () => {
    for (const v of ['wpa', 'pub', 'chinese'] as const) {
      const g = pool8((r) => {
        r.phase = 'groups'
        r.groups = ['stripes', 'solids']
        r.turn = 0
      }, v)
      expect(legalTargetBalls(g)).toEqual([9, 10, 11, 12, 13, 14, 15])
    }
  })
  it('no highlight in snooker, or when the rules are not in an open/groups phase', () => {
    expect(legalTargetBalls(newGame('snooker', 7, 0))).toEqual([])
    for (const phase of ['decision', 'over'] as const) {
      const g = pool8((r) => {
        r.phase = phase
        r.groups = ['solids', 'stripes']
      })
      expect(legalTargetBalls(g)).toEqual([])
    }
  })
})
