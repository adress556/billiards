import * as THREE from 'three'
import type { Table } from '../../../shared/sim/index.ts'
import type { Quality } from './quality.ts'
import { ROOM_GAP, ROOM_MIN_CEILING } from './room-space.ts'
import { tableDims } from './table-geom.ts'
import type { RoomDeps } from './room.ts'

/** UVs in metres for box-like geometry (same convention as the club room: grain/boards never stretch). */
function metreUV(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const p = geo.attributes.position!
  const n = geo.attributes.normal!
  const uv = geo.attributes.uv!
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i))
    const ay = Math.abs(n.getY(i))
    const az = Math.abs(n.getZ(i))
    if (ax >= ay && ax >= az) uv.setXY(i, p.getZ(i), p.getY(i))
    else if (ay >= az) uv.setXY(i, p.getX(i), p.getZ(i))
    else uv.setXY(i, p.getX(i), p.getY(i))
  }
  uv.needsUpdate = true
  return geo
}

/**
 * The private billiard room: a quiet, clean salon — warm oak floor, deep bottle-green panelled walls, pale plaster
 * ceiling with a recessed warm light cove, a slim sideboard and cue rack, two soft practical wall lights.
 * No crowd, no bar, no clutter: the table stays the brightest, cleanest thing in the room.
 */
