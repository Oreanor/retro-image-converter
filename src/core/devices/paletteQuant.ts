// Shared palette-quantisation engine used by tile-palette devices
// (SNES, Sega Master System, Sega Mega Drive). They all share the same model:
// pick ONE palette per 8x8 tile out of N optimised palettes of C colours each,
// where colours come from a device-specific master palette (the `snap` fn).
//
// Two strategies:
//  - quantizeTiles: N palettes, per-tile assignment (median-cut + k-means)
//  - quantizeGlobal: a single palette of C colours (no per-tile clash)

import { rgbDist2 } from '../color'

export const rOf = (c: number) => (c >> 16) & 0xff
export const gOf = (c: number) => (c >> 8) & 0xff
export const bOf = (c: number) => c & 0xff

/** A function snapping an arbitrary packed RGB to the device's master palette. */
export type SnapFn = (c: number) => number

export interface TileQuantResult {
  W: number
  H: number
  colors: number
  palettes: number[][] // packed RGB, one array per palette slot
  tilePalette: Uint8Array // palette index per 8x8 tile
  perPixelIndex: Uint8Array // colour index within the tile's palette
  preview: Uint8ClampedArray
}

export function nearestIn(c: number, palette: number[]): number {
  let best = 0
  let bestDist = Infinity
  for (let i = 0; i < palette.length; i++) {
    const d = rgbDist2(c, palette[i])
    if (d < bestDist) { bestDist = d; best = i }
  }
  return best
}

// --- median cut ------------------------------------------------------------

interface Box { lo: number; hi: number; axis: number; extent: number }

function boxStats(arr: number[], lo: number, hi: number): { axis: number; extent: number } {
  let rMin = 255, gMin = 255, bMin = 255, rMax = 0, gMax = 0, bMax = 0
  for (let i = lo; i < hi; i++) {
    const c = arr[i]
    const r = rOf(c), g = gOf(c), b = bOf(c)
    if (r < rMin) rMin = r; if (r > rMax) rMax = r
    if (g < gMin) gMin = g; if (g > gMax) gMax = g
    if (b < bMin) bMin = b; if (b > bMax) bMax = b
  }
  const dr = rMax - rMin, dg = gMax - gMin, db = bMax - bMin
  const wg = dg * 1.2
  if (wg >= dr && wg >= db) return { axis: 1, extent: dg }
  if (dr >= db) return { axis: 0, extent: dr }
  return { axis: 2, extent: db }
}

function average(arr: number[], lo: number, hi: number, snap: SnapFn): number {
  let r = 0, g = 0, b = 0
  const n = hi - lo
  for (let i = lo; i < hi; i++) { r += rOf(arr[i]); g += gOf(arr[i]); b += bOf(arr[i]) }
  return snap((((r / n) | 0) << 16) | (((g / n) | 0) << 8) | ((b / n) | 0))
}

/** Produce up to `target` representative colours (each snapped to master). */
export function medianCut(pixels: number[], target: number, snap: SnapFn): number[] {
  if (pixels.length === 0) return [0]
  const arr = pixels.slice()
  const s0 = boxStats(arr, 0, arr.length)
  const boxes: Box[] = [{ lo: 0, hi: arr.length, axis: s0.axis, extent: s0.extent }]
  while (boxes.length < target) {
    let pick = -1, best = -1
    for (let i = 0; i < boxes.length; i++) {
      if (boxes[i].hi - boxes[i].lo > 1 && boxes[i].extent > best) { best = boxes[i].extent; pick = i }
    }
    if (pick < 0) break
    const box = boxes[pick]
    const shift = box.axis === 0 ? 16 : box.axis === 1 ? 8 : 0
    const seg = arr.slice(box.lo, box.hi)
    seg.sort((a, b) => ((a >> shift) & 0xff) - ((b >> shift) & 0xff))
    for (let i = 0; i < seg.length; i++) arr[box.lo + i] = seg[i]
    const mid = (box.lo + box.hi) >> 1
    const sA = boxStats(arr, box.lo, mid)
    const sB = boxStats(arr, mid, box.hi)
    boxes[pick] = { lo: box.lo, hi: mid, axis: sA.axis, extent: sA.extent }
    boxes.push({ lo: mid, hi: box.hi, axis: sB.axis, extent: sB.extent })
  }
  return boxes.map((b) => average(arr, b.lo, b.hi, snap))
}

// --- shared helpers --------------------------------------------------------

function buildPreview(W: number, H: number, finalColor: Int32Array): Uint8ClampedArray {
  const preview = new Uint8ClampedArray(W * H * 4)
  for (let i = 0; i < W * H; i++) {
    const c = finalColor[i]
    preview[i * 4] = rOf(c)
    preview[i * 4 + 1] = gOf(c)
    preview[i * 4 + 2] = bOf(c)
    preview[i * 4 + 3] = 255
  }
  return preview
}

function nearestCenter(c: number, centers: Int32Array, n: number): number {
  let best = 0, bestDist = Infinity
  for (let k = 0; k < n; k++) {
    const d = rgbDist2(c, centers[k])
    if (d < bestDist) { bestDist = d; best = k }
  }
  return best
}

