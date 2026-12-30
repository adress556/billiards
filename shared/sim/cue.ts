import type { Vec2 } from './types.ts'
import type { World } from './world.ts'
import { cross3 } from './vec.ts'

/**
 * Cue and table-bed constants. `mass` = effective cue tip mass (kg), `eTip` = tip
 * restitution, `squirt` = squirt factor (tan of the deflection ≈ squirt · a, a = tip offset
 * in R fractions), `miscue` = miscue limit for sqrt(a² + b²), `miscueKeep` = fraction of the
 * speed kept on a miscue, `tableE` = restitution cloth/slate when a ball lands, `restVz` =
 * vertical speed (m/s) below which a LANDING ball stays on the cloth (also the threshold for
 * emitting `land` events), `contactRestVz` = approach speed (m/s) below which a ball-ball contact
 * with an airborne ball is resting contact (restitution 0) instead of an impact, `jumpE` =
 * restitution of the slate while the cue presses the ball into it (the cue stroke's slate
 * reaction; lower than `tableE` because the tip is still on the ball and the cloth is
 * compressed), `jumpMinVz` = launch speed (m/s) a stroke must give the ball to leave the cloth:
 * below it the slate reaction's vz is dropped and the ball stays on the cloth (so strokes at the
 * default elevation 0.087 never hop at any power up to STRIKE_POWER_MAX — P6d raised the bar
 * from 0.3 to 0.5 because the ×2.0 break reaches 14.4 m/s; centre hit, the ball leaves the cloth
 * from elev ≈ 1.51/power: 0.75 at power 2, 0.30 at power 5, 0.19 at power 8; a jump stroke at
 * elev 0.6 still lifts from power 2.6 on).
 */
export const CUE = {
  mass: 0.54,
  eTip: 0.75,
  squirt: 0.06,
  miscue: 0.55,
  miscueKeep: 0.3,
  tableE: 0.5,
  restVz: 0.05,
  contactRestVz: 0.05,
  jumpE: 0.25,
  jumpMinVz: 0.5,
}

/**
 * Cue tip speed at full pull and the computer's power reference (m/s). `strikeCue` accepts up to STRIKE_POWER_MAX
 * (16 m/s) so the 8-ball break boost (×2.0 → 14.4 m/s) is never cut off.
 */
export const POWER_MAX = 7.2
/**
 * Scale applied to the cue ball's angular velocity after a stroke (spin calibration): the spin response is about
 * 29 % softer than the raw impulse (× 0.71), while the linear cue-ball speed is unchanged. Applied to everything
 * the tip's angular impulse produces; collisions, cloth and cushions are untouched.
 */
export const SPIN_CALIBRATION = 0.71

/**
 * Radius of the spin disc's safe zone (tip offset in ball radii, 80 % of the 0.60 rim): inside it a miscue has no
 * chance and the spin effect is at most 1.13; from here to the rim the risk rises. Shared by physics, the AI and the UI.
 */
export const SPIN_SAFE_MAX = 0.48

/**
 * Largest cue tip speed `strikeCue` accepts (m/s): an 8-ball break boosts the 7.2 full pull ×2.0 to 14.4, so the
 * clamp has to sit above that (16). Everything power-relative (miscue chance, spin multiplier, squirt share) still
 * normalises by POWER_MAX and clamps to 0–1, so a boosted break is no more error-prone than a full 100 % stroke.
 */
export const STRIKE_POWER_MAX = 16

/**
 * A cue stroke. `dir` = horizontal aim direction (normalised, must be non-zero), `power` = cue tip speed
 * (m/s, clamped to 0–STRIKE_POWER_MAX = 16: an 8-ball break boosts the 7.2 full pull ×2.0 to 14.4),
 * `a` = sideways tip offset in R fractions (+ = right of the
 * aim direction), `b` = vertical tip offset (+ = above centre), both clamped to |·| ≤ 0.6,
 * `elev` = sine of the cue elevation (clamped to 0–0.95; normal strokes use 0.087 ≈ 5°).
 * `miscue` (optional) is the pre-decided outcome (a fixed-seed roll at the game layer); `miscueRoll`
 * (optional, 0–1) lets the simulation compare a deterministic roll against `miscueChance`. When
 * neither is given, the old deterministic rule `√(a² + b²) > CUE.miscue` applies.
 */
export type Shot = { dir: Vec2; power: number; a: number; b: number; elev: number; miscue?: boolean; miscueRoll?: number }

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))

/** Knots of the miscue probability curve: [norm, chance at full power]. Monotone non-decreasing. */
const MIS_CURVE: readonly (readonly [number, number])[] = [
  [SPIN_SAFE_MAX, 0],
  [0.50, 0.02],
  [0.53, 0.08],
  [0.55, 0.18],
  [0.58, 0.40],
  [0.60, 0.60],
  [0.85, 0.85],
]

