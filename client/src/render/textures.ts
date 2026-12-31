import * as THREE from 'three'
import type { Quality } from './quality.ts'

export { texFiles, texSpec, type TexName } from './media.ts'
import type { TexName } from './media.ts'
import { texFiles, texSpec } from './media.ts'

const loader = new THREE.TextureLoader()

/**
 * Textures are shared between tables of the same kind and level (a rebuild after a quality change or a context loss
 * reuses them). `disposeTree` (dispose.ts) frees them and drops them from the cache, so the next build creates fresh ones.
 */
const cache = new Map<string, THREE.Texture>()
function cached<T extends THREE.Texture>(key: string, make: () => T): T {
  const hit = cache.get(key)
  if (hit) return hit as T
  const t = make()
  cache.set(key, t)
  return t
}
/** Forget a texture (after it was disposed). */
export function forgetTexture(t: THREE.Texture): void {
  for (const [k, v] of cache) if (v === t) cache.delete(k)
}
/** Number of cached textures (for tests). */
export const cachedTextureCount = (): number => cache.size

/**
 * A surface's colour map and (from medium up) normal map, `perMetre` tiles per metre of UV (all table geometry has
 * UVs in metres). The textures fill in when loaded; until then the material shows its plain colour.
 */
export function loadSurface(
  name: TexName,
  q: Quality,
  perMetre: number,
): { map: THREE.Texture | null; normalMap: THREE.Texture | null; roughnessMap?: THREE.Texture | null } {
  const f = texFiles(name, q)
  const s = texSpec(q)
  const setup = (t: THREE.Texture, color: boolean) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.repeat.set(perMetre, perMetre)
    t.anisotropy = s.anisotropy
    if (color) t.colorSpace = THREE.SRGBColorSpace
    return t
  }
  return {
    map: f.map ? cached(`${f.map}@${perMetre}`, () => setup(loader.load(f.map!), true)) : null,
    normalMap: f.normal ? cached(`${f.normal}@${perMetre}`, () => setup(loader.load(f.normal!), false)) : null,
    roughnessMap: f.rough ? cached(`${f.rough}@${perMetre}`, () => setup(loader.load(f.rough!), false)) : null,
  }
}

/** Seeded so the table looks the same on every visit. */
function rand(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return [c, c.getContext('2d')!]
}

/** A soft blob of the given grey and opacity. */
function blob(g: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, grey: number, a: number): void {
  g.save()
  g.translate(x, y)
  g.scale(1, ry / rx)
  const grad = g.createRadialGradient(0, 0, 0, 0, 0, rx)
  grad.addColorStop(0, `rgba(${grey},${grey},${grey},${a})`)
  grad.addColorStop(1, `rgba(${grey},${grey},${grey},0)`)
  g.fillStyle = grad
  g.fillRect(-rx, -rx, 2 * rx, 2 * rx)
  g.restore()
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x)
const smooth = (e0: number, e1: number, x: number) => {
  const k = clamp01((x - e0) / (e1 - e0))
  return k * k * (3 - 2 * k)
}

/**
 * Tileable value noise on a `cx × cy` lattice spanning [0, 1)² (wrap-around, bilinear with a smooth step). Returns a
 * sampler `(u, v) -> [0, 1]`; used by the procedural cloth, wood and carpet maps so they tile without seams and
 * always filter smoothly (no pixel blocks at any distance).
 */
