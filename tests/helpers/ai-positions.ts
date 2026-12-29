import { newGame, type Game } from '../../shared/game/index.ts'
import type { EightState } from '../../shared/rules/eightball.ts'
import type { SnookerState } from '../../shared/rules/snooker.ts'
import { placementFree } from '../../shared/rules/geometry.ts'
import { potEase } from '../../shared/ai/index.ts'
import { rng } from '../../shared/rng.ts'
import { ball } from './rules.ts'

/**
 * Seeded pool position: 8-ball, player 0 on solids, the cue ball and ball 1 somewhere on the cloth
 * (≥ 3R from every cushion line, ≥ 6R apart), every other ball potted; drawn again until ball 1 has
 * ease > 0 for at least one pocket.
 */
export function potPosition(seed: number): Game {
  const g = newGame('8ball', 1, 0)
  const r = g.rules as EightState
  r.phase = 'groups'
  r.groups = ['solids', 'stripes']
  r.ballInHand = 'none'
  r.turn = 0
  const t = g.world.table
  const R = t.R
  const hx = t.length / 2 - 3 * R
  const hy = t.width / 2 - 3 * R
  const rand = rng((seed * 0x2545f491 + 17) >>> 0)
  for (;;) {
    const cue = { x: (rand() * 2 - 1) * hx, y: (rand() * 2 - 1) * hy }
    const obj = { x: (rand() * 2 - 1) * hx, y: (rand() * 2 - 1) * hy }
    if (Math.hypot(cue.x - obj.x, cue.y - obj.y) < 6 * R) continue
    const balls = [ball(0, cue.x, cue.y), ball(1, obj.x, obj.y)]
    for (let id = 2; id <= 15; id++) balls.push(ball(id, 0, 0, true))
    const w = { table: t, balls }
    if (!t.pockets.some((_, pi) => potEase(w, 0, 1, pi) > 0)) continue
    g.world = w
    g.shotNo = 6
    return g
  }
}


/**
 * Snooker seeded pot position: player 0 to play, no ball in hand, `on` = `'red'` (ball 1) or `'colour'` (ball 19,
 * blue, 5 points). The cue ball and the target are placed at random free spots (≥ 3R from the cushions); the rest
 * of the rack is unchanged and acts as obstacles — `red`: the six colours on their spots and the other 14 reds
 * potted; `colour`: all 15 reds in the rack and the other five colours potted. Placed until the target has
 * `potEase > 0` for at least one pocket.
 */
export function snookerPotPosition(seed: number, on: 'red' | 'colour'): Game {
  const g = newGame('snooker', seed, 0)
  const r = g.rules as SnookerState
  r.on = on === 'red' ? 'red' : 'colour'
  r.ballInHand = 'none'
  const t = g.world.table
  const R = t.R
  const target = on === 'red' ? 1 : 19
  const w = g.world
  for (const b of w.balls) {
    if (on === 'red' ? b.id >= 2 && b.id <= 15 : b.id >= 16 && b.id <= 21 && b.id !== target) b.potted = true
  }
  const hx = t.length / 2 - 3 * R
  const hy = t.width / 2 - 3 * R
  const rand = rng((seed * 0x2545f491 + 29) >>> 0)
  const tb = w.balls.find((b) => b.id === target)!
  const cb = w.balls.find((b) => b.id === 0)!
  for (;;) {
    const cue = { x: (rand() * 2 - 1) * hx, y: (rand() * 2 - 1) * hy }
    const pos = { x: (rand() * 2 - 1) * hx, y: (rand() * 2 - 1) * hy }
    if (Math.hypot(cue.x - pos.x, cue.y - pos.y) < 6 * R) continue
    tb.p = pos
    cb.p = cue
    if (!placementFree(w, 0, cue) || !placementFree(w, target, pos)) continue // covers overlaps and cushions
    if (!t.pockets.some((_, pi) => potEase(w, 0, target, pi) > 0)) continue
    g.shotNo = 6
    return g
  }
}

/**
 * Best geometric `potEase` over the pockets: of `id` when given, else of every object ball still on the table
 * (`potPosition` has only ball 1 on the table; in the snooker fixtures pass the target so the colours at their
 * spots or the reds in the rack do not count).
 */
export function bestEase(g: Game, id?: number): number {
  const w = g.world
  const t = w.table
  let best = 0
  for (const b of w.balls) {
    if (b.id === 0 || b.potted || (id !== undefined && b.id !== id)) continue
    for (let pi = 0; pi < t.pockets.length; pi++) best = Math.max(best, potEase(w, 0, b.id, pi))
  }
  return best
}

/** Fixed seed lists of `potPosition` by best geometric ease: easy (≥ 0.45), medium-hard ([0.22, 0.35)) and hard (< 0.22). */
export const EASY_SEEDS = [2, 3, 5, 6, 23, 25, 30, 31, 37, 44, 46, 48, 52, 54, 55, 62, 63, 65, 71, 74, 77, 84, 95, 97, 98, 106, 108, 110, 111, 112, 115, 119, 125, 129, 134, 135, 138, 142, 152, 161]
export const MID_SEEDS = [7, 8, 10, 11, 13, 15, 18, 27, 35, 38, 39, 43, 45, 47, 49, 53, 64, 75, 82, 83, 88, 90, 105, 107, 109, 113, 114, 116, 122, 126, 128, 136, 155, 160, 166, 169, 171, 172, 189, 190]
export const HARD_SEEDS = [12, 21, 24, 29, 57, 68, 85, 89, 93, 94, 141, 149, 150, 178, 184, 186, 188, 201, 207, 217, 223, 228, 232, 241, 243, 259, 274, 275, 276, 285, 302, 313, 318, 322, 326, 330, 332, 335, 343, 367]

/**
 * Fixed snooker seed lists for `snookerPotPosition`, by best geometric ease of the target (`bestEase(g, target)`):
 * easy = top 20 of seeds 1…320 (ease 0.48–0.70), mid = 20 seeds spread over ease 0.30–0.45, hard = 20 seeds over
 * ease < 0.15. `SNK_VISIT_SEEDS`: a seeded red-pot position used for one-visit scoring (red + colours on spots).
 */
export const SNK_RED_EASY = [96, 213, 276, 54, 31, 75, 128, 15, 113, 310, 69, 103, 3, 187, 125, 66, 67, 305, 200, 208]
export const SNK_RED_MID = [1, 177, 22, 140, 118, 298, 53, 188, 277, 155, 109, 51, 211, 210, 43, 17, 11, 248, 35, 253]
export const SNK_RED_HARD = [320, 38, 287, 242, 141, 30, 195, 105, 84, 152, 135, 80, 100, 104, 169, 90, 127, 107, 192, 270]
export const SNK_COL_EASY = [96, 213, 276, 54, 31, 75, 128, 251, 113, 310, 69, 103, 3, 187, 125, 67, 66, 252, 305, 200]
export const SNK_COL_MID = [1, 132, 106, 140, 118, 207, 70, 188, 166, 304, 32, 73, 74, 292, 316, 195, 317, 38, 312, 253]
export const SNK_COL_HARD = [287, 37, 242, 141, 161, 30, 4, 23, 84, 179, 320, 100, 131, 104, 108, 47, 71, 127, 107, 186]
export const SNK_VISIT_SEEDS = [3, 15, 31, 33, 50, 54, 66, 69, 75, 96, 103, 113, 125, 134, 154, 187]
