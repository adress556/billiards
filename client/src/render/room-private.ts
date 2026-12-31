import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Table } from '../../../shared/sim/index.ts'
import type { Quality } from './quality.ts'
import { ROOM_GAP, ROOM_MIN_CEILING } from './room-space.ts'
import { tableDims } from './table-geom.ts'
import { mahoganyTexture, tileNoise } from './textures.ts'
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

const hasDom = (): boolean => typeof document !== 'undefined'

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] | null {
  if (!hasDom()) return null
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return [c, c.getContext('2d')!]
}

/** Seeded pseudo-random, so the room looks the same on every visit. */
function rng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 4294967296
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Procedural room textures (no photo sources: crisp at every size and free of seams)
// ---------------------------------------------------------------------------------------------------------------

/** Loop-pile carpet in slate blue-grey (as in the reference billiard rooms): tile 0.6 m, soft mottle, no pixel grain. */
function carpetTexture(q: Quality): THREE.CanvasTexture | null {
  const c0 = makeCanvas(q === 'low' ? 256 : 512, q === 'low' ? 256 : 512)
  if (!c0) return null
  const [c, g] = c0
  const S = c.width
  const img = g.createImageData(S, S)
  const d = img.data
  const r = rng(311)
  const broad = tileNoise(5, 5, r)
  const mid = tileNoise(18, 18, r)
  const pile = tileNoise(64, 64, r)
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const u = (x + 0.5) / S
      const v = (y + 0.5) / S
      const k = 1 + (broad(u, v) - 0.5) * 0.16 + (mid(u, v) - 0.5) * 0.14 + (pile(u, v) - 0.5) * 0.1
      // slate blue with a faint violet undertone (reference photo 4), never flat
      const i = (y * S + x) * 4
      d[i] = Math.min(255, 56 * k + (mid(u, v) - 0.5) * 6)
      d[i + 1] = Math.min(255, 66 * k)
      d[i + 2] = Math.min(255, 84 * k + 4)
      d[i + 3] = 255
    }
  g.putImageData(img, 0, 0)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.anisotropy = 8
  return t
}

/** Cream panelled wall: 12.5 cm wood planks with vertical grain, a fine groove between planks and warm tone drift. */
function panelTexture(q: Quality): THREE.CanvasTexture | null {
  const S = q === 'low' ? 256 : 512
  const c0 = makeCanvas(S, S)
  if (!c0) return null
  const [c, g] = c0
  const img = g.createImageData(S, S)
  const d = img.data
  const r = rng(577)
  const broad = tileNoise(3, 2, r)
  const grain = tileNoise(40, 6, r) // streaks along v (vertical planks)
  const fine = tileNoise(120, 10, r)
  const planks = 8
  const tone = Array.from({ length: planks }, () => (r() - 0.5) * 0.1)
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const u = (x + 0.5) / S
      const v = 1 - (y + 0.5) / S
      const pi = Math.min(planks - 1, Math.floor(u * planks))
      const fu = u * planks - pi // 0..1 across one plank
      // groove: a dark seam and a tiny highlight on the next plank's edge
      const seam = Math.exp(-((Math.min(fu, 1 - fu) * 60) ** 2)) // 1 at the seam
      const k = 1 + tone[pi]! + (broad(u, v) - 0.5) * 0.07 + (grain(u, v) - 0.5) * 0.1 + (fine(u, v) - 0.5) * 0.05
      const shade = 1 - seam * 0.3
      const i = (y * S + x) * 4
      // warm cream oak panel
      d[i] = Math.min(255, 214 * k * shade)
      d[i + 1] = Math.min(255, 205 * k * shade)
      d[i + 2] = Math.min(255, 190 * k * shade)
      d[i + 3] = 255
    }
  g.putImageData(img, 0, 0)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.anisotropy = 8
  return t
}

/** Woven throw-pillow cover: charcoal ground with an ivory diamond lattice (like the patterned cushions in the photos). */
function pillowTexture(): THREE.CanvasTexture | null {
  const c0 = makeCanvas(256, 256)
  if (!c0) return null
  const [c, g] = c0
  g.fillStyle = '#2b2d31'
  g.fillRect(0, 0, 256, 256)
  g.strokeStyle = '#d9d2c2'
  g.lineWidth = 5
  for (let k = -8; k <= 8; k++) {
    g.beginPath()
    g.moveTo(k * 40, 0)
    g.lineTo(k * 40 + 256, 256)
    g.stroke()
    g.beginPath()
    g.moveTo(k * 40 + 256, 0)
    g.lineTo(k * 40, 256)
    g.stroke()
  }
  g.fillStyle = '#c9a45c'
  for (let y = 0; y <= 256; y += 40)
    for (let x = 0; x <= 256; x += 40) {
      g.beginPath()
      g.arc(x, y, 5, 0, Math.PI * 2)
      g.fill()
    }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(2, 2)
  return t
}

