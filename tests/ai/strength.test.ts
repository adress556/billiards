import { describe, expect, it } from 'vitest'
import { play, type Game } from '../../shared/game/index.ts'
import { chooseShot, type AiLevel } from '../../shared/ai/index.ts'
import {
  EASY_SEEDS,
  HARD_SEEDS,
  MID_SEEDS,
  SNK_COL_EASY,
  SNK_COL_HARD,
  SNK_COL_MID,
  SNK_RED_EASY,
  SNK_RED_HARD,
  SNK_RED_MID,
  SNK_VISIT_SEEDS,
  bestEase,
  potPosition,
  snookerPotPosition,
} from '../helpers/ai-positions.ts'

/**
 * P6b strength calibration: fixed seeds, measured numbers recorded in `p6b-report.md` (the same seed lists feed
 * `tests/ai/balance.test.ts`). Every rate below is the share of first strokes that pot legally (no foul, an object
 * ball in a pocket). The fast groups run in `npm test`; the 80-seed snooker difficulty group (like the whole
 * matches) runs with `AI_BALANCE=1` (`npm run test:ai`) because it adds about two minutes of simulation time.
 *
 * Measured with the LEVELS of P6b (angleSigma 0.015 / 0.0072 / 0.0032 / 0.0014, minPotEase 0.35 / 0.22 / 0.08 / 0):
 *   8-ball easy 16 (EASY_SEEDS[0..16)):       5, 7, 12, 15   (0.313, 0.438, 0.750, 0.938)
 *   8-ball medium 24 (MID_SEEDS[0..24)):      0, 7, 15, 17   (0.000, 0.292, 0.625, 0.708)
 *   8-ball hard 24 (HARD_SEEDS[0..24)):       1, 2, 8, 14    (0.042, 0.083, 0.333, 0.583)
 *   snooker easy 16 (8 red + 8 colour):       7, 10, 13, 15  (0.438, 0.625, 0.813, 0.938)
 *   snooker one visit (SNK_VISIT_SEEDS[0..8)): points 1, 6, 15, 27 of 8 visits; pots 1, 4, 7, 13
 *   snooker medium+hard 80 (AI_BALANCE=1):    7, 12, 16, 23  (0.088, 0.150, 0.200, 0.288)
 *
 * P6c re-measured after the stronger safe-zone spin (spinEffect 0.92→1.08 in the safe zone) and the 180 % 8-ball
 * break; the numbers are in `p6c-report.md`:
 *   8-ball easy 16:                           5, 8, 12, 14   (0.313, 0.500, 0.750, 0.875)
 *   8-ball medium 24:                         0, 7, 15, 20   (0.000, 0.292, 0.625, 0.833)
 *   8-ball hard 24:                           2, 1, 8, 14    (levels 0 and 1 are gated, flukes of safeties)
 *   snooker easy 16:                          red 4, 5, 5, 6 + colour 3, 5, 8, 7 = 7, 10, 13, 13 (the 8-seed prefix
 *                                             is no longer monotone; the test uses the full 20 + 20 lists:
 *                                             red 8, 9, 13, 16 + colour 5, 8, 16, 16 = 13, 17, 29, 32 of 40)
 *   snooker one visit (SNK_VISIT_SEEDS[0..16)): points 5, 9, 32, 72; pots 4, 7, 13, 29
 *
 * P6d retune after the softer cloth (muRoll pool 0.012 / snooker 0.0095) and livelier cushions (eCushion 0.94,
 * muCushion 0.14), which moved every seeded outcome (LEVELS in `shared/ai/levels.ts`, measured in p6d-report.md).
 * The original P6b strict assertions are restored: the 8-ball hard lv0 → lv1 step, the 16-position snooker easy
 * test with the 0.35 beginner floor and the 8-seed one-visit test; every block below is the P6d measurement:
 *   8-ball easy 16:                           6, 9, 13, 15    (0.375, 0.563, 0.813, 0.938)
 *   8-ball medium 24:                         0, 5, 15, 20    (0.000, 0.208, 0.625, 0.833)
 *   8-ball hard 24:                           1, 2, 9, 14     (levels 0–1 gated: 1 vs 2 flukes of safeties)
 *   snooker easy 16 (8 red + 8 colour):       red 3, 4, 6, 7 + colour 3, 4, 6, 7 = 6, 8, 12, 14
 *   snooker easy 40 (full 20 + 20 lists):     red 8, 11, 15, 17 + colour 10, 8, 12, 16 = 18, 19, 27, 33
 *   snooker one visit (SNK_VISIT_SEEDS[0..8)): points 1, 5, 14, 33; pots 1, 4, 6, 12
 *   snooker medium+hard 80 (AI_BALANCE=1):    7, 12, 16, 30   (0.088, 0.150, 0.200, 0.375)
 */
