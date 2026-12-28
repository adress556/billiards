import type { Game } from './game.ts'
import { groupOf, type EightState } from '../rules/eightball.ts'

/**
 * The object balls the player on turn may (and must) hit first in an 8-ball game, for the table highlight:
 * - break or open table (no group assigned yet): none — every ball but the 8 is on, nothing to single out;
 * - group assigned and balls of it left: the player's own group's balls still on the table;
 * - own group cleared: the 8, while it is on the table.
 * The opponent's balls, potted balls and snooker are never returned (empty list).
 */
export function legalTargetBalls(g: Game): number[] {
  if (g.kind !== '8ball') return []
  const r = g.rules as EightState
  if (r.phase !== 'open' && r.phase !== 'groups') return []
  const mine = r.groups[r.turn]
  if (mine === null) return []
  const alive = g.world.balls.filter((b) => b.id !== 0 && !b.potted)
  const own = alive.filter((b) => groupOf(b.id) === mine)
  if (own.length) return own.map((b) => b.id).sort((a, b) => a - b)
  const eight = alive.find((b) => b.id === 8)
  return eight ? [8] : []
}