export function tileNoise(cx: number, cy: number, rnd: () => number): (u: number, v: number) => number {
  const w = cx + 1
  const h = cy + 1
  const g = new Float32Array(w * h)
  for (let j = 0; j < cy; j++) for (let i = 0; i < cx; i++) g[j * w + i] = rnd()
  for (let j = 0; j < cy; j++) g[j * w + cx] = g[j * w]!
  for (let i = 0; i <= cx; i++) g[cy * w + i] = g[i]!
  return (u, v) => {
    const x = (u - Math.floor(u)) * cx
    const y = (v - Math.floor(v)) * cy
    const i = Math.floor(x)
    const j = Math.floor(y)
    const fx = x - i
    const fy = y - j
    const sx = fx * fx * (3 - 2 * fx)
    const sy = fy * fy * (3 - 2 * fy)
    const a = g[j * w + i]!
    const b = g[j * w + i + 1]!
    const c = g[(j + 1) * w + i]!
    const d = g[(j + 1) * w + i + 1]!
    return (a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy
  }
}

/**
 * The cloth's colour map over the whole table (uv1 spans the table once: u along x, v along y). It multiplies the
 * material colour and is generated per pixel at high resolution from smooth periodic noise, so the baize reads as a
 * continuous, fine-napped worsted at every distance instead of smeared blobs or pixel blocks:
 *   - broad dye / stretch unevenness (a couple of percent),
 *   - the brushed nap: fine fibres running along the table length,
 *   - a fine felt grain,
 *   - for the club: a very soft lighter haze where the balls are racked and broken, the head string and the pocket
 *     fronts (clean private room: none of that),
 *   - a gentle darkening in the last few centimetres under the cushions.
 * Sizes: 2048×1024 on high/ultra, 1024×512 on medium, 1024×512 on low (kept smooth, not blocky).
 */
export function clothWearTexture(kind: 'pool' | 'snooker', q: Quality): THREE.CanvasTexture {
  return cached(`clothmap-${kind}-${q}`, () => makeClothMap(kind, q, false))
}

/** Clean, even tournament cloth for the private room (same generator, no play wear, calmer mottling). */
export function cleanClothTexture(kind: 'pool' | 'snooker', q: Quality): THREE.CanvasTexture {
  return cached(`cleanmap-${kind}-${q}`, () => makeClothMap(kind, q, true))
}

function makeClothMap(kind: 'pool' | 'snooker', q: Quality, clean: boolean): THREE.CanvasTexture {
  const W = q === 'low' ? 1024 : q === 'medium' ? 1024 : 2048
  const H = W / 2
  const [c, g] = canvas(W, H)
  const img = g.createImageData(W, H)
  const d = img.data
  const rnd = rand(kind === 'pool' ? (clean ? 71 : 7) : clean ? 79 : 13)
  // physical size of the table incl. rails (metres), for the shading near the cloth's edge
  const len = kind === 'pool' ? 2.54 : 3.57
  const wid = kind === 'pool' ? 1.27 : 1.78
  const rail = kind === 'pool' ? 0.128 : 0.112
  const spanX = len + 2 * rail
  const spanY = wid + 2 * rail
  const broad = tileNoise(4, 2, rnd)
  const mid = tileNoise(10, 5, rnd)
  const nap = tileNoise(22, 96, rnd) // long soft fibres combed along x (the table length)
  const soft = tileNoise(64, 32, rnd)
  const mott = clean ? 0.6 : 1
  // where the play wear sits, as fractions of the cloth (u along the table, v across it)
  const fx = kind === 'pool' ? 0.75 : 0.71 // rack / reds
  const hx = kind === 'pool' ? 0.25 : 0.22 // head / baulk
  for (let y = 0; y < H; y++) {
    const v = 1 - (y + 0.5) / H // canvas rows run down, uv v runs up
    const py = (v - 0.5) * spanY
    const dyEdge = wid / 2 - Math.abs(py)
    for (let x = 0; x < W; x++) {
      const u = (x + 0.5) / W
      const px = (u - 0.5) * spanX
      const dxEdge = len / 2 - Math.abs(px)
      // smooth, silky baize: broad dye variation, soft medium clouds, combed nap fibres, a whisper of fine grain.
      // Everything is low-contrast and low-frequency, so mipmapping keeps it smooth (never sand, never pixel blocks).
      let L = 1
      L += (broad(u, v) - 0.5) * 0.03 * mott
      L += (mid(u, v) - 0.5) * 0.022 * mott
      L += (nap(u, v) - 0.5) * 0.028
      L += (soft(u, v) - 0.5) * 0.012
      if (!clean) {
        // a whisper of play wear: two soft lighter lanes (rack/break and head) and a faint sheen in front of the pockets
        const rack = Math.exp(-(((u - fx) / 0.085) ** 2 + ((v - 0.5) / 0.24) ** 2))
        const head = Math.exp(-(((u - hx) / 0.09) ** 2 + ((v - 0.5) / 0.3) ** 2))
        const lane = Math.exp(-(((v - 0.5) / 0.16) ** 2)) * 0.4
        L += 0.028 * (0.55 * rack + 0.32 * head + 0.18 * lane)
      }
      // a gentle darkening under the cushions (contact shadow / dust): last 9 cm of the bed
      const dEdge = Math.min(dxEdge, dyEdge)
      L *= 0.92 + 0.08 * smooth(0, 0.09, dEdge)
      const val = Math.round(clamp01(L) * 255)
      const k = (y * W + x) * 4
      d[k] = val
      d[k + 1] = val
      d[k + 2] = val
      d[k + 3] = 255
    }
  }
  g.putImageData(img, 0, 0)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.channel = 1
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping
  t.anisotropy = Math.min(16, texSpec(q).anisotropy * (q === 'low' ? 1 : 2))
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.magFilter = THREE.LinearFilter
  return t
}

/**
 * Fine woven felt normal map, generated from a tileable height field (no photo tiling: uniform fibres, no directional
 * pattern, no seams). It tiles `CLOTH_TILE` times per metre and is sampled with uv (metres). Medium: 512, high and
 * ultra: 1024, low: none (a flat normal costs nothing and the cloth still reads through its colour map and sheen).
 */
export const CLOTH_TILE = 2 // tiles per metre (one tile = 50 cm)
export function clothNormalMap(q: Quality): THREE.Texture | null {
  if (q === 'low') return null
  return cached(`clothnormal-${q}`, () => makeClothNormal(q))
}

function makeClothNormal(q: Quality): THREE.Texture {
  const S = q === 'medium' ? 512 : 1024
  const rnd = rand(211)
  // tileable height field: soft felt nap (isotropic), combed fibres along the table length, and very broad softness.
  // Kept low-frequency so the weave reads as fine cloth up close and melts into smooth velvet from further away.
  const fine = tileNoise(28, 28, rnd)
  const comb = tileNoise(8, 80, rnd)
  const soft = tileNoise(5, 5, rnd)
  const H = new Float32Array(S * S)
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const u = (x + 0.5) / S
      const v = (y + 0.5) / S
      H[y * S + x] = fine(u, v) * 0.55 + comb(u, v) * 0.33 + soft(u, v) * 0.12
    }
  const out = new Uint8Array(S * S * 4)
  const k = 0.75
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const xl = (x + S - 1) % S
      const xr = (x + 1) % S
      const yu = (y + S - 1) % S
      const yd = (y + 1) % S
      const dx = (H[y * S + xr]! - H[y * S + xl]!) * k
      const dy = (H[yd * S + x]! - H[yu * S + x]!) * k
      const l = Math.hypot(dx, dy, 1)
      const i = (y * S + x) * 4
      out[i] = Math.round(((-dx / l) * 0.5 + 0.5) * 255)
      out[i + 1] = Math.round(((-dy / l) * 0.5 + 0.5) * 255)
      out[i + 2] = Math.round(((1 / l) * 0.5 + 0.5) * 255)
      out[i + 3] = 255
    }
  const t = new THREE.DataTexture(out, S, S, THREE.RGBAFormat)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(CLOTH_TILE, CLOTH_TILE)
  t.generateMipmaps = true
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.magFilter = THREE.LinearFilter
  t.anisotropy = Math.min(16, texSpec(q).anisotropy * 2)
  t.needsUpdate = true
  return t
}