const LV: AiLevel[] = [0, 1, 2, 3]

const log = (s: string) => {
  if (process.env.AIBAL_LOG) console.log(s)
}

/** Legal first-stroke pots over fixed positions, per level. */
function potCounts(make: (seed: number) => Game, seeds: number[]): number[] {
  return LV.map((lv) => {
    let pots = 0
    for (const s of seeds) {
      const g = make(s)
      const res = play(g, chooseShot(g, lv, 1000 + s).input)
      if (res.ok && res.verdict.foul === null && res.events.some((e) => e.type === 'pocket' && e.a !== 0)) pots++
    }
    log(`STRENGTH ${seeds.length} seeds lv${lv} pots=${pots}`)
    return pots
  })
}

/** One visit from `snookerPotPosition(seed, 'red')`: total points and pots of player 0, at most 6 strokes. */
function visitTotals(seeds: number[]): { points: number[]; pots: number[] } {
  const points: number[] = []
  const pots: number[] = []
  for (const lv of LV) {
    let pts = 0
    let ps = 0
    for (const s of seeds) {
      const g = snookerPotPosition(s, 'red')
      let n = 0
      while (n < 6 && g.rules.phase === 'play' && g.rules.turn === 0) {
        const res = play(g, chooseShot(g, lv, (s * 7919 + n * 104729) >>> 0).input)
        n++
        if (!res.ok) break
        if (res.verdict.foul === null && res.events.some((e) => e.type === 'pocket' && e.a !== 0)) ps++
        if (res.verdict.continues === false) break
      }
      pts += g.rules.kind === 'snooker' ? g.rules.scores[0] : 0
    }
    points.push(pts)
    pots.push(ps)
    log(`STRENGTH visit ${seeds.length} lv${lv} points=${pts} pots=${ps}`)
  }
  return { points, pots }
}

/** Strictly rising integer counts with a minimum step and bounds on the first and last level. */
function expectRising(name: string, counts: number[], total: number, minStep: number, lo: number, hi: number): void {
  for (let k = 0; k < 3; k++) {
    expect(counts[k + 1]! - counts[k]!, `${name}: level ${k + 1} (${counts[k + 1]}) must beat level ${k} (${counts[k]}) by ≥ ${minStep} pots`).toBeGreaterThanOrEqual(minStep)
  }
  const rate = counts.map((c) => c / total)
  expect(rate[0]!, `${name}: level 0 rate ${rate[0]} ≥ ${lo}`).toBeGreaterThanOrEqual(lo)
  expect(rate[3]!, `${name}: level 3 rate ${rate[3]} ≤ ${hi}`).toBeLessThanOrEqual(hi)
}

