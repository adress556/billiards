import { describe, expect, it } from 'vitest'
import { computeSnapTargets, MagneticSnap, SNAP_ENTER, SNAP_EXIT } from '../../client/src/aim/snap.ts'
import { computeTrajectory, refineGuideLines } from '../../client/src/aim/trajectory.ts'
import { guideBounds, guideLines, shotContact } from '../../client/src/aim/predict.ts'
import { effectiveShot, newGame, play, rollMiscue, type Game } from '../../shared/game/index.ts'
import { makeTable, rackPool, type World } from '../../shared/sim/index.ts'

describe('computeTrajectory', () => {
  it('traces cue ball and struck object ball paths without mutating the source world', () => {
    const table = makeTable('pool')
    const balls = rackPool(table, () => 0)
    const world: World = { table, balls }
    const cue = balls.find((b) => b.id === 0)!
    const before = { x: cue.p.x, y: cue.p.y }

    const traj = computeTrajectory(world, table, before, { dir: { x: 1, y: 0 }, power: 4, a: 0, b: 0, elev: 0.087 }, 60)
    expect(traj.powerPct).toBe(60)
    expect(traj.tracks.length).toBeGreaterThan(1)
    const cueTrack = traj.tracks.find((t) => t.cue)
    expect(cueTrack).toBeDefined()
    expect(cueTrack!.points.length).toBeGreaterThan(2)
    // source world untouched
    expect(cue.p).toEqual(before)
    expect(cue.v).toEqual({ x: 0, y: 0 })
  })

  it('P6d.2 refineGuideLines keeps the classic short lines and aligns their direction with the simulated stroke', () => {
    const table = makeTable('pool')
    const balls = rackPool(table, () => 0)
    const world: World = { table, balls }
    const cue = balls.find((b) => b.id === 0)!
    const shot = { dir: { x: 1, y: 0 }, power: 7.2, a: 0, b: 0, elev: 0.087 }
    const traj = computeTrajectory(world, table, cue.p, shot, 100)
    expect(traj.firstHitId).not.toBeNull()
    const contact = shotContact(world, table, shot, cue.p)
    const base = guideLines(cue.p, contact, shot.dir, 3, { table, b: 0, power: 1 })
    const refined = refineGuideLines(base, traj, guideBounds(table))
    expect(refined.cuePath).toBe(base.cuePath)
    expect(refined.objectDir).toBeDefined()
    const obj = traj.tracks.find((t) => t.id === traj.firstHitId)!
    const dx = obj.points[1]!.x - obj.points[0]!.x
    const dy = obj.points[1]!.y - obj.points[0]!.y
    const l = Math.hypot(dx, dy)
    const ro = refined.objectDir!
    const rl = Math.hypot(ro.x, ro.y)
    expect((ro.x * dx + ro.y * dy) / (rl * l)).toBeGreaterThan(0.999)
    expect(Object.keys(refined).sort()).toEqual(['cuePath', 'objectDir']) // full-ball stun: no cue-after line
  })

  it('judges 8-ball pots against the called pocket (good only in called pocket, skull in any other pocket)', () => {
    const g = newGame('8ball', 1, 0)
    const table = g.world.table
    // Clear all solids so player 0 is legally on the 8-ball
    if (g.rules.kind === '8ball') {
      g.rules.phase = 'groups'
      g.rules.groups = ['solids', 'stripes']
      g.rules.turn = 0
    }
    const pk0 = table.pockets[0]!
    const dir = { x: pk0.c.x, y: pk0.c.y }
    const len = Math.hypot(dir.x, dir.y)
    const u = { x: dir.x / len, y: dir.y / len }
    const cuePos = { x: pk0.c.x - u.x * 0.45, y: pk0.c.y - u.y * 0.45 }
    const eightPos = { x: pk0.c.x - u.x * 0.2, y: pk0.c.y - u.y * 0.2 }
    for (const b of g.world.balls) {
      if (b.id === 0) {
        b.p = { ...cuePos }
        b.potted = false
      } else if (b.id === 8) {
        b.p = { ...eightPos }
        b.potted = false
      } else {
        b.potted = true
      }
    }
    const shot = { dir: u, power: 3, a: 0, b: 0, elev: 0.087 }
    // Calling pocket 0 (where the 8-ball actually drops) -> good
    const right = computeTrajectory(g.world, table, cuePos, shot, 50, false, g, false, 0)
    expect(right.verdict).toBe('good')
    // Calling a different pocket (e.g. pocket 1) -> skull (instant loss)
    const wrong = computeTrajectory(g.world, table, cuePos, shot, 50, false, g, false, 1)
    expect(wrong.verdict).toBe('skull')
    // Calling no pocket -> skull
    const none = computeTrajectory(g.world, table, cuePos, shot, 50, false, g, false, null)
    expect(none.verdict).toBe('skull')

    // Snap targets for the 8-ball only include the called pocket
    const targetsRight = computeSnapTargets(g, table, cuePos, false, 0)
    expect(targetsRight.length).toBe(1)
    expect(targetsRight[0]!.ballId).toBe(8)
    const targetsWrong = computeSnapTargets(g, table, cuePos, false, 1)
    expect(targetsWrong.every((t) => Math.abs(t.dir.x * u.x + t.dir.y * u.y) < 0.99)).toBe(true)
  })
})

