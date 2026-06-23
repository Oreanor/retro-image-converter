// Modifier definitions. Each operates on FloatImage.data ([R,G,B] floats, 0..1)
// in place, in stack order, before the device quantizes the result.
//
// Adjustment + dither set ported in spirit from img2spec.

import { clamp01 } from '../color'
import type { ChannelMask, FloatImage, ModifierDef, ProcessContext } from '../types'

// helper: run a per-channel scalar op honoring the channel mask
function perChannel(
  img: FloatImage,
  ch: ChannelMask,
  fn: (v: number, channel: 0 | 1 | 2) => number,
) {
  const d = img.data
  const en = [ch.r, ch.g, ch.b]
  for (let i = 0; i < d.length; i += 3) {
    if (en[0]) d[i] = fn(d[i], 0)
    if (en[1]) d[i + 1] = fn(d[i + 1], 1)
    if (en[2]) d[i + 2] = fn(d[i + 2], 2)
  }
}

const brightnessContrast: ModifierDef = {
  type: 'brightnessContrast',
  name: 'mod.brightnessContrast',
  hint: 'mod.brightnessContrast.hint',
  channels: true,
  defaults: { brightness: 0, contrast: 1 },
  controls: [
    { key: 'brightness', label: 'mod.bc.brightness', type: 'slider', min: -1, max: 1, step: 0.01 },
    { key: 'contrast', label: 'mod.bc.contrast', type: 'slider', min: 0, max: 3, step: 0.01 },
  ],
  process(img, p, ch) {
    perChannel(img, ch, (v) => (v - 0.5) * p.contrast + 0.5 + p.brightness)
  },
}

const gamma: ModifierDef = {
  type: 'gamma',
  name: 'mod.gamma',
  hint: 'mod.gamma.hint',
  channels: true,
  defaults: { gamma: 1 },
  controls: [{ key: 'gamma', label: 'mod.gamma.gamma', type: 'slider', min: 0.1, max: 3, step: 0.01 }],
  process(img, p, ch) {
    const g = p.gamma <= 0 ? 0.0001 : p.gamma
    perChannel(img, ch, (v) => Math.pow(v < 0 ? 0 : v, g))
  },
}

const levels: ModifierDef = {
  type: 'levels',
  name: 'mod.levels',
  hint: 'mod.levels.hint',
  channels: true,
  defaults: { inLow: 0, inHigh: 1 },
  controls: [
    { key: 'inLow', label: 'mod.levels.inLow', type: 'slider', min: 0, max: 1, step: 0.01 },
    { key: 'inHigh', label: 'mod.levels.inHigh', type: 'slider', min: 0, max: 1, step: 0.01 },
  ],
  process(img, p, ch) {
    const range = p.inHigh - p.inLow
    const inv = Math.abs(range) < 1e-4 ? 0 : 1 / range
    perChannel(img, ch, (v) => (v - p.inLow) * inv)
  },
}

const rgbGain: ModifierDef = {
  type: 'rgbGain',
  name: 'mod.rgbGain',
  hint: 'mod.rgbGain.hint',
  channels: true,
  defaults: { gain: 1, offset: 0 },
  controls: [
    { key: 'gain', label: 'mod.rgb.gain', type: 'slider', min: 0, max: 2, step: 0.01 },
    { key: 'offset', label: 'mod.rgb.offset', type: 'slider', min: -1, max: 1, step: 0.01 },
  ],
  process(img, p, ch) {
    perChannel(img, ch, (v) => v * p.gain + p.offset)
  },
}

function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const d = max - min
  let h = 0
  if (d !== 0) {
    if (max === r) h = ((g - b) / d) % 6
    else if (max === g) h = (b - r) / d + 2
    else h = (r - g) / d + 4
    h *= 60
    if (h < 0) h += 360
  }
  const s = max === 0 ? 0 : d / max
  return [h, s, max]
}

function hsvToRgb(h: number, s: number, v: number): [number, number, number] {
  h = ((h % 360) + 360) % 360
  const c = v * s
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
  const m = v - c
  let r = 0, g = 0, b = 0
  if (h < 60) { r = c; g = x } else if (h < 120) { r = x; g = c }
  else if (h < 180) { g = c; b = x } else if (h < 240) { g = x; b = c }
  else if (h < 300) { r = x; b = c } else { r = c; b = x }
  return [r + m, g + m, b + m]
}