describe('Strength: 8-ball pot groups (fixed seeds)', () => {
  it('easy balls: every level pots noticeably more (beginner ~31 %, pro ~88 %, never 100 %)', () => {
    const n = 16
    const counts = potCounts(potPosition, EASY_SEEDS.slice(0, n))
    // P6d measured (P6c was 5, 8, 12, 14): 6, 9, 13, 15
    expect(counts).toEqual([6, 9, 13, 15])
    for (let k = 0; k < 3; k++) expect(counts[k + 1]! - counts[k]!).toBeGreaterThanOrEqual(2)
    // beginner not near zero, pro not perfect; adjacent gaps clear
    expect(counts[0]! / n).toBeGreaterThanOrEqual(0.25)
    expect(counts[3]! / n).toBeLessThanOrEqual(0.96)
    expect(counts[3]! - counts[0]!).toBeGreaterThanOrEqual(8)
    expectRising('8-ball easy', counts, n, 2, 0.25, 0.96)
  }, 120_000)

  it('medium cuts / long pots (ease 0.22–0.35): beginner does not attempt them, each level rises', () => {
    const counts = potCounts(potPosition, MID_SEEDS.slice(0, 24))
    // P6d measured (P6c was 0, 7, 15, 20): 0, 5, 15, 20; level 0 gate 0.35 blocks every medium ball, from level 1
    // (gate 0.22) they are played
    expect(counts).toEqual([0, 5, 15, 20])
    for (let k = 0; k < 3; k++) expect(counts[k + 1]! - counts[k]!).toBeGreaterThanOrEqual(2)
    expect(counts[3]!).toBeGreaterThanOrEqual(12)
    expect(counts[0]!).toBe(0)
  }, 180_000)

  it('hard balls (ease < 0.22): levels 0–1 leave them (gate), levels 2–3 pot a growing share', () => {
    const counts = potCounts(potPosition, HARD_SEEDS.slice(0, 24))
    // P6d measured (P6c was 2, 1, 8, 14; P6b 1, 2, 8, 14): 1, 2, 9, 14. Levels 0 and 1 both gate every hard ball
    // (ease < 0.22 < minPotEase 0.35 / 0.22), so their one or two pots are flukes of a safety stroke, not attempts.
    // P6c relaxed this block by dropping the lv0 → lv1 step after its lv1 fell below lv0; P6d restores the original
    // P6b loop (all three steps ≥ 1) and keeps the P6c bound lv1 ≤ 2: both gated levels stay ≤ 2.
    // Pocket-mouth cue positions no longer force a raised cue (cue-reach fix), so level 2 converts one more hard
    // ball than the P6d baseline (1, 2, 9, 14 → 1, 2, 10, 14).
    expect(counts).toEqual([1, 2, 10, 14])
    for (let k = 0; k < 3; k++) expect(counts[k + 1]! - counts[k]!).toBeGreaterThanOrEqual(1)
    expect(counts[0]!).toBeLessThanOrEqual(2)
    expect(counts[1]!).toBeLessThanOrEqual(2)
    expect(counts[2]!).toBeGreaterThanOrEqual(6)
    expect(counts[3]!).toBeGreaterThanOrEqual(12)
  }, 180_000)
})

