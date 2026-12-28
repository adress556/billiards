import { rng } from '../rng.ts'
import { miscueChance } from '../sim/cue.ts'

/**
 * Deterministic miscue roll for a stroke: a fixed-seed PRNG value in [0, 1) from the game's seed, the stroke
 * number and the seat (player 0/1). Pure; the same stroke always gets the same roll, so a stroke replayed or
 * simulated in the worker gives the same result.
 */
export function miscueRollFor(seed: number, shotNo: number, seat: number): number {
  const s = (seed ^ Math.imul(shotNo + 1, 0x9e3779b9) ^ Math.imul(seat + 1, 0x85ebca6b)) >>> 0
  return rng(s)()
}

/** Whether a stroke with tip offset (a, b) and tip speed `power` miscues for this seed, stroke number and seat. */
export function rollMiscue(seed: number, shotNo: number, seat: number, a: number, b: number, power: number): { roll: number; miscue: boolean } {
  const roll = miscueRollFor(seed, shotNo, seat)
  const chance = miscueChance(Math.sqrt(a * a + b * b), power)
  return { roll, miscue: roll < chance }
}