/** Sheer curtain folds: soft vertical pleats in warm white. */
function curtainTexture(): THREE.CanvasTexture | null {
  const c0 = makeCanvas(256, 256)
  if (!c0) return null
  const [c, g] = c0
  const img = g.createImageData(256, 256)
  for (let y = 0; y < 256; y++)
    for (let x = 0; x < 256; x++) {
      const u = x / 256
      const fold = 0.74 + 0.2 * Math.sin(u * Math.PI * 2 * 6) + 0.06 * Math.sin(u * Math.PI * 2 * 13 + 1.1)
      const v = 1 - y / 256
      const k = fold * (0.94 + v * 0.08)
      const i = (y * 256 + x) * 4
      img.data[i] = 236 * k
      img.data[i + 1] = 233 * k
      img.data[i + 2] = 228 * k
      img.data[i + 3] = 255
    }
  g.putImageData(img, 0, 0)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  return t
}

/** Wide panoramic canvas: a harbour city at night, warm windows and cool neon reflections on the water. */
function artCityTexture(): THREE.CanvasTexture | null {
  const c0 = makeCanvas(1024, 576)
  if (!c0) return null
  const [c, g] = c0
  const r = rng(41)
  // dusk sky: deep indigo to violet
  const sky = g.createLinearGradient(0, 0, 0, 400)
  sky.addColorStop(0, '#0a0f24')
  sky.addColorStop(0.55, '#1a2050')
  sky.addColorStop(1, '#3b2a58')
  g.fillStyle = sky
  g.fillRect(0, 0, 1024, 576)
  // distant glow
  const glow = g.createRadialGradient(560, 330, 20, 560, 330, 420)
  glow.addColorStop(0, 'rgba(255,120,90,0.4)')
  glow.addColorStop(0.5, 'rgba(120,80,180,0.18)')
  glow.addColorStop(1, 'rgba(20,20,60,0)')
  g.fillStyle = glow
  g.fillRect(0, 0, 1024, 576)
  // skyline: three layers of blocks with lit windows
  const layers = [
    { y: 330, h0: 80, h1: 190, col: '#141a38', win: 0.34, alpha: 0.9 },
    { y: 362, h0: 50, h1: 130, col: '#0d122a', win: 0.44, alpha: 1 },
  ]
  for (const L of layers) {
    let x = -10
    while (x < 1024) {
      const w = 26 + r() * 54
      const h = L.h0 + r() * (L.h1 - L.h0)
      g.fillStyle = L.col
      g.fillRect(x, L.y - h, w, h + 40)
      // windows
      for (let wy = L.y - h + 8; wy < L.y - 8; wy += 9) {
        for (let wx = x + 5; wx < x + w - 5; wx += 8) {
          if (r() < L.win) {
            const hue = r()
            g.fillStyle = hue < 0.55 ? 'rgba(255,206,120,0.92)' : hue < 0.8 ? 'rgba(120,210,255,0.86)' : 'rgba(255,130,170,0.85)'
            g.fillRect(wx, wy, 4.2, 4.6)
          }
        }
      }
      // roof beacons / neon crown on a few towers
      if (r() < 0.28) {
        g.fillStyle = r() < 0.5 ? '#ff4d6a' : '#4fd8ff'
        g.fillRect(x + w * 0.25, L.y - h - 3, w * 0.5, 3)
      }
      x += w + 2 + r() * 6
    }
  }
  // water: dark reflection with vertical smeared lights
  const water = g.createLinearGradient(0, 360, 0, 576)
  water.addColorStop(0, '#161c40')
  water.addColorStop(1, '#070a1c')
  g.fillStyle = water
  g.fillRect(0, 362, 1024, 214)
  for (let i = 0; i < 260; i++) {
    const x = r() * 1024
    const y = 366 + r() * 200
    const len = 6 + r() * 34
    const hue = r()
    g.fillStyle = hue < 0.5 ? 'rgba(255,196,110,0.34)' : hue < 0.8 ? 'rgba(110,200,255,0.3)' : 'rgba(255,110,150,0.28)'
    g.fillRect(x, y, 2 + r() * 2.5, len)
  }
  // thin ripples
  g.globalAlpha = 0.1
  g.fillStyle = '#9fc6ff'
  for (let i = 0; i < 90; i++) g.fillRect(r() * 1024, 366 + r() * 206, 24 + r() * 70, 1.2)
  g.globalAlpha = 1
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}

