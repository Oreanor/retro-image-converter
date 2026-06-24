// Super Nintendo / Super Famicom target device.
//
// Constraints: RGB555 master colour, 8x8 tiles each picking one palette,
// bit depth = colours per palette (2bpp=4, 4bpp=16, 8bpp=256), up to 8 palettes.
// 8bpp is Mode 3: a single optimised 256-colour palette.
//
// Exports: PNG, CGRAM palette (.pal), CHR tiles (.chr, planar), tilemap (.map).

import { floatToRgb } from '../color'
import type { Control, Device, DeviceConversion, ExportFormat } from '../types'
import { bOf, gOf, quantizeGlobal, quantizeTiles, rOf, type TileQuantResult } from './paletteQuant'

/** Snap a packed RGB colour to the SNES RGB555 grid (5 bits per channel). */
function snap555(c: number): number {
  const r5 = rOf(c) >> 3, g5 = gOf(c) >> 3, b5 = bOf(c) >> 3
  return ((((r5 << 3) | (r5 >> 2)) << 16) | (((g5 << 3) | (g5 >> 2)) << 8) | ((b5 << 3) | (b5 >> 2)))
}

/** SNES CGRAM 15-bit BGR word for a packed RGB colour. */
function toBgr555(c: number): number {
  return ((bOf(c) >> 3) << 10) | ((gOf(c) >> 3) << 5) | (rOf(c) >> 3)
}

interface Opts {
  widthCells: number
  heightCells: number
  colorDepth: number // 0=2bpp(4), 1=4bpp(16), 2=8bpp(256)
  paletteCount: number
}

const defaults: Record<string, number> = {
  widthCells: 32,
  heightCells: 28,
  colorDepth: 1,
  paletteCount: 8,
}

const colorsForDepth = (d: number) => (d === 0 ? 4 : d === 2 ? 256 : 16)
const bppForDepth = (d: number) => (d === 0 ? 2 : d === 2 ? 8 : 4)

function readOpts(opts: Record<string, number>): Opts {
  return { ...defaults, ...opts } as unknown as Opts
}

type Internal = TileQuantResult & { bpp: number }

// --- exporters -------------------------------------------------------------

function buildPal(r: Internal): Uint8Array {
  const out = new Uint8Array(r.palettes.length * r.colors * 2)
  let o = 0
  for (const pal of r.palettes) {
    for (let i = 0; i < r.colors; i++) {
      const w = i < pal.length ? toBgr555(pal[i]) : 0
      out[o++] = w & 0xff
      out[o++] = (w >> 8) & 0xff
    }
  }
  return out
}

function buildChr(r: Internal): { chr: Uint8Array; tileIndex: Uint16Array; tilePalette: Uint8Array } {
  const cols = r.W / 8, rows = r.H / 8
  const pairs = r.bpp / 2
  const bytesPerTile = pairs * 16
  const map = new Map<string, number>()
  const tiles: Uint8Array[] = []
  const tileIndex = new Uint16Array(cols * rows)
  const tilePalette = new Uint8Array(cols * rows)

  for (let ty = 0; ty < rows; ty++) {
    for (let tx = 0; tx < cols; tx++) {
      const tile = new Uint8Array(bytesPerTile)
      for (let p = 0; p < pairs; p++) {
        const planeLo = p * 2
        for (let py = 0; py < 8; py++) {
          let b0 = 0, b1 = 0
          for (let px = 0; px < 8; px++) {
            const v = r.perPixelIndex[(ty * 8 + py) * r.W + tx * 8 + px]
            b0 = (b0 << 1) | ((v >> planeLo) & 1)
            b1 = (b1 << 1) | ((v >> (planeLo + 1)) & 1)
          }
          tile[p * 16 + py * 2] = b0
          tile[p * 16 + py * 2 + 1] = b1
        }
      }
      const key = Array.from(tile).map((x) => x.toString(16).padStart(2, '0')).join('')
      let idx = map.get(key)
      if (idx === undefined) {
        idx = tiles.length
        if (idx < 1024) { tiles.push(tile); map.set(key, idx) } else idx = 1023
      }
      const cell = ty * cols + tx
      tileIndex[cell] = idx
      tilePalette[cell] = r.tilePalette[cell]
    }
  }
  const chr = new Uint8Array(tiles.length * bytesPerTile)
  tiles.forEach((t, i) => chr.set(t, i * bytesPerTile))
  return { chr, tileIndex, tilePalette }
}

