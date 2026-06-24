// Sega Master System and Mega Drive / Genesis target devices.
//
// Both share the tile-palette model (one palette per 8x8 tile, chosen from N
// optimised palettes of 16 colours) — same engine as SNES 4bpp — but differ in:
//  - Master System: master palette = RGB222 (64 colours), 2 palettes, planar CHR
//  - Mega Drive:    master palette = RGB333 (512 colours), 4 palettes, packed CHR
//
// Exports: PNG, palette (.pal), tiles (.bin), tilemap (.map).

import { floatToRgb } from '../color'
import type { Control, Device, DeviceConversion, ExportFormat } from '../types'
import { bOf, gOf, quantizeTiles, rOf, type TileQuantResult } from './paletteQuant'

// --- master palette snapping ----------------------------------------------

/** Snap to RGB222 (Master System): 4 levels per channel (0,85,170,255). */
function snapRGB222(c: number): number {
  const q = (v: number) => Math.round((v / 255) * 3) * 85
  return (q(rOf(c)) << 16) | (q(gOf(c)) << 8) | q(bOf(c))
}

/** Full RGB222 master palette (64 colours), for the manual pixel-edit picker. */
const SMS_PALETTE: number[] = (() => {
  const lv = [0, 85, 170, 255]
  const pal: number[] = []
  for (const r of lv) for (const g of lv) for (const b of lv) pal.push((r << 16) | (g << 8) | b)
  return pal
})()

/** Snap to RGB333 (Mega Drive): 8 levels per channel. */
function snapRGB333(c: number): number {
  const q = (v: number) => Math.round((Math.round((v / 255) * 7) / 7) * 255)
  return (q(rOf(c)) << 16) | (q(gOf(c)) << 8) | q(bOf(c))
}

/** Full RGB333 master palette (512 colours), for the manual pixel-edit picker. */
const MD_PALETTE: number[] = (() => {
  const lv = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => Math.round((i / 7) * 255))
  const pal: number[] = []
  for (const r of lv) for (const g of lv) for (const b of lv) pal.push((r << 16) | (g << 8) | b)
  return pal
})()

// --- tile builder (dedup), parameterised by per-tile byte encoder ----------

function buildTiles(
  r: TileQuantResult,
  bytesPerTile: number,
  encode: (pixel: (px: number, py: number) => number, tile: Uint8Array) => void,
): { tiles: Uint8Array; tileIndex: Uint16Array; tilePalette: Uint8Array } {
  const cols = r.W / 8, rows = r.H / 8
  const map = new Map<string, number>()
  const list: Uint8Array[] = []
  const tileIndex = new Uint16Array(cols * rows)
  const tilePalette = new Uint8Array(cols * rows)

  for (let ty = 0; ty < rows; ty++) {
    for (let tx = 0; tx < cols; tx++) {
      const tile = new Uint8Array(bytesPerTile)
      encode((px, py) => r.perPixelIndex[(ty * 8 + py) * r.W + tx * 8 + px], tile)
      const key = Array.from(tile).map((x) => x.toString(16).padStart(2, '0')).join('')
      let idx = map.get(key)
      if (idx === undefined) {
        idx = list.length
        if (idx < 2048) { list.push(tile); map.set(key, idx) } else idx = 2047
      }
      const cell = ty * cols + tx
      tileIndex[cell] = idx
      tilePalette[cell] = r.tilePalette[cell]
    }
  }
  const tiles = new Uint8Array(list.length * bytesPerTile)
  list.forEach((t, i) => tiles.set(t, i * bytesPerTile))
  return { tiles, tileIndex, tilePalette }
}

// 4bpp planar (Master System): per row, 4 bytes = bitplanes 0..3
function encodePlanar(pixel: (px: number, py: number) => number, tile: Uint8Array) {
  for (let py = 0; py < 8; py++) {
    const planes = [0, 0, 0, 0]
    for (let px = 0; px < 8; px++) {
      const v = pixel(px, py)
      for (let p = 0; p < 4; p++) planes[p] = (planes[p] << 1) | ((v >> p) & 1)
    }
    for (let p = 0; p < 4; p++) tile[py * 4 + p] = planes[p]
  }
}

