// ZX Spectrum target device.
//
// Ported from Jari Komppa's img2spec (zlib) conversion logic, with the palette
// fixed so that attribute color codes match real hardware (in the original the
// red/blue channels were swapped relative to the saved color codes).
//
// Spectrum constraints reproduced here:
//  - 15-color palette (8 base + 8 bright, black shared)
//  - "attribute clash": each colour cell (8x8 by default) holds only two
//    colours (ink + paper) plus a shared bright bit.

import { brightnessOf, floatToRgb, rgbDist2 } from '../color'
import type { Control, Device, DeviceConversion, ExportFormat, FloatImage } from '../types'

const NORMAL = 0xcd
const BRIGHT = 0xff

/** 16-entry palette indexed by hardware color code (0..7 normal, 8..15 bright). */
function buildPalette(): number[] {
  const pal: number[] = []
  for (let i = 0; i < 16; i++) {
    const v = i < 8 ? NORMAL : BRIGHT
    const code = i & 7
    const r = code & 2 ? v : 0
    const g = code & 4 ? v : 0
    const b = code & 1 ? v : 0
    // index 0 / 8 are black
    pal.push((r << 16) | (g << 8) | b)
  }
  return pal
}

export const ZX_PALETTE = buildPalette()

/** ZX color names by hardware code 0..7. */
export const ZX_COLOR_NAMES = [
  'black',
  'blue',
  'red',
  'magenta',
  'green',
  'cyan',
  'yellow',
  'white',
]

// Reorder a screen line index into Spectrum video RAM order.
function specY(y: number): number {
  return (
    (y & 0xff00) |
    (((y >> 0) & 7) << 3) |
    (((y >> 3) & 7) << 0) |
    (((y >> 6) & 3) << 6)
  )
}

function nearestPal(c: number, first: number, count: number): number {
  let best = first
  let bestDist = Infinity
  for (let i = first; i < first + count; i++) {
    const d = rgbDist2(c, ZX_PALETTE[i])
    if (d < bestDist) {
      bestDist = d
      best = i
    }
  }
  return best
}

function pickFrom2(c: number, col1: number, col2: number): number {
  return rgbDist2(c, ZX_PALETTE[col1]) <= rgbDist2(c, ZX_PALETTE[col2]) ? col1 : col2
}

interface Opts {
  cellSize: number // 0=8x8,1=8x4,2=8x2,3=8x1
  conversionMode: number // 0 popular,1 middle,2 median,3 dual median
  bright: number // 0..1
  pivotBias: number // 0..1
  paper: number // 0 optimal, 1..8 forced base color (code+1)
  attribOrder: number // 0 pretty, 1 compressable
  emptyCellInk: number // 0..7
  screenOrder: number // 0 linear, 1 spectrum RAM order
  widthCells: number
  heightCells: number
}

const cellHeightFor = (cellSize: number) => 8 >> cellSize

// --- per-cell color selection strategies ----------------------------------

function calcBrightness(
  proc: Int32Array,
  W: number,
  x: number,
  y: number,
  cellht: number,
  out: number[],
): number {
  let total = 0
  let c = 0
  for (let i = 0; i < cellht; i++) {
    for (let j = 0; j < 8; j++, c++) {
      const px = proc[(y * cellht + i) * W + x * 8 + j]
      const b = brightnessOf(px)
      out[c] = b
      total += b
    }
  }
  return total
}