/** Portrait canvas: a racked triangle of balls on green baize under a warm lamp (billiard still life). */
function artRackTexture(): THREE.CanvasTexture | null {
  const c0 = makeCanvas(512, 640)
  if (!c0) return null
  const [c, g] = c0
  g.fillStyle = '#0e110f'
  g.fillRect(0, 0, 512, 640)
  // lamp cone
  const cone = g.createRadialGradient(256, 60, 10, 256, 250, 330)
  cone.addColorStop(0, 'rgba(255,214,150,0.75)')
  cone.addColorStop(0.45, 'rgba(120,110,60,0.22)')
  cone.addColorStop(1, 'rgba(10,14,12,0)')
  g.fillStyle = cone
  g.fillRect(0, 0, 512, 640)
  // baize
  const baize = g.createLinearGradient(0, 300, 0, 640)
  baize.addColorStop(0, '#1c6a34')
  baize.addColorStop(1, '#0c3a1e')
  g.fillStyle = baize
  g.beginPath()
  g.moveTo(40, 430)
  g.lineTo(472, 430)
  g.lineTo(512, 640)
  g.lineTo(0, 640)
  g.closePath()
  g.fill()
  // lamp shade silhouette
  g.fillStyle = '#0b0d0c'
  g.beginPath()
  g.moveTo(120, 0)
  g.lineTo(392, 0)
  g.lineTo(336, 78)
  g.lineTo(176, 78)
  g.closePath()
  g.fill()
  g.fillStyle = '#ffe7ba'
  g.fillRect(180, 76, 152, 10)
  // wooden triangle rack
  g.strokeStyle = '#a06a36'
  g.lineWidth = 12
  g.lineJoin = 'round'
  g.beginPath()
  g.moveTo(212, 420)
  g.lineTo(300, 420)
  g.lineTo(256, 492)
  g.closePath()
  g.stroke()
  // balls in the triangle
  const cols = ['#f2c230', '#1f4fb8', '#c8281e', '#5a2a86', '#ef7d1a', '#1c1c1c', '#2a8a3a', '#7a2a1a', '#e8e2d4']
  let k = 0
  for (let row = 0; row < 5; row++)
    for (let i = 0; i <= row; i++) {
      const x = 256 + (i - row / 2) * 25
      const y = 432 + row * 22
      g.fillStyle = cols[k++ % cols.length]!
      g.beginPath()
      g.arc(x, y, 14, 0, Math.PI * 2)
      g.fill()
      g.fillStyle = 'rgba(255,255,255,0.55)'
      g.beginPath()
      g.arc(x - 5, y - 5, 4, 0, Math.PI * 2)
      g.fill()
    }
  // chalk on the rail edge
  g.fillStyle = '#2a6fb0'
  g.fillRect(96, 470, 26, 18)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}

/** Portrait canvas: a player's silhouette bent over a shot, warm rim light against teal (vintage poster). */
function artPlayerTexture(): THREE.CanvasTexture | null {
  const c0 = makeCanvas(512, 640)
  if (!c0) return null
  const [c, g] = c0
  const bg = g.createLinearGradient(0, 0, 0, 640)
  bg.addColorStop(0, '#12262a')
  bg.addColorStop(0.6, '#1d3c3c')
  bg.addColorStop(1, '#0b1618')
  g.fillStyle = bg
  g.fillRect(0, 0, 512, 640)
  // warm lamp glow
  const glow = g.createRadialGradient(256, 170, 10, 256, 200, 260)
  glow.addColorStop(0, 'rgba(255,190,110,0.62)')
  glow.addColorStop(1, 'rgba(255,150,60,0)')
  g.fillStyle = glow
  g.fillRect(0, 0, 512, 640)
  // table edge
  g.fillStyle = '#123f27'
  g.fillRect(0, 470, 512, 170)
  g.fillStyle = '#6a3f20'
  g.fillRect(0, 456, 512, 18)
  // player silhouette (head, bent torso, arm, cue)
  g.fillStyle = '#0a0f10'
  g.beginPath()
  g.arc(210, 250, 34, 0, Math.PI * 2)
  g.fill()
  g.beginPath()
  g.moveTo(180, 286)
  g.quadraticCurveTo(120, 340, 150, 430)
  g.lineTo(260, 430)
  g.quadraticCurveTo(300, 340, 250, 286)
  g.closePath()
  g.fill()
  g.beginPath()
  g.moveTo(230, 320)
  g.lineTo(420, 400)
  g.lineTo(414, 416)
  g.lineTo(226, 348)
  g.closePath()
  g.fill()
  // cue
  g.strokeStyle = '#d9b27a'
  g.lineWidth = 8
  g.beginPath()
  g.moveTo(300, 400)
  g.lineTo(492, 446)
  g.stroke()
  // cue ball & object ball
  g.fillStyle = '#f4efe2'
  g.beginPath()
  g.arc(452, 430, 15, 0, Math.PI * 2)
  g.fill()
  g.fillStyle = '#c8281e'
  g.beginPath()
  g.arc(494, 448, 14, 0, Math.PI * 2)
  g.fill()
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}

/** Landscape print for the side wall: geometric billiards poster in cream, oxblood and brass. */
function artPosterTexture(): THREE.CanvasTexture | null {
  const c0 = makeCanvas(768, 512)
  if (!c0) return null
  const [c, g] = c0
  g.fillStyle = '#e7dcc4'
  g.fillRect(0, 0, 768, 512)
  g.fillStyle = '#1d4a3a'
  g.beginPath()
  g.arc(250, 300, 150, 0, Math.PI * 2)
  g.fill()
  // cue ball
  g.fillStyle = '#f7f2e6'
  g.beginPath()
  g.arc(250, 300, 66, 0, Math.PI * 2)
  g.fill()
  g.fillStyle = 'rgba(0,0,0,0.12)'
  g.beginPath()
  g.arc(272, 326, 66, 0, Math.PI * 2)
  g.fill()
  g.fillStyle = '#f7f2e6'
  g.beginPath()
  g.arc(250, 300, 62, 0, Math.PI * 2)
  g.fill()
  // 8-ball
  g.fillStyle = '#17181a'
  g.beginPath()
  g.arc(520, 250, 86, 0, Math.PI * 2)
  g.fill()
  g.fillStyle = '#f3ead8'
  g.beginPath()
  g.arc(520, 250, 30, 0, Math.PI * 2)
  g.fill()
  g.fillStyle = '#17181a'
  g.font = '700 40px Arial, sans-serif'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText('8', 520, 253)
  // diagonal cue
  g.strokeStyle = '#a5703a'
  g.lineWidth = 12
  g.beginPath()
  g.moveTo(40, 470)
  g.lineTo(720, 60)
  g.stroke()
  g.strokeStyle = '#e9dfc8'
  g.lineWidth = 5
  g.beginPath()
  g.moveTo(360, 260)
  g.lineTo(720, 60)
  g.stroke()
  // oxblood band
  g.fillStyle = '#7c241c'
  g.fillRect(0, 452, 768, 60)
  g.fillStyle = '#c9a45c'
  g.fillRect(0, 444, 768, 10)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}