const hsv: ModifierDef = {
  type: 'hsv',
  name: 'mod.hsv',
  hint: 'mod.hsv.hint',
  channels: false,
  defaults: { hue: 0, sat: 1, val: 1 },
  controls: [
    { key: 'hue', label: 'mod.hsv.hue', type: 'slider', min: -180, max: 180, step: 1 },
    { key: 'sat', label: 'mod.hsv.sat', type: 'slider', min: 0, max: 2, step: 0.01 },
    { key: 'val', label: 'mod.hsv.val', type: 'slider', min: 0, max: 2, step: 0.01 },
  ],
  process(img, p) {
    const d = img.data
    for (let i = 0; i < d.length; i += 3) {
      const [h, s, v] = rgbToHsv(clamp01(d[i]), clamp01(d[i + 1]), clamp01(d[i + 2]))
      const [r, g, b] = hsvToRgb(h + p.hue, s * p.sat, v * p.val)
      d[i] = r; d[i + 1] = g; d[i + 2] = b
    }
  },
}

const blur: ModifierDef = {
  type: 'blur',
  name: 'mod.blur',
  hint: 'mod.blur.hint',
  channels: true,
  defaults: { strength: 0.5, radius: 1 },
  controls: [
    { key: 'strength', label: 'mod.blur.strength', type: 'slider', min: 0, max: 1, step: 0.01 },
    { key: 'radius', label: 'mod.blur.radius', type: 'slider', min: 1, max: 4, step: 1 },
  ],
  process(img, p, ch) {
    if (p.strength <= 0) return
    const { width: W, height: H, data } = img
    const r = Math.max(1, Math.round(p.radius))
    const src = data.slice()
    const en = [ch.r, ch.g, ch.b]
    const w = 2 * r + 1
    const div = w * w
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const o = (y * W + x) * 3
        for (let c = 0; c < 3; c++) {
          if (!en[c]) continue
          let sum = 0
          for (let dy = -r; dy <= r; dy++) {
            const yy = Math.min(H - 1, Math.max(0, y + dy))
            for (let dx = -r; dx <= r; dx++) {
              const xx = Math.min(W - 1, Math.max(0, x + dx))
              sum += src[(yy * W + xx) * 3 + c]
            }
          }
          const avg = sum / div
          data[o + c] = src[o + c] + (avg - src[o + c]) * p.strength
        }
      }
    }
  },
}

const noise: ModifierDef = {
  type: 'noise',
  name: 'mod.noise',
  hint: 'mod.noise.hint',
  channels: true,
  defaults: { amount: 0.1 },
  controls: [{ key: 'amount', label: 'mod.noise.amount', type: 'slider', min: 0, max: 1, step: 0.01 }],
  process(img, p, ch) {
    if (p.amount <= 0) return
    perChannel(img, ch, (v) => v + (Math.random() - 0.5) * 2 * p.amount)
  },
}

// --- ordered dither --------------------------------------------------------

const ORDERED_MATRICES: { size: number; div: number; m: number[] }[] = [
  { size: 2, div: 4, m: [1, 3, 4, 2] },
  { size: 3, div: 9, m: [8, 3, 4, 6, 1, 2, 7, 5, 9] },
  { size: 4, div: 16, m: [1, 9, 3, 11, 13, 5, 15, 7, 4, 12, 2, 10, 16, 8, 14, 6] },
  {
    size: 8,
    div: 63,
    m: [
      0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38,
      60, 28, 52, 20, 62, 30, 54, 22, 3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25,
      15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21,
    ],
  },
]

const orderedDither: ModifierDef = {
  type: 'orderedDither',
  name: 'mod.orderedDither',
  hint: 'mod.orderedDither.hint',
  channels: true,
  defaults: { strength: 1, matrix: 2, xOfs: 0, yOfs: 0 },
  controls: [
    { key: 'strength', label: 'mod.common.strength', type: 'slider', min: 0, max: 2, step: 0.01 },
    { key: 'matrix', label: 'mod.od.matrix', type: 'select', options: ['2x2', '3x3', '4x4', '8x8'] },
    { key: 'xOfs', label: 'mod.od.xOfs', type: 'slider', min: 0, max: 8, step: 1 },
    { key: 'yOfs', label: 'mod.od.yOfs', type: 'slider', min: 0, max: 8, step: 1 },
  ],
  process(img, p, ch) {
    const sel = ORDERED_MATRICES[Math.max(0, Math.min(3, p.matrix | 0))]
    const { width: W, height: H, data } = img
    const en = [ch.r, ch.g, ch.b]
    const xo = p.xOfs | 0
    const yo = p.yOfs | 0
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const t = sel.m[((y + yo) % sel.size) * sel.size + ((x + xo) % sel.size)] / sel.div - 0.5
        const o = (y * W + x) * 3
        for (let c = 0; c < 3; c++) {
          if (en[c]) data[o + c] += t * data[o + c] * p.strength
        }
      }
    }
  },
}