export function buildPrivateRoom(t: Table, q: Quality, deps: RoomDeps): THREE.Group {
  const g = new THREE.Group()
  g.name = 'room'
  const fy = tableDims(t).floor
  const hx = t.length / 2 + ROOM_GAP.x
  const hz = t.width / 2 + ROOM_GAP.z
  const H = ROOM_MIN_CEILING

  const box = (w: number, h: number, d: number, x: number, y: number, z: number) =>
    metreUV(new THREE.BoxGeometry(w, h, d).translate(x, y, z))
  const add = (name: string, geo: THREE.BufferGeometry, mat: THREE.Material, cast = false, receive = true) => {
    const m = new THREE.Mesh(geo, mat)
    m.name = name
    m.castShadow = cast
    m.receiveShadow = receive
    g.add(m)
    return m
  }

  const floorTex = deps.surface('floor', q, 1 / 1.7)
  const floorGeo = new THREE.PlaneGeometry(2 * hx, 2 * hz).rotateX(-Math.PI / 2)
  const pos = floorGeo.attributes.position!
  const uv = floorGeo.attributes.uv!
  for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getZ(i), pos.getX(i))
  add(
    'floor',
    floorGeo.translate(0, fy, 0),
    new THREE.MeshStandardMaterial({
      name: 'floor',
      color: 0x7d6f5c,
      map: floorTex.map,
      roughnessMap: floorTex.roughnessMap ?? null,
      roughness: floorTex.roughnessMap ? 1.15 : 0.72,
      envMapIntensity: 0.55,
    }),
    false,
    false,
  )

  // A tailored rug under the table frames it in the overhead view and hides the busy boards near the camera.
  const d = tableDims(t)
  const rugW = Math.min(2 * hx - 0.9, t.length + 5.8)
  const rugD = Math.min(2 * hz - 0.9, t.width + 5.4)
  const rugMat = new THREE.MeshStandardMaterial({ name: 'rug', color: 0x2a4038, roughness: 0.96, envMapIntensity: 0.55 })
  add('rug', new THREE.PlaneGeometry(rugW, rugD).rotateX(-Math.PI / 2).translate(0, fy + 0.003, 0), rugMat, false, false)
  const rugTrim = new THREE.MeshStandardMaterial({ name: 'rug-trim', color: 0xa48f63, roughness: 0.82, envMapIntensity: 0.5 })
  const trimW = 0.035
  add('rug-trim', new THREE.PlaneGeometry(rugW - 0.24, trimW).rotateX(-Math.PI / 2).translate(0, fy + 0.004, rugD / 2 - 0.17), rugTrim, false, false)
  add('rug-trim', new THREE.PlaneGeometry(rugW - 0.24, trimW).rotateX(-Math.PI / 2).translate(0, fy + 0.004, -rugD / 2 + 0.17), rugTrim, false, false)
  add('rug-trim', new THREE.PlaneGeometry(trimW, rugD - 0.24).rotateX(-Math.PI / 2).translate(rugW / 2 - 0.17, fy + 0.004, 0), rugTrim, false, false)
  add('rug-trim', new THREE.PlaneGeometry(trimW, rugD - 0.24).rotateX(-Math.PI / 2).translate(-rugW / 2 + 0.17, fy + 0.004, 0), rugTrim, false, false)

  // pale ceiling with a recessed warm cove ring
  const ceilingMat = new THREE.MeshStandardMaterial({ name: 'ceiling', color: 0xe4dac8, roughness: 0.92, emissive: 0x736250, emissiveIntensity: 0.55 })
  add('ceiling', new THREE.PlaneGeometry(2 * hx, 2 * hz).rotateX(Math.PI / 2).translate(0, fy + H, 0), ceilingMat, false, true)
  const coveMat = new THREE.MeshBasicMaterial({ name: 'cove', color: 0xffe2b4 })
  const insetX = 0.7
  const insetZ = 0.7
  const strip = (w: number, d: number, x: number, z: number) =>
    add('cove-strip', new THREE.BoxGeometry(w, 0.025, d).translate(x, fy + H - 0.045, z), coveMat, false, false)
  strip(2 * hx - 2 * insetX, 0.11, 0, hz - insetZ)
  strip(2 * hx - 2 * insetX, 0.11, 0, -hz + insetZ)
  strip(0.11, 2 * hz - 2 * insetZ, hx - insetX, 0)
  strip(0.11, 2 * hz - 2 * insetZ, -hx + insetX, 0)

  // walls: deep green plaster with oak wainscot below
  const wallMat = new THREE.MeshStandardMaterial({ name: 'wall', color: 0x25483d, roughness: 0.9, envMapIntensity: 0.48, emissive: 0x152a23, emissiveIntensity: 0.35 })
  const wainMat = new THREE.MeshStandardMaterial({ name: 'wainscot', color: 0x4a3324, roughness: 0.62, envMapIntensity: 0.5 })
  const trimMat = new THREE.MeshStandardMaterial({ name: 'trim', color: 0x2c1d14, roughness: 0.55, envMapIntensity: 0.5 })
  const wainH = 1.05
  const wallH = H
  const wall = (w: number, x: number, z: number, rotY = 0) => {
    const geo = new THREE.PlaneGeometry(w, wallH)
    const m = add('wall', geo.translate(0, wallH / 2, 0).rotateY(rotY).translate(x, fy, z), wallMat)
    return m
  }
  wall(2 * hx, 0, -hz)
  wall(2 * hx, 0, hz, Math.PI)
  wall(2 * hz, -hx, 0, Math.PI / 2)
  wall(2 * hz, hx, 0, -Math.PI / 2)
  // wainscot panels (inset slightly from walls)
  const wain = (w: number, d: number, x: number, z: number) => add('wainscot', box(w, wainH, d, x, fy + wainH / 2, z), wainMat)
  wain(2 * hx, 0.06, 0, -hz + 0.03)
  wain(2 * hx, 0.06, 0, hz - 0.03)
  wain(0.06, 2 * hz, -hx + 0.03, 0)
  wain(0.06, 2 * hz, hx - 0.03, 0)
  // skirting + dado rail
  const trim = (w: number, h: number, d: number, x: number, y: number, z: number) => add('trim', box(w, h, d, x, y, z), trimMat)
  trim(2 * hx, 0.09, 0.09, 0, fy + 0.045, -hz + 0.045)
  trim(2 * hx, 0.09, 0.09, 0, fy + 0.045, hz - 0.045)
  trim(0.09, 0.09, 2 * hz, -hx + 0.045, fy + 0.045, 0)
  trim(0.09, 0.09, 2 * hz, hx - 0.045, fy + 0.045, 0)
  trim(2 * hx, 0.045, 0.08, 0, fy + wainH, -hz + 0.04)
  trim(2 * hx, 0.045, 0.08, 0, fy + wainH, hz - 0.04)
  // vertical oak slat panel on the far wall (behind the table), centred and clean
  const slatMat = new THREE.MeshStandardMaterial({ name: 'slat', color: 0x6c4a32, roughness: 0.52, envMapIntensity: 0.55 })
  const slatW = Math.min(2.8, t.length * 0.62)
  for (let x = -slatW / 2; x <= slatW / 2 + 1e-6; x += 0.14) {
    add('slat', box(0.055, wallH - wainH - 0.12, 0.035, x, fy + wainH + (wallH - wainH) / 2, -hz + 0.055), slatMat)
  }
  // warm LED line above the slats
  const ledMat = new THREE.MeshBasicMaterial({ name: 'led', color: 0xffd9a0 })
  add('slat-led', box(slatW + 0.24, 0.022, 0.03, 0, fy + wallH - 0.12, -hz + 0.075), ledMat, false, false)

  // sideboard on the far wall, low and minimal, with two warm table lamps implied by the practical lights
  const sideW = Math.min(2.2, t.length * 0.45)
  const sideMat = new THREE.MeshStandardMaterial({ name: 'sideboard', color: 0x3d2a1d, roughness: 0.42, envMapIntensity: 0.55 })
  add('sideboard', box(sideW, 0.72, 0.42, 0, fy + 0.36, -hz + 0.27), sideMat, true, true)
  const sideTopMat = new THREE.MeshStandardMaterial({ name: 'sideboard-top', color: 0x2a1c14, roughness: 0.28 })
  add('sideboard-top', box(sideW + 0.06, 0.045, 0.47, 0, fy + 0.74, -hz + 0.27), sideTopMat, true, true)

  // a simple cue rack on the left wall (no logos/text): three tapered wooden cues on small hooks
  const cueWood = new THREE.MeshPhysicalMaterial({ name: 'rack-cue', color: 0xb28b5e, roughness: 0.36, clearcoat: 0.5, clearcoatRoughness: 0.2 })
  const rackMat = new THREE.MeshStandardMaterial({ name: 'rack', color: 0x2d1d14, roughness: 0.5 })
  const rx = -hx + 0.09
  add('cue-rack', box(0.045, 0.06, 1.5, rx, fy + 1.72, 0), rackMat)
  add('cue-rack-low', box(0.045, 0.06, 1.5, rx, fy + 0.9, 0), rackMat)
  for (const z of [-0.48, 0, 0.48]) {
    const cue = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.007, 1.46, 10), cueWood)
    cue.name = 'rack-cue'
    cue.position.set(rx + 0.055, fy + 1.31, z)
    cue.castShadow = false
    g.add(cue)
  }

  // practical wall lights on both long walls, warm and soft; actual PointLights give the room real depth
  const sconceMat = new THREE.MeshBasicMaterial({ name: 'sconce', color: 0xffe6c2 })
  const lampMetal = new THREE.MeshStandardMaterial({ name: 'sconce-metal', color: 0x8f6f3f, metalness: 1, roughness: 0.34 })
  const sconceZ = 0
  for (const sx of [-1, 1]) {
    const wx = sx * (hx - 0.12)
    for (const sz of [-hz * 0.52, hz * 0.52]) {
      add('sconce-plate', box(0.035, 0.34, 0.12, wx, fy + 1.95, sz), lampMetal)
      add('sconce-shade', box(0.07, 0.2, 0.26, wx - sx * 0.06, fy + 1.95, sz), sconceMat, false, false)
      const pl = new THREE.PointLight(0xffd9a8, 3.2, 5.5, 2)
      pl.name = 'practical-light'
      pl.position.set(wx - sx * 0.28, fy + 2.05, sz)
      g.add(pl)
    }
  }
  void sconceZ

  // a soft extra fill so the green walls and floor read clearly on every quality level (no shadows, cheap)
  const fill = new THREE.PointLight(0xffe2bd, q === 'low' ? 5 : 3.5, 11, 2)
  fill.name = 'room-fill'
  fill.position.set(0, fy + H - 0.55, 0)
  g.add(fill)

  return g
}