// ---------------------------------------------------------------------------------------------------------------

/**
 * The private billiard room, furnished like a real Chinese billiard parlour (reference photos): slate-blue carpet,
 * cream timber-panelled walls, a dark ceiling with two long recessed LED strip lights, three framed pictures on the
 * far wall, a dark fabric sofa with patterned cushions, a side table with a warm lamp, a wall cue rack with six cues
 * over a low cabinet with a triangle and balls, and a curtained window on the right wall. The table stays the
 * brightest thing in the room; the furniture frames it and reads clearly in the aim, top and spectator views.
 */
export function buildPrivateRoom(t: Table, q: Quality, deps: RoomDeps): THREE.Group {
  void deps
  const g = new THREE.Group()
  g.name = 'room'
  const fy = tableDims(t).floor
  const hx = t.length / 2 + ROOM_GAP.x
  const hz = t.width / 2 + ROOM_GAP.z
  const H = ROOM_MIN_CEILING
  const detailed = q === 'high' || q === 'ultra'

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
  const merge = (list: THREE.BufferGeometry[]): THREE.BufferGeometry => mergeGeometries(list)!

  // --- floor: slate-blue loop-pile carpet over the whole room ------------------------------------------------
  const carpet = carpetTexture(q)
  if (carpet) carpet.repeat.set(1 / 0.62, 1 / 0.62)
  const floorGeo = metreUV(new THREE.PlaneGeometry(2 * hx, 2 * hz).rotateX(-Math.PI / 2)).translate(0, fy, 0)
  add(
    'floor',
    floorGeo,
    new THREE.MeshStandardMaterial({ name: 'carpet', color: 0xffffff, map: carpet, roughness: 0.97, envMapIntensity: 0.35 }),
    false,
    false,
  )

  // --- ceiling: dark charcoal with a slightly lighter recessed tray ----------------------------------------
  add('ceiling', new THREE.PlaneGeometry(2 * hx, 2 * hz).rotateX(Math.PI / 2).translate(0, fy + H, 0),
    new THREE.MeshStandardMaterial({ name: 'ceiling', color: 0x26282c, roughness: 0.92, envMapIntensity: 0.4 }))
  add('ceiling-tray', box(2 * hx * 0.74, 0.035, 2 * hz * 0.62, 0, fy + H - 0.02, 0),
    new THREE.MeshStandardMaterial({ name: 'ceiling-tray', color: 0x3a3d43, roughness: 0.88 }))

  // two long recessed linear LED strips along the room (like the strip lights in reference photo 4)
  const stripMat = new THREE.MeshBasicMaterial({ name: 'led-strip', color: 0xfff4e4 })
  const housingMat = new THREE.MeshStandardMaterial({ name: 'led-housing', color: 0x121316, roughness: 0.6 })
  const stripZ = hz * 0.46
  const stripLen = 2 * hx * 0.78
  const strips: THREE.BufferGeometry[] = []
  const housings: THREE.BufferGeometry[] = []
  for (const sz of [-1, 1]) {
    strips.push(box(stripLen, 0.018, 0.085, 0, fy + H - 0.062, sz * stripZ))
    housings.push(box(stripLen + 0.1, 0.045, 0.16, 0, fy + H - 0.038, sz * stripZ))
  }
  add('led-strips', merge(strips), stripMat, false, false)
  add('led-housings', merge(housings), housingMat, false, false)

  // --- walls: warm cream panelled timber, dark skirting and a cap shadow line -------------------------------
  const panel = panelTexture(q)
  const wallMat = new THREE.MeshStandardMaterial({ name: 'panelled-wall', color: 0xffffff, map: panel, roughness: 0.78, envMapIntensity: 0.45 })
  const wallT = 0.06
  add('walls', merge([
    box(wallT, H, 2 * hz, hx - wallT / 2, fy + H / 2, 0), // far wall (+x, behind the rack)
    box(wallT, H, 2 * hz, -hx + wallT / 2, fy + H / 2, 0), // behind the aim camera
    box(2 * hx, H, wallT, 0, fy + H / 2, -hz + wallT / 2), // left wall (-z, sofa)
    box(2 * hx, H, wallT, 0, fy + H / 2, hz - wallT / 2), // right wall (+z, cue rack, window)
  ]), wallMat)

  const mahog = mahoganyTexture(q)
  const trimMat = new THREE.MeshPhysicalMaterial({ name: 'trim-wood', color: mahog ? 0x9a8776 : 0x3a2418, map: mahog, roughness: 0.42, clearcoat: 0.4, clearcoatRoughness: 0.25 })
  const darkMat = new THREE.MeshPhysicalMaterial({ name: 'dark-wood', color: mahog ? 0x7c6a5c : 0x2d1d14, map: mahog, roughness: 0.46, clearcoat: 0.35, clearcoatRoughness: 0.3 })
  const skH = 0.1
  add('skirting', merge([
    box(2 * hx, skH, 0.035, 0, fy + skH / 2, -hz + wallT + 0.0175),
    box(2 * hx, skH, 0.035, 0, fy + skH / 2, hz - wallT - 0.0175),
    box(0.035, skH, 2 * hz, hx - wallT - 0.0175, fy + skH / 2, 0),
    box(0.035, skH, 2 * hz, -hx + wallT + 0.0175, fy + skH / 2, 0),
  ]), darkMat)
  // thin chair-rail line at 1.05 m rounds the cream panels, as on fitted wall panels
  const railY = fy + 1.02
  add('wall-rail', merge([
    box(2 * hx - 0.1, 0.035, 0.03, 0, railY, -hz + wallT + 0.015),
    box(2 * hx - 0.1, 0.035, 0.03, 0, railY, hz - wallT - 0.015),
    box(0.03, 0.035, 2 * hz - 0.1, hx - wallT - 0.015, railY, 0),
    box(0.03, 0.035, 2 * hz - 0.1, -hx + wallT + 0.015, railY, 0),
  ]), darkMat)

  // --- framed pictures on the far wall (+x): wide city canvas flanked by two portraits (like the photos) -------
  const artFrameMat = new THREE.MeshPhysicalMaterial({ name: 'art-frame', color: 0x17130f, roughness: 0.42, clearcoat: 0.35 })
  const artMat = (tex: THREE.Texture | null) => new THREE.MeshPhysicalMaterial({ name: 'art-print', color: 0xffffff, map: tex, roughness: 0.42, clearcoat: 0.55, clearcoatRoughness: 0.2 })
  const picture = (z: number, w: number, h: number, y: number, tex: THREE.Texture | null, name: string) => {
    const xw = hx - wallT // wall face plane
    add(name, new THREE.PlaneGeometry(w, h).rotateY(-Math.PI / 2).translate(xw - 0.045, y, z), artMat(tex), false, true)
    add(`${name}-frame`, merge([
      box(0.035, 0.05, w + 0.09, xw - 0.03, y + h / 2 + 0.025, z),
      box(0.035, 0.05, w + 0.09, xw - 0.03, y - h / 2 - 0.025, z),
      box(0.035, h + 0.05, 0.05, xw - 0.03, y, z - w / 2 - 0.025),
      box(0.035, h + 0.05, 0.05, xw - 0.03, y, z + w / 2 + 0.025),
    ]), artFrameMat)
  }
  const artY = fy + 1.82
  picture(0, 1.56, 0.88, artY, artCityTexture(), 'picture-city')
  picture(-1.08, 0.6, 0.78, artY, artRackTexture(), 'picture-rack')
  picture(1.08, 0.6, 0.78, artY, artPlayerTexture(), 'picture-player')
  // a pair of thin brass picture lights over the canvases
  const brassMat = new THREE.MeshStandardMaterial({ name: 'brass-trim', color: 0xc9a25a, metalness: 0.85, roughness: 0.3 })
  add('picture-lights', merge([
    new THREE.CylinderGeometry(0.014, 0.014, 0.44, 10).rotateX(Math.PI / 2).translate(hx - wallT - 0.11, artY + 0.62, 0),
    new THREE.CylinderGeometry(0.014, 0.014, 0.3, 10).rotateX(Math.PI / 2).translate(hx - wallT - 0.11, artY + 0.56, -1.08),
    new THREE.CylinderGeometry(0.014, 0.014, 0.3, 10).rotateX(Math.PI / 2).translate(hx - wallT - 0.11, artY + 0.56, 1.08),
    new THREE.CylinderGeometry(0.008, 0.008, 0.12, 6).rotateZ(Math.PI / 2).translate(hx - wallT - 0.05, artY + 0.62, 0),
  ]), brassMat)

  // --- sofa against the left wall (-z), facing the table ----------------------------------------------------
  const sofaX = 0.35
  const sofaZ = -hz + wallT + 0.52
  const fabric = new THREE.MeshPhysicalMaterial({ name: 'sofa-fabric', color: 0x2f3034, roughness: 0.94, sheen: 0.5, sheenColor: new THREE.Color(0x5a5c62), sheenRoughness: 0.8 })
  const fabricLight = new THREE.MeshPhysicalMaterial({ name: 'sofa-cushion', color: 0x383a3f, roughness: 0.92, sheen: 0.5, sheenColor: new THREE.Color(0x64666c), sheenRoughness: 0.8 })
  const pillowMat = new THREE.MeshStandardMaterial({ name: 'sofa-pillow', color: 0xffffff, map: pillowTexture(), roughness: 0.92 })
  const sofaW = 2.5
  const sofaR = sofaX + sofaW / 2
  const sofaL = sofaX - sofaW / 2
  const seatH = 0.44
  add('sofa-base', merge([
    box(sofaW, 0.3, 0.92, sofaX, fy + 0.2, sofaZ),
    box(sofaW + 0.02, 0.5, 0.22, sofaX, fy + 0.68, sofaZ - 0.36), // back panel
    box(0.26, 0.5, 0.94, sofaL - 0.11, fy + 0.5, sofaZ), // left arm
    box(0.26, 0.5, 0.94, sofaR + 0.11, fy + 0.5, sofaZ), // right arm
  ]), fabric, true, true)
  // soft rounded arm tops (cylinders along z)
  add('sofa-arm-rolls', merge([
    new THREE.CylinderGeometry(0.13, 0.13, 0.94, 14).rotateX(Math.PI / 2).translate(sofaL - 0.11, fy + 0.75, sofaZ),
    new THREE.CylinderGeometry(0.13, 0.13, 0.94, 14).rotateX(Math.PI / 2).translate(sofaR + 0.11, fy + 0.75, sofaZ),
  ]), fabric, true, true)
  // three seat cushions, slightly proud of the base
  add('sofa-seats', merge([-0.78, 0, 0.78].map((dx) => box(0.76, 0.16, 0.74, sofaX + dx, fy + seatH + 0.05, sofaZ + 0.06))), fabricLight, true, true)
  // three back cushions leaning back a little
  add('sofa-backs', merge([-0.78, 0, 0.78].map((dx) => new THREE.BoxGeometry(0.74, 0.46, 0.18).rotateX(-0.16).translate(sofaX + dx, fy + 0.78, sofaZ - 0.22))), fabricLight, true, true)
  // feet
  add('sofa-feet', merge([
    new THREE.CylinderGeometry(0.028, 0.024, 0.07, 10).translate(sofaL + 0.12, fy + 0.035, sofaZ - 0.34),
    new THREE.CylinderGeometry(0.028, 0.024, 0.07, 10).translate(sofaR - 0.12, fy + 0.035, sofaZ - 0.34),
    new THREE.CylinderGeometry(0.028, 0.024, 0.07, 10).translate(sofaL + 0.12, fy + 0.035, sofaZ + 0.34),
    new THREE.CylinderGeometry(0.028, 0.024, 0.07, 10).translate(sofaR - 0.12, fy + 0.035, sofaZ + 0.34),
  ]), darkMat)
  // two patterned throw pillows leaning in the corners
  add('sofa-pillow-a', new THREE.BoxGeometry(0.44, 0.44, 0.13).rotateX(-0.28).rotateY(0.32).rotateZ(0.14).translate(sofaL + 0.42, fy + 0.62, sofaZ - 0.1), pillowMat, true, true)
  add('sofa-pillow-b', new THREE.BoxGeometry(0.42, 0.42, 0.13).rotateX(-0.24).rotateY(-0.3).rotateZ(-0.12).translate(sofaR - 0.42, fy + 0.6, sofaZ - 0.1), pillowMat, true, true)

  // side table + warm lamp at the right end of the sofa
  const tableX = sofaR + 0.72
  const tableZ = sofaZ - 0.06
  add('side-table-top', new THREE.CylinderGeometry(0.3, 0.3, 0.035, 24).translate(tableX, fy + 0.56, tableZ), darkMat, true, true)
  add('side-table-leg', merge([
    new THREE.CylinderGeometry(0.035, 0.16, 0.54, 16).translate(tableX, fy + 0.28, tableZ),
    new THREE.CylinderGeometry(0.2, 0.22, 0.02, 20).translate(tableX, fy + 0.01, tableZ),
  ]), darkMat, true, true)
  add('lamp-base', new THREE.CylinderGeometry(0.045, 0.085, 0.26, 16).translate(tableX, fy + 0.71, tableZ), brassMat, true, true)
  add('lamp-shade', new THREE.CylinderGeometry(0.12, 0.19, 0.23, 20, 1, true).translate(tableX, fy + 0.94, tableZ),
    new THREE.MeshStandardMaterial({ name: 'lamp-shade', color: 0x1c3a2c, emissive: 0xffcf94, emissiveIntensity: 0.95, side: THREE.DoubleSide }), false, false)
  add('lamp-glow', new THREE.SphereGeometry(0.045, 12, 8).translate(tableX, fy + 0.9, tableZ),
    new THREE.MeshStandardMaterial({ name: 'lamp-bulb', color: 0x000000, emissive: 0xffd9a8, emissiveIntensity: 4 }), false, false)

  // --- cue rack on the right wall (+z): six cues standing in a mahogany rack over a cream cabinet -----------
  const rackX = 2.35
  const wallZ = hz - wallT
  add('cue-rack-board', box(1.6, 1.16, 0.05, rackX, fy + 1.44, wallZ - 0.025), darkMat, true, true)
  add('cue-rack-shelf', box(1.7, 0.06, 0.14, rackX, fy + 0.9, wallZ - 0.08), darkMat, true, true)
  add('cue-rack-top', box(1.64, 0.07, 0.08, rackX, fy + 1.5, wallZ - 0.06), darkMat, true, true)
  add('cue-rack-base', box(1.64, 0.07, 0.08, rackX, fy + 1.86, wallZ - 0.06), darkMat, true, true)
  {
    const cues: THREE.BufferGeometry[] = []
    const shafts: THREE.BufferGeometry[] = []
    const joints: THREE.BufferGeometry[] = []
    const tips: THREE.BufferGeometry[] = []
    for (let i = 0; i < 6; i++) {
      const cx = rackX - 0.6 + i * 0.24
      const cz = wallZ - 0.15
      // butt (dark) from 0.88 m to 1.44 m, shaft (maple) from 1.44 m to 2.16 m
      cues.push(new THREE.CylinderGeometry(0.0125, 0.0165, 0.56, 12).translate(cx, fy + 1.16, cz))
      shafts.push(new THREE.CylinderGeometry(0.0062, 0.0125, 0.72, 12).translate(cx, fy + 1.8, cz))
      joints.push(new THREE.CylinderGeometry(0.0175, 0.0175, 0.035, 12).translate(cx, fy + 1.44, cz))
      tips.push(new THREE.CylinderGeometry(0.0062, 0.0062, 0.014, 10).translate(cx, fy + 2.165, cz))
    }
    add('rack-cues', merge(cues), new THREE.MeshPhysicalMaterial({ name: 'cue-butt', color: 0x2a1a12, roughness: 0.32, clearcoat: 0.8, clearcoatRoughness: 0.15 }), true, true)
    add('rack-shafts', merge(shafts), new THREE.MeshPhysicalMaterial({ name: 'cue-shaft', color: 0xd9b98a, roughness: 0.36, clearcoat: 0.7, clearcoatRoughness: 0.18 }), true, true)
    add('rack-joints', merge(joints), brassMat, false, true)
    add('rack-tips', merge(tips), new THREE.MeshStandardMaterial({ name: 'cue-tip', color: 0x2e5f9a, roughness: 0.8 }), false, true)
  }
  // low cream cabinet under the rack with a triangle, a ball tray and a few loose balls (like the ball cabinet in photo 5)
  const cabX = rackX
  const cabZ = wallZ - 0.24
  const cabMat = new THREE.MeshPhysicalMaterial({ name: 'ball-cabinet', color: 0xe9e2d2, roughness: 0.32, clearcoat: 0.7, clearcoatRoughness: 0.2 })
  add('ball-cabinet', merge([
    box(1.5, 0.78, 0.36, cabX, fy + 0.41, cabZ),
    box(1.56, 0.04, 0.42, cabX, fy + 0.82, cabZ),
  ]), cabMat, true, true)
  add('ball-cabinet-doors', merge([
    box(0.7, 0.62, 0.012, cabX - 0.38, fy + 0.4, cabZ - 0.186),
    box(0.7, 0.62, 0.012, cabX + 0.38, fy + 0.4, cabZ - 0.186),
  ]), new THREE.MeshStandardMaterial({ name: 'cabinet-inlay', color: 0xd8cfba, roughness: 0.5 }), false, true)
  // brass knobs
  add('ball-cabinet-knobs', merge([
    new THREE.SphereGeometry(0.018, 10, 8).translate(cabX - 0.06, fy + 0.42, cabZ - 0.2),
    new THREE.SphereGeometry(0.018, 10, 8).translate(cabX + 0.06, fy + 0.42, cabZ - 0.2),
  ]), brassMat, false, true)
  // triangle rack lying on the cabinet + balls
  const topY = fy + 0.842
  {
    const tri: THREE.BufferGeometry[] = []
    const s = 0.15
    const h = s * Math.sqrt(3) / 2
    const pts: [number, number][] = [[-s, -h / 3], [s, -h / 3], [0, (2 * h) / 3]]
    for (let i = 0; i < 3; i++) {
      const a = pts[i]!
      const b = pts[(i + 1) % 3]!
      const len = Math.hypot(b[0] - a[0], b[1] - a[1])
      const ang = Math.atan2(b[1] - a[1], b[0] - a[0])
      tri.push(new THREE.BoxGeometry(len + 0.018, 0.024, 0.022).rotateY(-ang).translate(cabX - 0.42 + (a[0] + b[0]) / 2, topY + 0.012, cabZ + (a[1] + b[1]) / 2))
    }
    add('cabinet-triangle', merge(tri), new THREE.MeshPhysicalMaterial({ name: 'triangle-wood', color: 0xc09058, roughness: 0.4, clearcoat: 0.5 }), false, true)
  }
  const ballCols = [0xf2c230, 0x1f4fb8, 0xc8281e, 0x5a2a86, 0xef7d1a, 0x1c1c1c, 0x2a8a3a, 0x7a2a1a]
  const ballGeo = new THREE.SphereGeometry(0.0286, 18, 12)
  const ballMats = ballCols.map((c) => new THREE.MeshPhysicalMaterial({ name: 'loose-ball', color: c, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.05 }))
  const loose: [number, number, number][] = [[-0.64, 0.02, 0.06], [-0.57, 0.05, -0.02], [-0.62, 0.01, -0.07], [0.3, 0.02, 0.03], [0.38, 0.02, -0.05], [0.46, 0.02, 0.05], [0.12, 0.02, -0.06]]
  loose.forEach(([dx, dz, dzz], i) => {
    const m = new THREE.Mesh(ballGeo, ballMats[i % ballMats.length]!)
    m.name = 'loose-ball'
    m.position.set(cabX + dx, topY + 0.0286, cabZ + dz + dzz * 0.4)
    m.castShadow = false
    m.receiveShadow = true
    g.add(m)
  })
  add('cabinet-tray', box(0.34, 0.038, 0.2, cabX + 0.28, topY + 0.019, cabZ + 0.02), darkMat, false, true)

  // --- window with sheer curtains on the right wall (+z) near the near end ----------------------------------
  const winX = -1.75
  const winY = fy + 1.72
  const winW = 1.5
  const winH = 1.46
  add('window-frame', merge([
    box(winW + 0.14, 0.09, 0.08, winX, winY + winH / 2 + 0.045, wallZ - 0.04),
    box(winW + 0.14, 0.09, 0.08, winX, winY - winH / 2 - 0.045, wallZ - 0.04),
    box(0.09, winH + 0.18, 0.08, winX - winW / 2 - 0.045, winY, wallZ - 0.04),
    box(0.09, winH + 0.18, 0.08, winX + winW / 2 + 0.045, winY, wallZ - 0.04),
    box(0.05, winH, 0.06, winX, winY, wallZ - 0.035),
    box(winW, 0.05, 0.06, winX, winY, wallZ - 0.035),
  ]), darkMat)
  add('window-glass', new THREE.PlaneGeometry(winW, winH).rotateY(Math.PI).translate(winX, winY, wallZ - 0.012),
    new THREE.MeshStandardMaterial({ name: 'window-glass', color: 0x1a2530, emissive: 0x8fa7bd, emissiveIntensity: 0.55, roughness: 0.25 }), false, false)
  const curtainMat = new THREE.MeshStandardMaterial({ name: 'curtain', color: 0xffffff, map: curtainTexture(), roughness: 0.9, side: THREE.DoubleSide, emissive: 0x6d7480, emissiveIntensity: 0.25 })
  add('curtain-left', new THREE.PlaneGeometry(0.52, winH + 0.32).rotateY(Math.PI).translate(winX - winW / 2 - 0.16, winY + 0.05, wallZ - 0.1), curtainMat)
  add('curtain-right', new THREE.PlaneGeometry(0.52, winH + 0.32).rotateY(Math.PI).translate(winX + winW / 2 + 0.16, winY + 0.05, wallZ - 0.1), curtainMat)
  add('curtain-rod', new THREE.CylinderGeometry(0.018, 0.018, winW + 1.0, 10).rotateZ(Math.PI / 2).translate(winX, winY + winH / 2 + 0.18, wallZ - 0.1), brassMat, false, true)

  // --- a landscape print between the window and the cue rack on the right wall -------------------------------
  {
    const px = 0.15
    const py = fy + 1.78
    const pw = 1.0
    const ph = 0.68
    add('picture-side', new THREE.PlaneGeometry(pw, ph).rotateY(Math.PI).translate(px, py, wallZ - 0.045), artMat(artPosterTexture()), false, true)
    add('picture-side-frame', merge([
      box(pw + 0.09, 0.05, 0.035, px, py + ph / 2 + 0.025, wallZ - 0.03),
      box(pw + 0.09, 0.05, 0.035, px, py - ph / 2 - 0.025, wallZ - 0.03),
      box(0.05, ph + 0.05, 0.035, px - pw / 2 - 0.025, py, wallZ - 0.03),
      box(0.05, ph + 0.05, 0.035, px + pw / 2 + 0.025, py, wallZ - 0.03),
    ]), artFrameMat)
  }

  // --- lights: two ceiling strips + the sofa lamp, plus a soft fill so the room reads on every quality --------
  if (q !== 'low') {
    const c1 = new THREE.PointLight(0xfff0dc, 6, 9, 2)
    c1.name = 'ceiling-light-a'
    c1.position.set(-hx * 0.42, fy + H - 0.35, 0)
    const c2 = new THREE.PointLight(0xfff0dc, 6, 9, 2)
    c2.name = 'ceiling-light-b'
    c2.position.set(hx * 0.42, fy + H - 0.35, 0)
    g.add(c1, c2)
    const lamp = new THREE.PointLight(0xffcf9a, 2.6, 4.5, 2)
    lamp.name = 'lamp-light'
    lamp.position.set(tableX, fy + 0.98, tableZ + 0.05)
    g.add(lamp)
  }
  const fill = new THREE.PointLight(0xffe8cc, q === 'low' ? 5.5 : 3.2, 12, 2)
  fill.name = 'room-fill'
  fill.position.set(0, fy + H - 0.55, 0)
  g.add(fill)

  // subtle animation: lamp emissive flicker (keeps the room alive without costing anything)
  const shade = g.getObjectByName('lamp-shade') as THREE.Mesh | undefined
  const shadeMat = shade?.material as THREE.MeshStandardMaterial | undefined
  if (shadeMat && q !== 'low') g.userData.update = (_dt: number, _camera: THREE.Camera, strength: number) => {
    const t = (g.userData.t as number | undefined) ?? 0
    const next = t + _dt
    g.userData.t = next
    shadeMat.emissiveIntensity = strength * (0.92 + Math.sin(next * 1.7) * 0.05 + Math.sin(next * 5.3) * 0.025)
  }
  return g
}