function avgColors(
  proc: Int32Array,
  W: number,
  x: number,
  y: number,
  cellht: number,
  brightness: number[],
  total: number,
  pivot: number,
  o: Opts,
): [number, number] {
  let r0 = 0, g0 = 0, b0 = 0, lo = 0
  let r1 = 0, g1 = 0, b1 = 0, hi = 0
  let c = 0
  for (let i = 0; i < cellht; i++) {
    for (let j = 0; j < 8; j++, c++) {
      const px = proc[(y * cellht + i) * W + x * 8 + j]
      const r = (px >> 16) & 0xff
      const g = (px >> 8) & 0xff
      const b = px & 0xff
      if (brightness[c] > pivot) {
        r1 += r; g1 += g; b1 += b; hi++
      } else {
        r0 += r; g0 += g; b0 += b; lo++
      }
    }
  }
  if (lo) { r0 = (r0 / lo) | 0; g0 = (g0 / lo) | 0; b0 = (b0 / lo) | 0 }
  if (hi) { r1 = (r1 / hi) | 0; g1 = (g1 / hi) | 0; b1 = (b1 / hi) | 0 }
  const c0 = (r0 << 16) | (g0 << 8) | b0
  const c1 = (r1 << 16) | (g1 << 8) | b1

  let brights = 0
  const avg = total / (cellht * 8)
  if (avg > 0xff * 9 * (1 - o.bright)) brights = 8

  let res0 = nearestPal(c0, brights, 8)
  let res1 = nearestPal(c1, brights, 8)

  if (o.paper) {
    const closest = pickFrom2(ZX_PALETTE[o.paper - 1], res0, res1)
    if (closest === res0) {
      res0 = o.paper - 1
    } else {
      res1 = res0
      res0 = o.paper - 1
    }
  }
  return [res0, res1]
}

function findPopular(
  proc: Int32Array,
  spec: Uint8Array,
  W: number,
  x: number,
  y: number,
  cellht: number,
  o: Opts,
): [number, number] {
  let brights = 0
  let blacks = 0
  for (let i = 0; i < cellht; i++) {
    for (let j = 0; j < 8; j++) {
      const loc = (y * cellht + i) * W + x * 8 + j
      if (spec[loc] > 7) brights++
      if (spec[loc] === 0) blacks++
    }
  }
  if (brights >= ((63 - 64 * o.bright) * cellht) / 8 - blacks) brights = 8
  else brights = 0
  if (o.bright <= 0) brights = 0
  if (o.bright >= 1) brights = 8

  const counts = new Array(16).fill(0)
  for (let i = 0; i < cellht; i++) {
    for (let j = 0; j < 8; j++) {
      const loc = (y * cellht + i) * W + x * 8 + j
      const r = nearestPal(proc[loc], brights, 8)
      spec[loc] = r
      counts[r]++
    }
  }

  let col1 = 0
  if (o.paper === 0) {
    let best = 0
    for (let i = 0; i < 16; i++) if (counts[i] > best) { best = counts[i]; col1 = i }
  } else {
    col1 = o.paper - 1 + brights
  }
  counts[col1] = 0
  let col2 = 0
  let best = 0
  for (let i = 0; i < 16; i++) if (counts[i] > best) { best = counts[i]; col2 = i }
  return [col1, col2]
}

function sortedByBrightness(brightness: number[], n: number): number[] {
  const order = Array.from({ length: n }, (_, i) => i)
  order.sort((a, b) => brightness[a] - brightness[b])
  return order
}

// --- main conversion -------------------------------------------------------