/** Single palette of `colors` colours, every pixel free to use any of them. */
export function quantizeGlobal(
  snapped: Int32Array,
  W: number,
  H: number,
  colors: number,
  snap: SnapFn,
): TileQuantResult {
  const palette = medianCut(Array.from(snapped), colors, snap)
  const cache = new Map<number, number>()
  const out = new Int32Array(W * H)
  const perPixelIndex = new Uint8Array(W * H)
  for (let i = 0; i < W * H; i++) {
    const c = snapped[i]
    let idx = cache.get(c)
    if (idx === undefined) { idx = nearestIn(c, palette); cache.set(c, idx) }
    perPixelIndex[i] = idx
    out[i] = palette[idx]
  }
  return {
    W, H, colors, palettes: [palette],
    tilePalette: new Uint8Array((W / 8) * (H / 8)),
    perPixelIndex,
    preview: buildPreview(W, H, out),
  }
}

/** N palettes of `colors` colours; one palette chosen per 8x8 tile. */
export function quantizeTiles(
  snapped: Int32Array,
  W: number,
  H: number,
  colors: number,
  paletteCount: number,
  snap: SnapFn,
): TileQuantResult {
  const tilesX = W / 8, tilesY = H / 8
  const ntiles = tilesX * tilesY
  const N = Math.max(1, Math.min(8, paletteCount))

  const tilePixels: number[][] = []
  const tileAvg = new Int32Array(ntiles)
  for (let ty = 0; ty < tilesY; ty++) {
    for (let tx = 0; tx < tilesX; tx++) {
      const list: number[] = []
      let r = 0, g = 0, b = 0
      for (let py = 0; py < 8; py++) {
        for (let px = 0; px < 8; px++) {
          const c = snapped[(ty * 8 + py) * W + tx * 8 + px]
          list.push(c)
          r += rOf(c); g += gOf(c); b += bOf(c)
        }
      }
      const t = ty * tilesX + tx
      tilePixels[t] = list
      tileAvg[t] = (((r / 64) | 0) << 16) | (((g / 64) | 0) << 8) | ((b / 64) | 0)
    }
  }

  const centers = new Int32Array(N)
  centers[0] = tileAvg[0]
  for (let k = 1; k < N; k++) {
    let bestTile = 0, bestDist = -1
    for (let t = 0; t < ntiles; t++) {
      let dmin = Infinity
      for (let j = 0; j < k; j++) dmin = Math.min(dmin, rgbDist2(tileAvg[t], centers[j]))
      if (dmin > bestDist) { bestDist = dmin; bestTile = t }
    }
    centers[k] = tileAvg[bestTile]
  }
  const membership = new Uint8Array(ntiles)
  for (let iter = 0; iter < 6; iter++) {
    for (let t = 0; t < ntiles; t++) membership[t] = nearestCenter(tileAvg[t], centers, N)
    const sr = new Float64Array(N), sg = new Float64Array(N), sb = new Float64Array(N), cnt = new Int32Array(N)
    for (let t = 0; t < ntiles; t++) {
      const k = membership[t]
      sr[k] += rOf(tileAvg[t]); sg[k] += gOf(tileAvg[t]); sb[k] += bOf(tileAvg[t]); cnt[k]++
    }
    for (let k = 0; k < N; k++) {
      if (cnt[k]) centers[k] = (((sr[k] / cnt[k]) | 0) << 16) | (((sg[k] / cnt[k]) | 0) << 8) | ((sb[k] / cnt[k]) | 0)
    }
  }

  const buildPalettes = (mem: Uint8Array): number[][] => {
    const groups: number[][] = Array.from({ length: N }, () => [])
    for (let t = 0; t < ntiles; t++) {
      const arr = groups[mem[t]]
      const px = tilePixels[t]
      for (let i = 0; i < px.length; i++) arr.push(px[i])
    }
    return groups.map((g) => (g.length ? medianCut(g, colors, snap) : [0]))
  }

  const tileError = (t: number, pal: number[]): number => {
    const px = tilePixels[t]
    let err = 0
    for (let i = 0; i < px.length; i++) {
      const c = px[i]
      let d = Infinity
      for (let j = 0; j < pal.length; j++) { const dd = rgbDist2(c, pal[j]); if (dd < d) d = dd }
      err += d
    }
    return err
  }

  let palettes = buildPalettes(membership)
  for (let pass = 0; pass < 2; pass++) {
    for (let t = 0; t < ntiles; t++) {
      let best = 0, bestErr = Infinity
      for (let k = 0; k < N; k++) { const e = tileError(t, palettes[k]); if (e < bestErr) { bestErr = e; best = k } }
      membership[t] = best
    }
    palettes = buildPalettes(membership)
  }

  const out = new Int32Array(W * H)
  const perPixelIndex = new Uint8Array(W * H)
  for (let ty = 0; ty < tilesY; ty++) {
    for (let tx = 0; tx < tilesX; tx++) {
      const pal = palettes[membership[ty * tilesX + tx]]
      for (let py = 0; py < 8; py++) {
        for (let px = 0; px < 8; px++) {
          const i = (ty * 8 + py) * W + tx * 8 + px
          const idx = nearestIn(snapped[i], pal)
          perPixelIndex[i] = idx
          out[i] = pal[idx]
        }
      }
    }
  }

  return { W, H, colors, palettes, tilePalette: membership, perPixelIndex, preview: buildPreview(W, H, out) }
}
