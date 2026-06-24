// Famicom / NES target device.
//
// NES background graphics model reproduced here:
//  - 64-color master palette (the PPU's fixed colours)
//  - one shared backdrop colour + 4 sub-palettes of 3 colours each
//  - palette is chosen per 16x16 "attribute" region (one of the 4 sub-palettes)
//  - inside an 8x8 tile each pixel is 2 bits -> 4 colours (index 0 = backdrop)
//
// Because the 4 sub-palettes are not fixed (unlike ZX), we optimise them for the
// image: snap pixels to the master palette, cluster the 16x16 regions with
// k-means, then build/refine 4 sub-palettes and quantise.

import { floatToRgb, rgbDist2 } from '../color'
import type { Control, Device, DeviceConversion, ExportFormat, FloatImage } from '../types'

// Standard 2C02 master palette (commonly used RGB approximation).
// prettier-ignore
const NES_RGB: [number, number, number][] = [
  [ 84, 84, 84],[  0, 30,116],[  8, 16,144],[ 48,  0,136],[ 68,  0,100],[ 92,  0, 48],[ 84,  4,  0],[ 60, 24,  0],[ 32, 42,  0],[  8, 58,  0],[  0, 64,  0],[  0, 60,  0],[  0, 50, 60],[  0,  0,  0],[  0,  0,  0],[  0,  0,  0],
  [152,150,152],[  8, 76,196],[ 48, 50,236],[ 92, 30,228],[136, 20,176],[160, 20,100],[152, 34, 32],[120, 60,  0],[ 84, 90,  0],[ 40,114,  0],[  8,124,  0],[  0,118, 40],[  0,102,120],[  0,  0,  0],[  0,  0,  0],[  0,  0,  0],
  [236,238,236],[ 76,154,236],[120,124,236],[176, 98,236],[228, 84,236],[236, 88,180],[236,106,100],[212,136, 32],[160,170,  0],[116,196,  0],[ 76,208, 32],[ 56,204,108],[ 56,180,204],[ 60, 60, 60],[  0,  0,  0],[  0,  0,  0],
  [236,238,236],[168,204,236],[188,188,236],[212,178,236],[236,174,236],[236,174,212],[236,180,176],[228,196,144],[204,210,120],[180,222,120],[168,226,144],[152,226,180],[160,214,228],[160,162,160],[  0,  0,  0],[  0,  0,  0],
]

export const NES_PALETTE: number[] = NES_RGB.map(([r, g, b]) => (r << 16) | (g << 8) | b)

const BLACK_INDEX = 0x0f

function nearestMaster(c: number): number {
  let best = 0
  let bestDist = Infinity
  for (let i = 0; i < NES_PALETTE.length; i++) {
    const d = rgbDist2(c, NES_PALETTE[i])
    if (d < bestDist) {
      bestDist = d
      best = i
    }
  }
  return best
}

interface Opts {
  widthCells: number
  heightCells: number
  backdropMode: number // 0 auto, 1 black
  paletteRegion: number // 0 => 16px, 1 => 8px
}

const defaults: Record<string, number> = {
  widthCells: 32,
  heightCells: 30,
  backdropMode: 0,
  paletteRegion: 0,
}

function readOpts(opts: Record<string, number>): Opts {
  return { ...defaults, ...opts } as unknown as Opts
}

const regionPx = (o: Opts) => (o.paletteRegion === 1 ? 8 : 16)

// Pick the top `n` distinct master indices from a histogram, excluding backdrop.
function topColors(hist: Int32Array, backdrop: number, n: number): number[] {
  const idx = Array.from({ length: 64 }, (_, i) => i).filter((i) => i !== backdrop)
  idx.sort((a, b) => hist[b] - hist[a])
  const out: number[] = []
  for (const i of idx) {
    if (hist[i] <= 0) break
    out.push(i)
    if (out.length >= n) break
  }
  while (out.length < n) out.push(backdrop)
  return out
}

interface Internal {
  W: number
  H: number
  preview: Uint8ClampedArray
  perPixelColor: Uint8Array // 0..3 within the cell's sub-palette
  cellPalette: Uint8Array // sub-palette index 0..3 per region cell
  subPalettes: number[][] // 4 x [backdrop, c1, c2, c3] master indices
  backdrop: number
  pcols: number
  prows: number
  region: number
}