// 4bpp packed (Mega Drive): per row, 4 bytes, each byte = two pixels (hi=left)
function encodePacked(pixel: (px: number, py: number) => number, tile: Uint8Array) {
  for (let py = 0; py < 8; py++) {
    for (let px = 0; px < 8; px += 2) {
      tile[py * 4 + (px >> 1)] = ((pixel(px, py) & 0xf) << 4) | (pixel(px + 1, py) & 0xf)
    }
  }
}

// --- palette encoders ------------------------------------------------------

/** Master System CRAM: 1 byte per colour, %00BBGGRR (2 bits per channel). */
function buildPalSMS(r: TileQuantResult): Uint8Array {
  const out = new Uint8Array(r.palettes.length * 16)
  let o = 0
  for (const pal of r.palettes) {
    for (let i = 0; i < 16; i++) {
      const c = i < pal.length ? pal[i] : 0
      out[o++] = ((bOf(c) / 85) << 4) | ((gOf(c) / 85) << 2) | (rOf(c) / 85)
    }
  }
  return out
}

/** Mega Drive CRAM: 2 bytes per colour (big-endian), 0000 BBB0 GGG0 RRR0. */
function buildPalMD(r: TileQuantResult): Uint8Array {
  const out = new Uint8Array(r.palettes.length * 16 * 2)
  const q3 = (v: number) => Math.round((v / 255) * 7)
  let o = 0
  for (const pal of r.palettes) {
    for (let i = 0; i < 16; i++) {
      const c = i < pal.length ? pal[i] : 0
      const w = (q3(bOf(c)) << 9) | (q3(gOf(c)) << 5) | (q3(rOf(c)) << 1)
      out[o++] = (w >> 8) & 0xff
      out[o++] = w & 0xff
    }
  }
  return out
}

// --- tilemap encoders ------------------------------------------------------

/** Master System name table: 2 bytes LE, bit11 = palette bank. */
function buildMapSMS(tileIndex: Uint16Array, tilePalette: Uint8Array): Uint8Array {
  const out = new Uint8Array(tileIndex.length * 2)
  for (let i = 0; i < tileIndex.length; i++) {
    const entry = (tileIndex[i] & 0x1ff) | ((tilePalette[i] & 1) << 11)
    out[i * 2] = entry & 0xff
    out[i * 2 + 1] = (entry >> 8) & 0xff
  }
  return out
}

/** Mega Drive name table: 2 bytes BE, bits 13-14 = palette. */
function buildMapMD(tileIndex: Uint16Array, tilePalette: Uint8Array): Uint8Array {
  const out = new Uint8Array(tileIndex.length * 2)
  for (let i = 0; i < tileIndex.length; i++) {
    const entry = (tileIndex[i] & 0x7ff) | ((tilePalette[i] & 3) << 13)
    out[i * 2] = (entry >> 8) & 0xff
    out[i * 2 + 1] = entry & 0xff
  }
  return out
}

// --- shared device factory -------------------------------------------------

interface SegaConfig {
  id: string
  name: string
  snap: (c: number) => number
  paletteCount: number
  maxPalettes: number
  defaultW: number
  defaultH: number
  maxW: number
  maxH: number
  /** small master palette for the pixel-edit picker; omit when too large (MD) */
  palette?: number[]
  fullscreen: Record<string, number>
  fullscreenPal?: Record<string, number>
  encode: (pixel: (px: number, py: number) => number, tile: Uint8Array) => void
  buildPal: (r: TileQuantResult) => Uint8Array
  buildMap: (idx: Uint16Array, pal: Uint8Array) => Uint8Array
}