describe('MagneticSnap', () => {
  it('locks onto a target within SNAP_ENTER, resists jitter, and breaks free past SNAP_EXIT', () => {
    const mag = new MagneticSnap()
    const target = { angle: 0, dir: { x: 1, y: 0 }, ballId: 1 }
    // start outside capture cone, turn into it
    const d0 = { x: Math.cos(0.05), y: Math.sin(0.05) }
    const locked = mag.turn(d0, -0.04, false, [target])
    expect(mag.snapped).toBe(true)
    expect(locked).toEqual(target.dir)
    // small jitter stays locked
    const held = mag.turn(locked, SNAP_ENTER * 0.5, false, [target])
    expect(mag.snapped).toBe(true)
    expect(held).toEqual(target.dir)
    // pushing past SNAP_EXIT breaks free
    const freed = mag.turn(held, SNAP_EXIT, false, [target])
    expect(mag.snapped).toBe(false)
    expect(Math.atan2(freed.y, freed.x)).toBeGreaterThan(SNAP_EXIT)
  })
})


describe('P6d preview = real physics: computeTrajectory vs play on cut shots', () => {
  /** An 8-ball position with only the cue ball and ball 1 (solids, on): a cut shot aiming the ghost ball by `angle`. */
  function cutPosition(angle: number, d = 0.55): { g: Game; cue: { x: number; y: number }; dir: { x: number; y: number } } {
    const g = newGame('8ball', 3, 0)
    const t = g.world.table
    const R = t.R
    const r = g.rules as Extract<Game['rules'], { kind: '8ball' }>
    r.phase = 'groups'
    r.groups = ['solids', 'stripes']
    r.turn = 0
    r.ballInHand = 'none'
    g.shotNo = 6
    const obj = { x: -0.2, y: 0.12 }
    const ghost = { x: obj.x - 2 * R, y: obj.y } // object ball heads along +x
    const dir = { x: Math.cos(angle), y: Math.sin(angle) }
    const cue = { x: ghost.x - dir.x * d, y: ghost.y - dir.y * d }
    for (const b of g.world.balls) {
      if (b.id === 0 || b.id === 1) {
        Object.assign(b, { p: { ...(b.id === 0 ? cue : obj) }, v: { x: 0, y: 0 }, w: { x: 0, y: 0, z: 0 }, z: 0, vz: 0, potted: false })
      } else {
        Object.assign(b, { p: { x: 0, y: 0 }, v: { x: 0, y: 0 }, w: { x: 0, y: 0, z: 0 }, z: 0, vz: 0, potted: true })
      }
    }
    return { g, cue, dir }
  }

  it('54 cut shots (cut angles × side spin × tip height × power): cue ball and first object ball end within 1 cm or in a pocket', () => {
    let compared = 0
    let movedCue = 0
    let pottedCue = 0
    const angles = [0.18, -0.28, 0.5]
    const spins = [-0.35, 0, 0.35]
    const heights = [-0.25, 0.25]
    const powers = [2, 4.5, 7.2]
    for (const angle of angles) {
      for (const a of spins) {
        for (const b of heights) {
          for (const power of powers) {
            const { g, cue, dir } = cutPosition(angle)
            const base = { dir, power, a, b, elev: 0.087 }
            const eff = effectiveShot(g, base)
            // the same deterministic miscue roll as the session's preview and `fire`
            const { miscue } = rollMiscue(g.seed, g.shotNo, g.rules.turn, eff.a, eff.b, eff.power)
            const shot = { ...eff, miscue }
            const preview = computeTrajectory(g.world, g.world.table, cue, shot, 50, false, g, false, null)
            const res = play(g, { shot })
            expect(res.ok, `angle ${angle} a ${a} b ${b} power ${power}`).toBe(true)
            const events = res.ok ? res.events : []
            const firstBall = events.find((e) => e.type === 'ball' && (e.a === 0 || e.b === 0))!
            expect(firstBall, 'the cut shot must hit the object ball').toBeDefined()
            const objId = firstBall.a === 0 ? firstBall.b! : firstBall.a
            expect(objId).toBe(1)
            expect(preview.firstHitId).toBe(objId)
            // the refined guide stays short (no full track) and points along the simulated object path
            const contact = shotContact(g.world, g.world.table, shot, cue)
            const baseGuide = guideLines(cue, contact, eff.dir, 3, { table: g.world.table, b: eff.b, power: eff.power / 8 })
            const refined = refineGuideLines(baseGuide, preview, guideBounds(g.world.table))
            expect(refined.cuePath.length).toBeLessThanOrEqual(3)

            const cueTrack = preview.tracks.find((tr) => tr.cue)!
            expect(cueTrack).toBeDefined()
            const cueAfter = g.world.balls.find((x) => x.id === 0)!
            expect(cueTrack.potted, `cue potted flag (angle ${angle} a ${a} b ${b} power ${power})`).toBe(cueAfter.potted)
            if (cueAfter.potted) pottedCue++
            else {
              const end = cueTrack.points[cueTrack.points.length - 1]!
              const dist = Math.hypot(end.x - cueAfter.p.x, end.y - cueAfter.p.y)
              expect(dist, `cue endpoint (angle ${angle} a ${a} b ${b} power ${power})`).toBeLessThanOrEqual(0.01)
            }
            if (Math.hypot(cueTrack.points[cueTrack.points.length - 1]!.x - cue.x, cueTrack.points[cueTrack.points.length - 1]!.y - cue.y) > 0.2) movedCue++

            const objTrack = preview.tracks.find((tr) => tr.id === objId)!
            expect(objTrack).toBeDefined()
            const objAfter = g.world.balls.find((x) => x.id === objId)!
            expect(objTrack.potted, `object ball potted flag (angle ${angle} a ${a} b ${b} power ${power})`).toBe(objAfter.potted)
            if (!objAfter.potted) {
              const end = objTrack.points[objTrack.points.length - 1]!
              const dist = Math.hypot(end.x - objAfter.p.x, end.y - objAfter.p.y)
              expect(dist, `object ball endpoint (angle ${angle} a ${a} b ${b} power ${power})`).toBeLessThanOrEqual(0.01)
            }
            compared++
          }
        }
      }
    }
    expect(compared).toBe(54)
    expect(movedCue).toBeGreaterThan(40) // the shots really travel, not just stop in place
    expect(pottedCue).toBeGreaterThan(0) // and some scratch, exercising the potted path too
  }, 120_000)
})