function convertInternal(img: FloatImage, o: Opts): Internal {
  const W = img.width
  const H = img.height
  const region = regionPx(o)
  const pcols = Math.ceil(W / region)
  const prows = Math.ceil(H / region)
  const ncells = pcols * prows
  const px = W * H

  // float -> packed int RGB + snap to master palette
  const proc = new Int32Array(px)
  const snap = new Uint8Array(px)
  const globalHist = new Int32Array(64)
  for (let i = 0; i < px; i++) {
    const c = floatToRgb(img.data[i * 3], img.data[i * 3 + 1], img.data[i * 3 + 2])
    proc[i] = c
    const m = nearestMaster(c)
    snap[i] = m
    globalHist[m]++
  }

  // backdrop colour
  let backdrop = BLACK_INDEX
  if (o.backdropMode === 0) {
    let best = -1
    for (let i = 0; i < 64; i++) if (globalHist[i] > best) { best = globalHist[i]; backdrop = i }
  }

  // per-cell stats: non-backdrop average colour + colour histogram
  const cellCount = new Int32Array(ncells)
  const cellR = new Float64Array(ncells)
  const cellG = new Float64Array(ncells)
  const cellB = new Float64Array(ncells)
  const cellHist = new Int32Array(ncells * 64)
  for (let y = 0; y < H; y++) {
    const cy = (y / region) | 0
    for (let x = 0; x < W; x++) {
      const i = y * W + x
      const cell = cy * pcols + ((x / region) | 0)
      const m = snap[i]
      if (m !== backdrop) {
        cellHist[cell * 64 + m]++
        cellCount[cell]++
        cellR[cell] += (proc[i] >> 16) & 0xff
        cellG[cell] += (proc[i] >> 8) & 0xff
        cellB[cell] += proc[i] & 0xff
      }
    }
  }
  const cellAvg = new Int32Array(ncells)
  for (let c = 0; c < ncells; c++) {
    if (cellCount[c] > 0) {
      const r = (cellR[c] / cellCount[c]) | 0
      const g = (cellG[c] / cellCount[c]) | 0
      const b = (cellB[c] / cellCount[c]) | 0
      cellAvg[c] = (r << 16) | (g << 8) | b
    } else {
      cellAvg[c] = NES_PALETTE[backdrop]
    }
  }

  // --- k-means over cell average colours into 4 clusters (deterministic init) ---
  const K = 4
  const centers = new Int32Array(K)
  centers[0] = cellAvg[0]
  for (let k = 1; k < K; k++) {
    // farthest-first: pick the cell maximising min distance to chosen centers
    let bestCell = 0
    let bestDist = -1
    for (let c = 0; c < ncells; c++) {
      let dmin = Infinity
      for (let j = 0; j < k; j++) dmin = Math.min(dmin, rgbDist2(cellAvg[c], centers[j]))
      if (dmin > bestDist) { bestDist = dmin; bestCell = c }
    }
    centers[k] = cellAvg[bestCell]
  }
  const membership = new Uint8Array(ncells)
  for (let iter = 0; iter < 8; iter++) {
    for (let c = 0; c < ncells; c++) {
      let best = 0
      let bestDist = Infinity
      for (let k = 0; k < K; k++) {
        const d = rgbDist2(cellAvg[c], centers[k])
        if (d < bestDist) { bestDist = d; best = k }
      }
      membership[c] = best
    }
    const sr = new Float64Array(K), sg = new Float64Array(K), sb = new Float64Array(K), cnt = new Int32Array(K)
    for (let c = 0; c < ncells; c++) {
      const k = membership[c]
      sr[k] += (cellAvg[c] >> 16) & 0xff
      sg[k] += (cellAvg[c] >> 8) & 0xff
      sb[k] += cellAvg[c] & 0xff
      cnt[k]++
    }
    for (let k = 0; k < K; k++) {
      if (cnt[k] > 0) {
        centers[k] = (((sr[k] / cnt[k]) | 0) << 16) | (((sg[k] / cnt[k]) | 0) << 8) | ((sb[k] / cnt[k]) | 0)
      }
    }
  }

  // build 4 sub-palettes from a membership, refine membership against them
  const buildSubPalettes = (mem: Uint8Array): number[][] => {
    const subs: number[][] = []
    for (let k = 0; k < K; k++) {
      const agg = new Int32Array(64)
      for (let c = 0; c < ncells; c++) {
        if (mem[c] !== k) continue
        for (let i = 0; i < 64; i++) agg[i] += cellHist[c * 64 + i]
      }
      subs.push([backdrop, ...topColors(agg, backdrop, 3)])
    }
    return subs
  }

  const cellError = (cell: number, sub: number[]): number => {
    const x0 = (cell % pcols) * region
    const y0 = ((cell / pcols) | 0) * region
    let err = 0
    for (let y = y0; y < Math.min(H, y0 + region); y++) {
      for (let x = x0; x < Math.min(W, x0 + region); x++) {
        const c = proc[y * W + x]
        let d = Infinity
        for (let j = 0; j < 4; j++) d = Math.min(d, rgbDist2(c, NES_PALETTE[sub[j]]))
        err += d
      }
    }
    return err
  }

  let subPalettes = buildSubPalettes(membership)
  for (let pass = 0; pass < 2; pass++) {
    for (let c = 0; c < ncells; c++) {
      let best = 0
      let bestErr = Infinity
      for (let k = 0; k < K; k++) {
        const e = cellError(c, subPalettes[k])
        if (e < bestErr) { bestErr = e; best = k }
      }
      membership[c] = best
    }
    subPalettes = buildSubPalettes(membership)
  }

  // quantise pixels and build preview
  const perPixelColor = new Uint8Array(px)
  const preview = new Uint8ClampedArray(px * 4)
  for (let y = 0; y < H; y++) {
    const cy = (y / region) | 0
    for (let x = 0; x < W; x++) {
      const i = y * W + x
      const cell = cy * pcols + ((x / region) | 0)
      const sub = subPalettes[membership[cell]]
      const c = proc[i]
      let bestJ = 0
      let bestDist = Infinity
      for (let j = 0; j < 4; j++) {
        const d = rgbDist2(c, NES_PALETTE[sub[j]])
        if (d < bestDist) { bestDist = d; bestJ = j }
      }
      perPixelColor[i] = bestJ
      const rgb = NES_PALETTE[sub[bestJ]]
      preview[i * 4] = (rgb >> 16) & 0xff
      preview[i * 4 + 1] = (rgb >> 8) & 0xff
      preview[i * 4 + 2] = rgb & 0xff
      preview[i * 4 + 3] = 255
    }
  }

  return {
    W, H, preview, perPixelColor,
    cellPalette: membership, subPalettes, backdrop, pcols, prows, region,
  }
}