// --- error diffusion dither ------------------------------------------------

// matrices laid out over a 5-wide x 3-tall window, current pixel at col 2 row 0
const ED_MATRICES: { div: number; m: number[] }[] = [
  { div: 16, m: [0, 0, 0, 7, 0, 0, 3, 5, 1, 0, 0, 0, 0, 0, 0] }, // Floyd-Steinberg
  { div: 48, m: [0, 0, 0, 7, 5, 3, 5, 7, 5, 3, 1, 3, 5, 3, 1] }, // Jarvis-Judice-Ninke
  { div: 42, m: [0, 0, 0, 8, 4, 2, 4, 8, 4, 2, 1, 2, 4, 2, 1] }, // Stucki
  { div: 32, m: [0, 0, 0, 8, 4, 2, 4, 8, 4, 2, 0, 0, 0, 0, 0] }, // Burkes
  { div: 32, m: [0, 0, 0, 5, 3, 2, 4, 5, 4, 2, 0, 2, 3, 2, 0] }, // Sierra3
]

const errorDiffusion: ModifierDef = {
  type: 'errorDiffusion',
  name: 'mod.errorDiffusion',
  hint: 'mod.errorDiffusion.hint',
  channels: true,
  defaults: { strength: 1, model: 0, errorClamp: 1 },
  controls: [
    { key: 'strength', label: 'mod.common.strength', type: 'slider', min: 0, max: 2, step: 0.01 },
    {
      key: 'model',
      label: 'mod.ed.model',
      type: 'select',
      options: ['Floyd-Steinberg', 'Jarvis-Judice-Ninke', 'Stucki', 'Burkes', 'Sierra3'],
    },
    { key: 'errorClamp', label: 'mod.ed.errorClamp', type: 'slider', min: 0, max: 2, step: 0.01 },
  ],
  process(img, p, ch, ctx: ProcessContext) {
    const { width: W, height: H, data } = img
    const work = data.slice()
    const sel = ED_MATRICES[Math.max(0, Math.min(4, p.model | 0))]
    const clampErr = p.errorClamp
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const pos = (y * W + x) * 3
        const [er, eg, eb] = ctx.estimate(work[pos], work[pos + 1], work[pos + 2])
        let dr = work[pos] - er
        let dg = work[pos + 1] - eg
        let db = work[pos + 2] - eb
        if (Math.abs(dr) > clampErr) dr = dr > 0 ? clampErr : -clampErr
        if (Math.abs(dg) > clampErr) dg = dg > 0 ? clampErr : -clampErr
        if (Math.abs(db) > clampErr) db = db > 0 ? clampErr : -clampErr
        for (let wy = 0; wy < 3; wy++) {
          const yy = y + wy
          if (yy >= H) continue
          for (let wx = 0; wx < 5; wx++) {
            const xx = x + wx - 2
            if (xx < 0 || xx >= W) continue
            const m = sel.m[wy * 5 + wx] / sel.div
            if (m === 0) continue
            const q = (yy * W + xx) * 3
            work[q] += dr * m
            work[q + 1] += dg * m
            work[q + 2] += db * m
          }
        }
      }
    }
    const en = [ch.r, ch.g, ch.b]
    for (let i = 0; i < data.length; i += 3) {
      if (en[0]) data[i] += (work[i] - data[i]) * p.strength
      if (en[1]) data[i + 1] += (work[i + 1] - data[i + 1]) * p.strength
      if (en[2]) data[i + 2] += (work[i + 2] - data[i + 2]) * p.strength
    }
  },
}

export const MODIFIERS: ModifierDef[] = [
  brightnessContrast,
  levels,
  gamma,
  rgbGain,
  hsv,
  blur,
  noise,
  orderedDither,
  errorDiffusion,
]

export function getModifierDef(type: string): ModifierDef | undefined {
  return MODIFIERS.find((m) => m.type === type)
}