function convertInternal(img: FloatImage, o: Opts) {
  const W = img.width
  const H = img.height
  const cellht = cellHeightFor(o.cellSize)
  const cols = W / 8
  const attrRows = H / cellht

  // float -> packed int RGB
  const proc = new Int32Array(W * H)
  for (let i = 0; i < W * H; i++) {
    proc[i] = floatToRgb(img.data[i * 3], img.data[i * 3 + 1], img.data[i * 3 + 2])
  }

  const spec = new Uint8Array(W * H) // per-pixel palette index of result
  const attributes = new Uint8Array(cols * attrRows)
  const bitmapLinear = new Uint8Array(cols * H)
  const bitmapScreen = new Uint8Array(cols * H)

  // seed spec with nearest 16-col (used by popular mode)
  for (let i = 0; i < W * H; i++) spec[i] = nearestPal(proc[i], 0, 16)

  const brightness: number[] = new Array(64)

  for (let cy = 0; cy < attrRows; cy++) {
    for (let cx = 0; cx < cols; cx++) {
      let col1 = 0
      let col2 = 0
      if (o.conversionMode === 0) {
        ;[col1, col2] = findPopular(proc, spec, W, cx, cy, cellht, o)
      } else {
        const total = calcBrightness(proc, W, cx, cy, cellht, brightness)
        const n = cellht * 8
        let pivot: number
        if (o.conversionMode === 1) {
          let p = total / n
          p -= Math.floor(p - 2 * p * o.pivotBias)
          pivot = p
        } else if (o.conversionMode === 2) {
          const order = sortedByBrightness(brightness, n)
          pivot = brightness[order[Math.floor((n - 1) * o.pivotBias)]]
        } else {
          const order = sortedByBrightness(brightness, n)
          const k = Math.floor((n * o.pivotBias) / 2)
          pivot = (brightness[order[k]] + brightness[order[n - k - 1]]) / 2
        }
        ;[col1, col2] = avgColors(proc, W, cx, cy, cellht, brightness, total, pivot, o)
      }

      if (col2 === 0 && col1 > 7) col2 = 8 // use bright black

      if (o.paper === 0 && o.attribOrder === 0 && col2 < col1) {
        const t = col1; col1 = col2; col2 = t
      }

      let live = 0
      for (let i = 0; i < cellht; i++) {
        for (let j = 0; j < 8; j++) {
          const row = cy * cellht + i
          const loc = row * W + cx * 8 + j
          const chosen = pickFrom2(proc[loc], col1, col2)
          spec[loc] = chosen
          const bit = chosen === col1 ? 0 : 1
          if (bit) live++
          const li = row * cols + cx
          bitmapLinear[li] = ((bitmapLinear[li] << 1) | bit) & 0xff
          const si = specY(row) * cols + cx
          bitmapScreen[si] = ((bitmapScreen[si] << 1) | bit) & 0xff
        }
      }
      if (live === 0) col2 = o.emptyCellInk

      attributes[cy * cols + cx] =
        (col2 & 7) | ((col1 & 7) << 3) | (((col1 & 8) !== 0 ? 1 : 0) << 6)
    }
  }

  // build preview RGBA from spec indices
  const preview = new Uint8ClampedArray(W * H * 4)
  for (let i = 0; i < W * H; i++) {
    const rgb = ZX_PALETTE[spec[i]]
    preview[i * 4] = (rgb >> 16) & 0xff
    preview[i * 4 + 1] = (rgb >> 8) & 0xff
    preview[i * 4 + 2] = rgb & 0xff
    preview[i * 4 + 3] = 255
  }

  return { W, H, cols, attrRows, attributes, bitmapLinear, bitmapScreen, preview }
}

// --- export helpers --------------------------------------------------------

function toCHeader(bitmap: Uint8Array, attr: Uint8Array, name: string): string {
  const lines: string[] = []
  lines.push(`// ${name} — ZX Spectrum bitmap + attributes`)
  const dump = (data: Uint8Array) => {
    const out: string[] = []
    for (let i = 0; i < data.length; i += 16) {
      const row = Array.from(data.subarray(i, i + 16)).map((v) => v.toString()).join(',')
      out.push('  ' + row + ',')
    }
    return out.join('\n')
  }
  lines.push(dump(bitmap))
  lines.push('')
  lines.push(dump(attr))
  return lines.join('\n') + '\n'
}

function toAsm(bitmap: Uint8Array, attr: Uint8Array, name: string): string {
  const lines: string[] = []
  lines.push(`; ${name} — ZX Spectrum bitmap + attributes`)
  const dump = (label: string, data: Uint8Array) => {
    lines.push(label)
    for (let i = 0; i < data.length; i += 8) {
      const row = Array.from(data.subarray(i, i + 8))
        .map((v) => '#' + v.toString(16).padStart(2, '0'))
        .join(',')
      lines.push('  .db ' + row)
    }
  }
  dump('bitmap:', bitmap)
  dump('attributes:', attr)
  return lines.join('\n') + '\n'
}

// --- device definition -----------------------------------------------------

const COLOR_KEYS = ['color.black', 'color.blue', 'color.red', 'color.magenta', 'color.green', 'color.cyan', 'color.yellow', 'color.white']