function buildMap(r: Internal): Uint8Array {
  const cols = r.W / 8, rows = r.H / 8
  const { tileIndex, tilePalette } = buildChr(r)
  const out = new Uint8Array(cols * rows * 2)
  for (let i = 0; i < cols * rows; i++) {
    const entry = (tileIndex[i] & 0x3ff) | ((tilePalette[i] & 7) << 10)
    out[i * 2] = entry & 0xff
    out[i * 2 + 1] = (entry >> 8) & 0xff
  }
  return out
}

// --- device definition -----------------------------------------------------

const options: Control[] = [
  { key: 'colorDepth', label: 'snes.colorDepth', hint: 'snes.colorDepth.hint', type: 'select', options: ['snes.depth.2', 'snes.depth.4', 'snes.depth.8'] },
  { key: 'paletteCount', label: 'snes.paletteCount', hint: 'snes.paletteCount.hint', type: 'slider', min: 1, max: 8, step: 1 },
  { key: 'widthCells', label: 'common.widthCells', hint: 'common.widthCells.hint', type: 'slider', min: 1, max: 32, step: 1 },
  { key: 'heightCells', label: 'common.heightCells', hint: 'common.heightCells.hint', type: 'slider', min: 1, max: 32, step: 1 },
]

const exportFormats: ExportFormat[] = [
  { id: 'png', label: 'fmt.png', ext: 'png', mime: 'image/png', binary: true },
  { id: 'pal', label: 'snes.fmt.pal', ext: 'pal', mime: 'application/octet-stream', binary: true },
  { id: 'chr', label: 'snes.fmt.chr', ext: 'chr', mime: 'application/octet-stream', binary: true },
  { id: 'map', label: 'snes.fmt.map', ext: 'map', mime: 'application/octet-stream', binary: true },
]

export const snesDevice: Device = {
  id: 'snes',
  name: 'Super Nintendo / SFC',
  options,
  defaults,
  exportFormats,
  fullscreen: { widthCells: 32, heightCells: 28 }, // NTSC 256x224
  fullscreenPal: { widthCells: 32, heightCells: 30 }, // PAL 256x240 (overscan)
  resolution(opts) {
    const o = readOpts(opts)
    return { width: o.widthCells * 8, height: o.heightCells * 8 }
  },
  cell(opts) {
    // colours per 8x8 tile depend on the chosen bit depth
    return { w: 8, h: 8, colors: colorsForDepth(readOpts(opts).colorDepth) }
  },
  estimate(r, g, b) {
    const c = snap555(floatToRgb(r, g, b))
    return [rOf(c) / 255, gOf(c) / 255, bOf(c) / 255]
  },
  convert(img, opts): DeviceConversion {
    const o = readOpts(opts)
    const W = img.width, H = img.height
    const snapped = new Int32Array(W * H)
    for (let i = 0; i < W * H; i++) {
      snapped[i] = snap555(floatToRgb(img.data[i * 3], img.data[i * 3 + 1], img.data[i * 3 + 2]))
    }
    const colors = colorsForDepth(o.colorDepth)
    const bpp = bppForDepth(o.colorDepth)
    const q =
      colors === 256
        ? quantizeGlobal(snapped, W, H, 256, snap555)
        : quantizeTiles(snapped, W, H, colors, o.paletteCount, snap555)
    const internal: Internal = { ...q, bpp }

    return {
      width: W,
      height: H,
      preview: internal.preview,
      exportData(formatId) {
        switch (formatId) {
          case 'pal': return buildPal(internal)
          case 'chr': return buildChr(internal).chr
          case 'map': return buildMap(internal)
          default: return internal.preview as unknown as Uint8Array
        }
      },
    }
  },
}