/**
 * Rich polished mahogany for the table's rails and cabinet, generated per pixel and tileable: warm red-brown ground
 * with dark growth rings wandering along the grain (u), fine pores and a soft sheen streak. Replaces the dark photo
 * wood that turned the rails almost black under the lamp.
 */
export function mahoganyTexture(q: Quality): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null
  return cached(`mahogany-${q}`, () => makeMahogany(q))
}

function makeMahogany(q: Quality): THREE.CanvasTexture {
  const S = q === 'low' ? 512 : 1024
  const [c, g] = canvas(S, S)
  const img = g.createImageData(S, S)
  const d = img.data
  const rnd = rand(97)
  const low = tileNoise(3, 2, rnd)
  const mid = tileNoise(9, 5, rnd)
  const warp = tileNoise(4, 3, rnd)
  const fib = tileNoise(30, 300, rnd) // long straight fibres along u
  const fib2 = tileNoise(70, 420, rnd)
  const pores = tileNoise(150, 70, rnd)
  for (let y = 0; y < S; y++) {
    const v = 1 - (y + 0.5) / S
    for (let x = 0; x < S; x++) {
      const u = (x + 0.5) / S
      // growth rings: bands along the grain (v), gently bent along u and drifting slowly: straight, calm cathedral grain
      const bend = Math.sin(u * Math.PI * 2 * 1 + Math.sin(v * Math.PI * 2) * 0.6) * 0.5 + Math.sin(u * Math.PI * 2 * 2 + 1.4) * 0.22 + (warp(u, v) - 0.5) * 0.7
      const band = v * 21 + bend * 0.62 + (mid(u, v) - 0.5) * 0.8
      const f = band - Math.floor(band)
      // late wood: a soft dark line towards the end of each ring
      const ring = smooth(0.45, 0.97, f) * (1 - smooth(0.97, 1.0, f) * 0.6)
      // colour ramp: deep walnut → warm mahogany
      let t = 0.52
      t += (low(u, v) - 0.5) * 0.3
      t += (fib(u, v) - 0.5) * 0.34
      t += (fib2(u, v) - 0.5) * 0.2
      t += (pores(u, v) - 0.5) * 0.14
      t -= ring * 0.18
      t = clamp01(t)
      // dark 0x2e1810 → mid 0x5e3320 → light 0x86512f
      let r: number
      let gg: number
      let b: number
      if (t < 0.5) {
        const k = t * 2
        r = 46 + (94 - 46) * k
        gg = 24 + (51 - 24) * k
        b = 16 + (32 - 16) * k
      } else {
        const k = (t - 0.5) * 2
        r = 94 + (134 - 94) * k
        gg = 51 + (81 - 51) * k
        b = 32 + (47 - 32) * k
      }
      const i = (y * S + x) * 4
      d[i] = r
      d[i + 1] = gg
      d[i + 2] = b
      d[i + 3] = 255
    }
  }
  g.putImageData(img, 0, 0)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.anisotropy = Math.min(16, texSpec(q).anisotropy * 2)
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.magFilter = THREE.LinearFilter
  return t
}