const options: Control[] = [
  { key: 'conversionMode', label: 'zx.conversionMode', hint: 'zx.conversionMode.hint', type: 'select', options: ['zx.cm.popular', 'zx.cm.avgMiddle', 'zx.cm.avgMedian', 'zx.cm.avgDualMedian'] },
  { key: 'cellSize', label: 'zx.cellSize', hint: 'zx.cellSize.hint', type: 'select', options: ['zx.cell.8x8', '8×4', '8×2', '8×1'] },
  { key: 'bright', label: 'zx.bright', hint: 'zx.bright.hint', type: 'slider', min: 0, max: 1, step: 0.01 },
  { key: 'pivotBias', label: 'zx.pivotBias', hint: 'zx.pivotBias.hint', type: 'slider', min: 0, max: 1, step: 0.01 },
  { key: 'paper', label: 'zx.paper', hint: 'zx.paper.hint', type: 'select', options: ['color.optimal', ...COLOR_KEYS] },
  { key: 'emptyCellInk', label: 'zx.emptyCellInk', hint: 'zx.emptyCellInk.hint', type: 'select', options: COLOR_KEYS },
  { key: 'attribOrder', label: 'zx.attribOrder', hint: 'zx.attribOrder.hint', type: 'select', options: ['zx.attr.pretty', 'zx.attr.compressable'] },
  { key: 'screenOrder', label: 'zx.screenOrder', hint: 'zx.screenOrder.hint', type: 'select', options: ['zx.order.linear', 'zx.order.spectrum'] },
  { key: 'widthCells', label: 'common.widthCells', hint: 'common.widthCells.hint', type: 'slider', min: 1, max: 64, step: 1 },
  { key: 'heightCells', label: 'common.heightCells', hint: 'common.heightCells.hint', type: 'slider', min: 1, max: 32, step: 1 },
]

const defaults: Record<string, number> = {
  conversionMode: 0,
  cellSize: 0,
  bright: 0.5,
  pivotBias: 0.5,
  paper: 0,
  emptyCellInk: 0,
  attribOrder: 0,
  screenOrder: 1,
  widthCells: 32,
  heightCells: 24,
}

const exportFormats: ExportFormat[] = [
  { id: 'png', label: 'fmt.png', ext: 'png', mime: 'image/png', binary: true },
  { id: 'scr', label: 'zx.fmt.scr', ext: 'scr', mime: 'application/octet-stream', binary: true },
  { id: 'h', label: 'zx.fmt.h', ext: 'h', mime: 'text/plain', binary: false },
  { id: 'asm', label: 'zx.fmt.asm', ext: 'asm', mime: 'text/plain', binary: false },
]

function readOpts(opts: Record<string, number>): Opts {
  const o = { ...defaults, ...opts }
  return o as unknown as Opts
}

export const zxSpectrumDevice: Device = {
  id: 'zx',
  name: 'ZX Spectrum',
  options,
  defaults,
  exportFormats,
  // unique 15-color palette (drop the duplicate black at index 8)
  palette: ZX_PALETTE.filter((_, i) => i !== 8),
  fullscreen: { widthCells: 32, heightCells: 24, cellSize: 0 },
  resolution(opts) {
    const o = readOpts(opts)
    return { width: o.widthCells * 8, height: o.heightCells * 8 }
  },
  cell(opts) {
    const o = readOpts(opts)
    return { w: 8, h: cellHeightFor(o.cellSize), colors: 2 } // ink + paper
  },
  estimate(r, g, b) {
    const idx = nearestPal(floatToRgb(r, g, b), 0, 16)
    const rgb = ZX_PALETTE[idx]
    return [((rgb >> 16) & 0xff) / 255, ((rgb >> 8) & 0xff) / 255, (rgb & 0xff) / 255]
  },
  convert(img, opts): DeviceConversion {
    const o = readOpts(opts)
    const r = convertInternal(img, o)
    const bitmap = o.screenOrder === 0 ? r.bitmapLinear : r.bitmapScreen
    return {
      width: r.W,
      height: r.H,
      preview: r.preview,
      exportData(formatId, baseName) {
        switch (formatId) {
          case 'scr': {
            const out = new Uint8Array(bitmap.length + r.attributes.length)
            out.set(bitmap, 0)
            out.set(r.attributes, bitmap.length)
            return out
          }
          case 'h':
            return toCHeader(bitmap, r.attributes, baseName)
          case 'asm':
            return toAsm(bitmap, r.attributes, baseName)
          default:
            // 'png' handled by the UI layer (needs canvas); return preview bytes
            return r.preview as unknown as Uint8Array
        }
      },
    }
  },
}