// --- exporters -------------------------------------------------------------

/** Build CHR pattern table (2bpp planar) + 32x30 nametable + 64-byte attributes. */
function buildChrNam(r: Internal): { chr: Uint8Array; nam: Uint8Array; tileCount: number } {
  const cols = r.W / 8
  const rows = r.H / 8
  const tileMap = new Map<string, number>()
  const tiles: Uint8Array[] = []
  const nametable = new Uint8Array(cols * rows)

  for (let ty = 0; ty < rows; ty++) {
    for (let tx = 0; tx < cols; tx++) {
      const tile = new Uint8Array(16)
      for (let py = 0; py < 8; py++) {
        let p0 = 0
        let p1 = 0
        for (let pxi = 0; pxi < 8; pxi++) {
          const v = r.perPixelColor[(ty * 8 + py) * r.W + tx * 8 + pxi]
          p0 = (p0 << 1) | (v & 1)
          p1 = (p1 << 1) | ((v >> 1) & 1)
        }
        tile[py] = p0
        tile[py + 8] = p1
      }
      const key = Array.from(tile).map((b) => b.toString(16).padStart(2, '0')).join('')
      let idx = tileMap.get(key)
      if (idx === undefined) {
        idx = tiles.length
        if (idx < 256) {
          tiles.push(tile)
          tileMap.set(key, idx)
        } else {
          idx = 255 // overflow: NES nametable can index only 256 tiles
        }
      }
      nametable[ty * cols + tx] = idx
    }
  }

  const chr = new Uint8Array(tiles.length * 16)
  tiles.forEach((t, i) => chr.set(t, i * 16))

  // attribute table: 8x8 grid of bytes, each covering 32x32px (4 quadrants of 16x16)
  const attr = new Uint8Array(64)
  const palAt = (px16x: number, px16y: number): number => {
    // map a 16x16 quadrant to its sub-palette index, downsampling if region=8
    const x = Math.min(r.W - 1, px16x * 16)
    const y = Math.min(r.H - 1, px16y * 16)
    const cell = ((y / r.region) | 0) * r.pcols + ((x / r.region) | 0)
    return r.cellPalette[cell] & 3
  }
  const qx = Math.ceil(r.W / 16)
  const qy = Math.ceil(r.H / 16)
  for (let ay = 0; ay < 8; ay++) {
    for (let ax = 0; ax < 8; ax++) {
      const tl = palAt(Math.min(qx - 1, ax * 2), Math.min(qy - 1, ay * 2))
      const tr = palAt(Math.min(qx - 1, ax * 2 + 1), Math.min(qy - 1, ay * 2))
      const bl = palAt(Math.min(qx - 1, ax * 2), Math.min(qy - 1, ay * 2 + 1))
      const br = palAt(Math.min(qx - 1, ax * 2 + 1), Math.min(qy - 1, ay * 2 + 1))
      attr[ay * 8 + ax] = tl | (tr << 2) | (bl << 4) | (br << 6)
    }
  }

  // .nam = 960 bytes nametable (32x30) + 64 bytes attributes
  const nam = new Uint8Array(960 + 64)
  // place our (possibly non-32x30) nametable into the standard 32-wide layout
  for (let ty = 0; ty < Math.min(rows, 30); ty++) {
    for (let tx = 0; tx < Math.min(cols, 32); tx++) {
      nam[ty * 32 + tx] = nametable[ty * cols + tx]
    }
  }
  nam.set(attr, 960)

  return { chr, nam, tileCount: tiles.length }
}