/**
 * Chance of a miscue for a tip offset of norm `√(a² + b²)` (in R) and tip speed `power` (m/s). Pure and
 * monotone non-decreasing in both: no risk up to the safe radius SPIN_SAFE_MAX (0.48, 80 % of the rim); at full
 * power 2 % at 0.50, 8 % at 0.53, 18 % at 0.55, 40 % at 0.58 and 60 % at the 0.60 rim. The power factor runs from
 * 0.5 (no power) to 1.0 (full `POWER_MAX`), so a soft stroke is less likely to miscue at the same offset.
 */
/**
 * Spin effect multiplier for a tip offset of norm `√(a² + b²)` (in R) and cue tip speed `power` (m/s):
 * inside the safe zone (0…SPIN_SAFE_MAX = 0.48) it rises linearly from 0.92 (centre) to 1.13 (safe edge); in the
 * outer risk band (0.48…0.60) from 1.13 to 1.39; times the power factor 0.85 + 0.30·(power/POWER_MAX)
 * (soft 0.85, half 1.00, full 1.15). Total clamped to [0.75, 1.50].
 * Pure and monotone non-decreasing in both. P6d: the safe zone grew to 80 % of the disc; at the AI's ±0.25 offset
 * the multiplier is unchanged from P6c (≈1.03).
 */
export function spinEffect(norm: number, power: number): number {
  const n = Number.isFinite(norm) ? Math.max(0, norm) : 0
  const region = n <= SPIN_SAFE_MAX ? 0.92 + 0.21 * (n / SPIN_SAFE_MAX) : n < 0.6 ? 1.13 + 0.26 * ((n - SPIN_SAFE_MAX) / (0.6 - SPIN_SAFE_MAX)) : 1.39
  const p = Number.isFinite(power) ? clamp(power / POWER_MAX, 0, 1) : 0
  return clamp(region * (0.85 + 0.3 * p), 0.75, 1.5)
}

/**
 * Power share of the squirt: 0.25 at no power up to 1 at full `POWER_MAX` (soft strokes deflect much less).
 * The cue ball's initial horizontal direction after the tip's squirt: `dir` (any non-zero vector) turned away
 * from the hit side by `CUE.squirt · a · squirtPower(power)` (a clamped to ±0.6, power clamped to 0…POWER_MAX for
 * the share). The one source for `strikeCue` (with the shot's power) and the aim guide (with the previewed power).
 */
export function squirtPower(power: number): number {
  const p = Number.isFinite(power) ? clamp(power / POWER_MAX, 0, 1) : 0
  return 0.25 + 0.75 * p
}

export function cueLaunchDir(dir: Vec2, a: number, power = POWER_MAX): Vec2 {
  const l = Math.sqrt(dir.x * dir.x + dir.y * dir.y)
  if (!(Number.isFinite(l) && l > 0)) return { x: dir.x, y: dir.y }
  const dx = dir.x / l
  const dy = dir.y / l
  const aa = Number.isFinite(a) ? clamp(a, -0.6, 0.6) : 0
  const rgtX = dy
  const rgtY = -dx
  const k = CUE.squirt * aa * squirtPower(power)
  const sx = dx - k * rgtX
  const sy = dy - k * rgtY
  const sl = Math.sqrt(sx * sx + sy * sy)
  return { x: sx / sl, y: sy / sl }
}

export function miscueChance(norm: number, power: number): number {
  const n = Number.isFinite(norm) ? Math.max(0, norm) : 0
  let base = MIS_CURVE[MIS_CURVE.length - 1]![1]
  if (n <= MIS_CURVE[0]![0]) base = 0
  else if (n < MIS_CURVE[MIS_CURVE.length - 1]![0]) {
    for (let i = 1; i < MIS_CURVE.length; i++) {
      const [x1, y1] = MIS_CURVE[i]!
      const [x0, y0] = MIS_CURVE[i - 1]!
      if (n <= x1) {
        base = y0 + ((n - x0) / (x1 - x0)) * (y1 - y0)
        break
      }
    }
  }
  const p = Number.isFinite(power) ? clamp(power / POWER_MAX, 0, 1) : 0
  const factor = 0.5 + 0.5 * p
  return clamp(base * factor, 0, 1)
}

