import type { AiLevel, LevelParams } from './types.ts'

/**
 * Tuned in P6b (mobile feedback: the four levels were far too weak and too close together; the balance test
 * `tests/ai/balance.test.ts` and the strength tests `tests/ai/strength.test.ts` record the measured rates), retuned
 * in P6d after the softer cloth and livelier cushions moved every seeded outcome (the same test files record the
 * P6d measurements).
 * Strength comes from the execution noise, the search breadth/depth and the difficulty gate; every numeric field
 * is monotone across the levels. `budget` per game kind: a snooker simulation costs about three 8-ball ones, so
 * snooker gets a third of the simulations (think-time limit: median ≤ 1.5 s, max ≤ 4 s).
 * `minPotEase`: a player only attempts pots and banks whose geometric ease reaches this bar; harder balls are left
 * to the safety game (sharp cut / long distance / cushion bank). Level 3 attempts everything (`0`).
 * `position`: weight of the cue-ball position score (breaks in snooker, run-outs in 8-ball), positive at every
 * level so even the beginner tries to leave a ball. `safety` is on at every level: a missed pot should not be a
 * wild swing.
 */
export const LEVELS: Record<AiLevel, LevelParams> = {
  0: { angleSigma: 0.012, powerSigma: 0.09, spinSigma: 0.08, budget: { '8ball': 40, snooker: 16 }, samples: 1, position: 0.25, safety: true, lookahead: false, minPotEase: 0.35 },
  1: { angleSigma: 0.006, powerSigma: 0.06, spinSigma: 0.05, budget: { '8ball': 85, snooker: 32 }, samples: 2, position: 0.35, safety: true, lookahead: false, minPotEase: 0.22 },
  2: { angleSigma: 0.0032, powerSigma: 0.04, spinSigma: 0.016, budget: { '8ball': 140, snooker: 48 }, samples: 3, position: 0.65, safety: true, lookahead: false, minPotEase: 0.08 },
  3: { angleSigma: 0.0011, powerSigma: 0.018, spinSigma: 0.008, budget: { '8ball': 190, snooker: 64 }, samples: 4, position: 1, safety: true, lookahead: true, minPotEase: 0 },
}