function buildPal(r: Internal): Uint8Array {
  // 32 bytes: 16 background (4 palettes x 4) + 16 sprite placeholder
  const out = new Uint8Array(32)
  for (let k = 0; k < 4; k++) {
    for (let j = 0; j < 4; j++) out[k * 4 + j] = r.subPalettes[k][j] & 0x3f
  }
  for (let k = 0; k < 4; k++) {
    out[16 + k * 4] = r.backdrop & 0x3f
    out[16 + k * 4 + 1] = r.subPalettes[k][1] & 0x3f
    out[16 + k * 4 + 2] = r.subPalettes[k][2] & 0x3f
    out[16 + k * 4 + 3] = r.subPalettes[k][3] & 0x3f
  }
  return out
}

// --- device definition -----------------------------------------------------

const options: Control[] = [
  { key: 'backdropMode', label: 'nes.backdropMode', hint: 'nes.backdropMode.hint', type: 'select', options: ['nes.backdrop.auto', 'nes.backdrop.black'] },
  { key: 'paletteRegion', label: 'nes.paletteRegion', hint: 'nes.paletteRegion.hint', type: 'select', options: ['nes.region.16', 'nes.region.8'] },
  { key: 'widthCells', label: 'common.widthCells', hint: 'common.widthCells.hint', type: 'slider', min: 1, max: 32, step: 1 },
  { key: 'heightCells', label: 'common.heightCells', hint: 'common.heightCells.hint', type: 'slider', min: 1, max: 30, step: 1 },
]

const exportFormats: ExportFormat[] = [
  { id: 'png', label: 'fmt.png', ext: 'png', mime: 'image/png', binary: true },
  { id: 'pal', label: 'nes.fmt.pal', ext: 'pal', mime: 'application/octet-stream', binary: true },
  { id: 'chr', label: 'nes.fmt.chr', ext: 'chr', mime: 'application/octet-stream', binary: true },
  { id: 'nam', label: 'nes.fmt.nam', ext: 'nam', mime: 'application/octet-stream', binary: true },
]

export const nesDevice: Device = {
  id: 'nes',
  name: 'Famicom / NES',
  options,
  defaults,
  exportFormats,
  palette: NES_PALETTE,
  fullscreen: { widthCells: 32, heightCells: 28 }, // NTSC visible 256x224
  fullscreenPal: { widthCells: 32, heightCells: 30 }, // PAL 256x240
  resolution(opts) {
    const o = readOpts(opts)
    return { width: o.widthCells * 8, height: o.heightCells * 8 }
  },
  cell(opts) {
    const px = regionPx(readOpts(opts))
    return { w: px, h: px, colors: 4 } // backdrop + 3 sub-palette colours
  },
  estimate(r, g, b) {
    const rgb = NES_PALETTE[nearestMaster(floatToRgb(r, g, b))]
    return [((rgb >> 16) & 0xff) / 255, ((rgb >> 8) & 0xff) / 255, (rgb & 0xff) / 255]
  },
  convert(img, opts): DeviceConversion {
    const o = readOpts(opts)
    const r = convertInternal(img, o)
    return {
      width: r.W,
      height: r.H,
      preview: r.preview,
      exportData(formatId) {
        switch (formatId) {
          case 'pal':
            return buildPal(r)
          case 'chr':
            return buildChrNam(r).chr
          case 'nam':
            return buildChrNam(r).nam
          default:
            return r.preview as unknown as Uint8Array
        }
      },
    }
  },
}