/** Pocket net: a diamond lattice of dark cord on transparent ground (used with alphaTest), `perMetre` cells. */
export function netTexture(perMetre: number): THREE.CanvasTexture {
  return cached(`net-${perMetre}`, () => makeNet(perMetre))
}

function makeNet(perMetre: number): THREE.CanvasTexture {
  const s = 64
  const [c, g] = canvas(s, s)
  g.clearRect(0, 0, s, s)
  g.strokeStyle = 'rgb(255,255,255)'
  g.lineWidth = 5
  g.lineCap = 'round'
  g.beginPath()
  g.moveTo(0, 0)
  g.lineTo(s, s)
  g.moveTo(s, 0)
  g.lineTo(0, s)
  g.stroke()
  // knots
  g.fillStyle = 'rgb(255,255,255)'
  for (const [x, y] of [[0, 0], [s, 0], [0, s], [s, s], [s / 2, s / 2]]) {
    g.beginPath()
    g.arc(x!, y!, 4.5, 0, Math.PI * 2)
    g.fill()
  }
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(perMetre, perMetre)
  return t
}

/**
 * Roughness for metal fittings: brushed along u with faint scratches and a few polished spots (green channel is
 * read by three.js), so edges and flats catch highlights unevenly.
 */
export function brushedTexture(): THREE.CanvasTexture {
  return cached('brushed', () => {
    const s = 256
    const [c, g] = canvas(s, s)
    const r = rand(29)
    g.fillStyle = 'rgb(84,84,84)'
    g.fillRect(0, 0, s, s)
    for (let i = 0; i < 900; i++) {
      const v = 60 + Math.floor(r() * 70)
      g.fillStyle = `rgba(${v},${v},${v},0.35)`
      g.fillRect(r() * s, r() * s, 20 + r() * 120, 0.7)
    }
    for (let i = 0; i < 14; i++) blob(g, r() * s, r() * s, 10 + r() * 30, 10 + r() * 30, 40, 0.5)
    const t = new THREE.CanvasTexture(c)
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.repeat.set(12, 12)
    return t
  })
}