/**
 * Strikes the cue ball (id 0, must exist and be on the table) as an impulse along the cue
 * axis c = (d·cosE, −elev) through the tip contact point r = R·(a·rgt + b·up' − √(1−a²−b²)·c)
 * (rgt = d rotated −90°, up' = rgt × c). P = (1 + eTip)·power / (1/M + 1/mEff) with
 * 1/mEff = 1/m + |r × c|²/I; v_xy = J_xy/m, w = (r × J)/I. The downward part of J presses the
 * ball into the slate. The slate reaction is its own impulse at the contact point (0, 0, −R):
 * normal part N = m·(1 + jumpE)·|J_z|/m, so vz = jumpE·|J_z|/m (a jump, only if at least
 * CUE.jumpMinVz, else vz = 0; z = 0 at the start), plus impulsive cloth friction F = min(muSlide·N, 2/7·m·|u|) against the
 * contact slip u = v_xy + ω × (0, 0, −R) (2/7·m·|u| stops the slip exactly), Δv = F/m,
 * Δω = (r × F)/I. A massé therefore starts curving during the stroke. Squirt turns v_xy by tan ≈ squirt·a away from the hit side.
 * Miscue: decided by `shot.miscue` when given, else by `shot.miscueRoll < miscueChance(norm, power)`
 * when a roll is given, else by the old deterministic rule `√(a² + b²) > CUE.miscue` after clamping;
 * on a miscue v and vz × miscueKeep (vz again dropped below jumpMinVz), no spin.
 * The ball's previous motion is replaced; other balls are untouched. power 0 changes nothing.
 * `speed` = horizontal ball speed afterwards.
 */
export function strikeCue(w: World, shot: Shot): { miscue: boolean; speed: number } {
  const cue = w.balls.find((b) => b.id === 0)
  if (!cue || cue.potted) throw new Error('no cue ball on the table')
  const { dir } = shot
  if (![dir.x, dir.y, shot.power, shot.a, shot.b, shot.elev].every(Number.isFinite))
    throw new Error('shot values must be finite')
  const l = Math.sqrt(dir.x * dir.x + dir.y * dir.y)
  if (!(l > 0)) throw new Error('shot direction must be non-zero')
  const power = clamp(shot.power, 0, STRIKE_POWER_MAX)
  if (power === 0) return { miscue: false, speed: 0 }
  const a = clamp(shot.a, -0.6, 0.6)
  const b = clamp(shot.b, -0.6, 0.6)
  const elev = clamp(shot.elev, 0, 0.95)
  const norm = Math.sqrt(a * a + b * b)

  const { R, m } = w.table
  const I = 0.4 * m * R * R
  const cosE = Math.sqrt(1 - elev * elev)
  const dx = dir.x / l
  const dy = dir.y / l
  const rgt = { x: dy, y: -dx, z: 0 }
  const c = { x: dx * cosE, y: dy * cosE, z: -elev }
  const up = cross3(rgt, c)
  const s = Math.sqrt(1 - a * a - b * b)
  const r = {
    x: R * (a * rgt.x + b * up.x - s * c.x),
    y: R * (a * rgt.y + b * up.y - s * c.y),
    z: R * (a * rgt.z + b * up.z - s * c.z),
  }
  const rc = cross3(r, c)
  const invEff = 1 / m + (rc.x * rc.x + rc.y * rc.y + rc.z * rc.z) / I
  const P = ((1 + CUE.eTip) * power) / (1 / CUE.mass + invEff)

  // horizontal velocity along d, turned by the squirt angle away from the hit side (same source as the guide)
  const vh = (P * cosE) / m
  const launch = cueLaunchDir(dir, a, power)
  let vx = vh * launch.x
  let vy = vh * launch.y
  const k = (P / I) * SPIN_CALIBRATION * spinEffect(norm, power)
  let wx = k * rc.x
  let wy = k * rc.y
  let wz = k * rc.z
  // slate reaction at the contact point (0, 0, -R)
  const down = (P * elev) / m
  let vz = CUE.jumpE * down
  if (vz < CUE.jumpMinVz) vz = 0
  const ux = vx - R * wy
  const uy = vy + R * wx
  const ul = Math.sqrt(ux * ux + uy * uy)
  if (down > 0 && ul > 0) {
    const N = m * (1 + CUE.jumpE) * down
    const f = Math.min(w.table.physics.muSlide * N, (2 / 7) * m * ul)
    const fx = (-f * ux) / ul
    const fy = (-f * uy) / ul
    vx += fx / m
    vy += fy / m
    // r × F with r = (0, 0, -R), F = (fx, fy, 0): (R·fy, -R·fx, 0)
    wx += (R * fy) / I
    wy -= (R * fx) / I
  }

  let miscue: boolean
  if (typeof shot.miscue === 'boolean') miscue = shot.miscue
  else if (typeof shot.miscueRoll === 'number' && Number.isFinite(shot.miscueRoll)) miscue = shot.miscueRoll < miscueChance(norm, power)
  else miscue = norm > CUE.miscue
  if (miscue) {
    vx *= CUE.miscueKeep
    vy *= CUE.miscueKeep
    vz *= CUE.miscueKeep
    if (vz < CUE.jumpMinVz) vz = 0
    wx = 0
    wy = 0
    wz = 0
  }
  cue.v = { x: vx, y: vy }
  cue.w = { x: wx, y: wy, z: wz }
  cue.z = 0
  cue.vz = vz
  return { miscue, speed: Math.sqrt(vx * vx + vy * vy) }
}
