import type { PerspectiveCamera } from 'three'
import type { GuideLevel } from '../params.ts'
import type { CamMode } from '../render/camera.ts'
import type { createFlow } from './flow.ts'
import type { createHud } from './hud.ts'
import type { Session } from './session.ts'
import type { TableScene } from './table-scene.ts'
import { isBreakPlacement } from '../ui/hint.ts'
import type { TrajOverlay } from '../ui/traj-overlay.ts'

export interface FrameUiDeps {
  camera: PerspectiveCamera
  /** A fixed screenshot view: no guides, no markers. */
  fixedView: boolean
  hudHidden: boolean
  reduced: () => boolean
  guideLevel: () => GuideLevel
  /** Secret full-trajectory preview toggle (keyboard X / controller RB+LT). */
  cheat?: () => boolean
  trajOverlay?: TrajOverlay
  menuUp: () => boolean
  opponentOverview: (on: boolean) => void
  chosenCam: () => CamMode
  setCam: (m: CamMode) => void
  hud: ReturnType<typeof createHud>
  flow: ReturnType<typeof createFlow>
  spin: { update(visible: boolean): void }
  badges: { frame(s: { slow: boolean; replaying: boolean }): void }
  /** Measures the HUD over the picture for the overview cameras (not while a stroke plays: nothing moves then). */
  measureSafe: () => void
  /** Rewrites the scoreboard's pocket windows when the camera, the view or the scoreboard changed (reads layout, writes only on a change). */
  pocketMask: () => void
}

/**
 * Everything on the table and round it that follows the session once per frame: the cue guides, the place marker and
 * the called pocket, the spin panel, the flow (scoreboard, prompt, dialogs) and the HUD buttons. The camera shows the
 * whole table while placing the cue ball or calling the 8, then restores the selected camera.
 * While a stroke starts and runs (`busy`) the page's DOM stays as it is (flow and HUD hold their state).
 */
export function frameUi(d: FrameUiDeps, ts: TableScene, s: Session, time: number): void {
  const playing = s.playing()
  const replaying = s.replaying
  const busy = s.striking || playing
  // P6d: the physics preview (one deterministic simulation, the same shot as `play`) shows for every normal aim and
  // pull, unless the guides are switched off entirely (key G, level 'off'); the computer's turn keeps none.
  // P6d.2: the guides stay the classic short lines; the simulated stroke only refines their directions (no full
  // trajectories or per-ball colours). The secret cheat keeps the verdict / potted card overlay.
  const level = d.guideLevel()
  const traj = !d.fixedView && level !== 'off' && !s.aiOwns() ? s.trajectory() : null
  const cheat = d.cheat?.() === true
  ts.guides.set(d.fixedView ? null : s.guide(), level, traj)
  ts.guides.update(d.camera)
  // the verdict / potted card stays the secret cheat preview's overlay (key X+C / swipe)
  d.trajOverlay?.update(s.kind, d.hudHidden || d.menuUp() || !cheat ? null : traj)
  const mk = d.fixedView ? null : s.marker()
  ts.marker.show(mk?.p ?? null, mk?.state)
  ts.marker.setZone(mk?.zone ?? null)
  ts.marker.showPocket(d.fixedView || busy ? null : s.calledPocket())
  ts.marker.update(time, d.reduced())
  d.spin.update(!d.hudHidden && s.canAim())
  if (!d.hudHidden) d.badges.frame({ slow: s.slow, replaying: s.replaying })
  d.flow.frame(busy)
  const menu = d.menuUp()
  d.hud.frame({
    // the aiming hint gives way to a prompt, except the reminder that the placed cue ball can still be moved
    hint: s.canAim() && !d.flow.promptShown() && !menu,
    repick: { movable: s.canReplace() && !d.flow.promptShown(), situation: `${s.kind}:${s.shots.game.seed}:${s.shots.game.shotNo}`, breakPlacement: isBreakPlacement(s.shots.game) },
    training: s.mode === 'training' && !menu,
    undo: s.undoable() > 0,
    replace: s.canReplace() && !menu,
    recall: s.canRecall() && !menu,
    replay: (s.canReplay() || s.replaying) && !menu,
    menu,
    // a replay is not a locked stroke: the HUD (camera button, its menu) stays usable while the last stroke plays again
    busy: s.striking || (playing && !replaying),
    over: s.shots.game.rules.phase === 'over',
  })
  // the place / call top view waits for the camera's hold after a stroke
  // (a drag that picked the placed cue ball up again holds the camera and its framing until it is let go)
  const hold = s.holdView()
  const opponent = !d.fixedView && !menu && s.watchingOpponent()
  if (!s.camHeld()) {
    const tableTask = !d.fixedView && !menu && !busy && !hold && (s.placing() || s.calling())
    d.opponentOverview(opponent || tableTask)
    if (opponent || tableTask) d.setCam('top')
    else if (!d.fixedView && !busy && !hold) d.setCam(d.chosenCam())
  }
  if (!busy && !hold) {
    d.measureSafe()
    d.pocketMask()
  }
}