function makeSegaDevice(cfg: SegaConfig): Device {
  const defaults: Record<string, number> = {
    widthCells: cfg.defaultW,
    heightCells: cfg.defaultH,
    paletteCount: cfg.paletteCount,
  }
  const options: Control[] = [
    { key: 'paletteCount', label: 'common.paletteCount', hint: 'common.paletteCount.hint', type: 'slider', min: 1, max: cfg.maxPalettes, step: 1 },
    { key: 'widthCells', label: 'common.widthCells', hint: 'common.widthCells.hint', type: 'slider', min: 1, max: cfg.maxW, step: 1 },
    { key: 'heightCells', label: 'common.heightCells', hint: 'common.heightCells.hint', type: 'slider', min: 1, max: cfg.maxH, step: 1 },
  ]
  const exportFormats: ExportFormat[] = [
    { id: 'png', label: 'fmt.png', ext: 'png', mime: 'image/png', binary: true },
    { id: 'pal', label: 'sega.fmt.pal', ext: 'pal', mime: 'application/octet-stream', binary: true },
    { id: 'tiles', label: 'sega.fmt.tiles', ext: 'bin', mime: 'application/octet-stream', binary: true },
    { id: 'map', label: 'sega.fmt.map', ext: 'map', mime: 'application/octet-stream', binary: true },
  ]

  return {
    id: cfg.id,
    name: cfg.name,
    options,
    defaults,
    exportFormats,
    palette: cfg.palette,
    fullscreen: cfg.fullscreen,
    fullscreenPal: cfg.fullscreenPal,
    resolution(opts) {
      const o = { ...defaults, ...opts }
      return { width: o.widthCells * 8, height: o.heightCells * 8 }
    },
    cell() {
      return { w: 8, h: 8, colors: 16 } // 16-colour palette per 8x8 tile
    },
    estimate(r, g, b) {
      const c = cfg.snap(floatToRgb(r, g, b))
      return [rOf(c) / 255, gOf(c) / 255, bOf(c) / 255]
    },
    convert(img, opts): DeviceConversion {
      const o = { ...defaults, ...opts }
      const W = img.width, H = img.height
      const snapped = new Int32Array(W * H)
      for (let i = 0; i < W * H; i++) {
        snapped[i] = cfg.snap(floatToRgb(img.data[i * 3], img.data[i * 3 + 1], img.data[i * 3 + 2]))
      }
      const r = quantizeTiles(snapped, W, H, 16, o.paletteCount, cfg.snap)

      return {
        width: W,
        height: H,
        preview: r.preview,
        exportData(formatId) {
          switch (formatId) {
            case 'pal':
              return cfg.buildPal(r)
            case 'tiles':
              return buildTiles(r, 32, cfg.encode).tiles
            case 'map': {
              const t = buildTiles(r, 32, cfg.encode)
              return cfg.buildMap(t.tileIndex, t.tilePalette)
            }
            default:
              return r.preview as unknown as Uint8Array
          }
        },
      }
    },
  }
}

export const masterSystemDevice = makeSegaDevice({
  id: 'sms',
  name: 'Sega Master System',
  snap: snapRGB222,
  palette: SMS_PALETTE,
  paletteCount: 2,
  maxPalettes: 2,
  defaultW: 32,
  defaultH: 24,
  maxW: 32,
  maxH: 32,
  fullscreen: { widthCells: 32, heightCells: 24 }, // 256x192 (both regions)
  fullscreenPal: { widthCells: 32, heightCells: 30 }, // 256x240 — PAL-only tall mode
  encode: encodePlanar,
  buildPal: buildPalSMS,
  buildMap: buildMapSMS,
})

export const megaDriveDevice = makeSegaDevice({
  id: 'md',
  name: 'Sega Mega Drive / Genesis',
  snap: snapRGB333,
  palette: MD_PALETTE,
  paletteCount: 4,
  maxPalettes: 4,
  defaultW: 40,
  defaultH: 28,
  maxW: 40,
  maxH: 30,
  fullscreen: { widthCells: 40, heightCells: 28 }, // NTSC 320x224
  fullscreenPal: { widthCells: 40, heightCells: 30 }, // PAL 320x240
  encode: encodePacked,
  buildPal: buildPalMD,
  buildMap: buildMapMD,
})