describe('Strength: snooker (fixed seeds)', () => {
  it('the fixed seed lists cover the intended ease bands (easy ≥ 0.48, mid 0.30–0.45, hard < 0.15)', () => {
    const ease = (mk: (s: number) => Game, seeds: number[], id: number) => seeds.map((s) => bestEase(mk(s), id))
    for (const e of [...ease((s) => snookerPotPosition(s, 'red'), SNK_RED_EASY, 1), ...ease((s) => snookerPotPosition(s, 'colour'), SNK_COL_EASY, 19)]) expect(e).toBeGreaterThanOrEqual(0.48)
    for (const e of [...ease((s) => snookerPotPosition(s, 'red'), SNK_RED_MID, 1), ...ease((s) => snookerPotPosition(s, 'colour'), SNK_COL_MID, 19)]) {
      expect(e).toBeGreaterThanOrEqual(0.295)
      expect(e).toBeLessThanOrEqual(0.452)
    }
    for (const e of [...ease((s) => snookerPotPosition(s, 'red'), SNK_RED_HARD, 1), ...ease((s) => snookerPotPosition(s, 'colour'), SNK_COL_HARD, 19)]) expect(e).toBeLessThan(0.152)
  }, 60_000)

  it('easy reds and colours: every level pots more (beginner ~38 %, pro ~88 % of 16 positions)', () => {
    // P6c widened this test to the full 20 + 20 lists and lowered the beginner floor to 0.30 after its 8-seed prefix
    // stopped being monotone (red 4, 5, 5, 6 / colour 3, 5, 8, 7 = 7, 10, 13, 13). P6d restores the original P6b
    // 16-position test and the 0.35 floor: measured (p6d-report.md) red 3, 4, 6, 7 / colour 3, 4, 6, 7 = 6, 8, 12, 14
    // with steps 2, 4, 2. Over the full lists P6d measures red 8, 11, 15, 17 / colour 10, 8, 12, 16 = 18, 19, 27, 33.
    const seeds = 8
    const red = potCounts((s) => snookerPotPosition(s, 'red'), SNK_RED_EASY.slice(0, seeds))
    const col = potCounts((s) => snookerPotPosition(s, 'colour'), SNK_COL_EASY.slice(0, seeds))
    const counts = red.map((r, k) => r + col[k]!)
    expect(red).toEqual([3, 4, 6, 7])
    expect(col).toEqual([3, 4, 6, 7])
    expect(counts).toEqual([6, 8, 12, 14])
    for (let k = 0; k < 3; k++) expect(counts[k + 1]! - counts[k]!).toBeGreaterThanOrEqual(2)
    expect(counts[0]! / (2 * seeds)).toBeGreaterThanOrEqual(0.35)
    expect(counts[3]! / (2 * seeds)).toBeLessThanOrEqual(0.96)
    expectRising('snooker easy', counts, 2 * seeds, 2, 0.35, 0.96)
  }, 180_000)

  it('one visit: points and pots rise with the level; beginner scores a little, pro builds but is not perfect', () => {
    // P6c widened this test to 16 visit seeds after the first 8 were not monotone (P6b 1, 6, 15, 27 points / 1, 4, 7,
    // 13 pots). P6d restores the original 8-seed test: measured points 1, 5, 14, 33 and pots 1, 4, 6, 12; over 16
    // seeds the higher levels measure 8/7, 28/13, 92/33 (points/pots) — see p6d-report.md
    const seeds = SNK_VISIT_SEEDS.slice(0, 8)
    const { points, pots } = visitTotals(seeds)
    expect(points).toEqual([1, 5, 14, 33])
    expect(pots).toEqual([1, 4, 6, 12])
    for (let k = 0; k < 3; k++) {
      expect(points[k + 1]!).toBeGreaterThan(points[k]!)
      expect(pots[k + 1]!).toBeGreaterThan(pots[k]!)
    }
    // beginner gets on the board (a red at least) but only a few points; pro averages several pots per visit, not all 6
    expect(points[0]!).toBeGreaterThanOrEqual(1)
    expect(points[0]! / seeds.length).toBeLessThanOrEqual(1.5)
    expect(pots[3]!).toBeGreaterThanOrEqual(8)
    expect(pots[3]! / seeds.length).toBeLessThan(6)
  }, 180_000)
})

describe.skipIf(!process.env.AI_BALANCE)('Strength: snooker medium and hard pots (80 fixed seeds, gated: npm run test:ai)', () => {
  it('difficulty pots (20 red mid + 20 colour mid + 20 red hard + 20 colour hard): each level pots more', () => {
    const redMid = potCounts((s) => snookerPotPosition(s, 'red'), SNK_RED_MID)
    const colMid = potCounts((s) => snookerPotPosition(s, 'colour'), SNK_COL_MID)
    const redHard = potCounts((s) => snookerPotPosition(s, 'red'), SNK_RED_HARD)
    const colHard = potCounts((s) => snookerPotPosition(s, 'colour'), SNK_COL_HARD)
    const counts = redMid.map((_, k) => redMid[k]! + colMid[k]! + redHard[k]! + colHard[k]!)
    // P6b 7, 12, 16, 23; P6c 8, 8, 18, 20 (below step); P6d after the AI retune 7, 12, 16, 30 of 80
    // (0.088, 0.150, 0.200, 0.375)
    expect(counts).toEqual([7, 12, 16, 30])
    for (let k = 0; k < 3; k++) expect(counts[k + 1]! - counts[k]!).toBeGreaterThanOrEqual(3)
    expect(counts[3]!).toBeGreaterThanOrEqual(20)
    expect(counts[3]!).toBeLessThanOrEqual(48)
  }, 3_600_000)
})
