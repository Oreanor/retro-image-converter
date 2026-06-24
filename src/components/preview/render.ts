// Canvas-dependent rendering for shapes: a vector stroke used both for the live
// preview and (on an offscreen copy) for antialiased commits.

import type { EditBatch } from '../../core/paint'
import type { Clip, Floating } from '../../core/selection'
import type { ShapeKind, StrokeStyle } from '../../core/shapes'
import { toHex } from './util'

/**
 * Decode a clipboard image into the parts of a floating block: the original
 * bitmap (kept full-res so resizing stays crisp) plus the fit-to-canvas
 * placement size (aspect preserved, never upscaled).
 */
export async function imageToFloatingSource(
  blob: Blob,
  maxW: number,
  maxH: number,
): Promise<{ src: ImageBitmap; sw: number; sh: number; w: number; h: number }> {
  const bmp = await createImageBitmap(blob)
  const scale = Math.min(1, maxW / bmp.width, maxH / bmp.height)
  return {
    src: bmp,
    sw: bmp.width,
    sh: bmp.height,
    w: Math.max(1, Math.round(bmp.width * scale)),
    h: Math.max(1, Math.round(bmp.height * scale)),
  }
}

/** Render a floating block scaled to w×h into packed pixels (smooth for an
 *  image source, nearest for a lifted pixel block). */
function renderFloating(f: Floating, w: number, h: number): Uint32Array {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d')!
  if (f.src) {
    ctx.imageSmoothingEnabled = true
    ctx.drawImage(f.src, 0, 0, f.sw, f.sh, 0, 0, w, h)
  } else {
    const s = document.createElement('canvas')
    s.width = f.sw
    s.height = f.sh
    const sctx = s.getContext('2d')!
    const sd = sctx.createImageData(f.sw, f.sh)
    for (let i = 0; i < f.data!.length; i++) {
      const col = f.data![i]
      sd.data[i * 4] = (col >> 16) & 0xff
      sd.data[i * 4 + 1] = (col >> 8) & 0xff
      sd.data[i * 4 + 2] = col & 0xff
      sd.data[i * 4 + 3] = 255
    }
    sctx.putImageData(sd, 0, 0)
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(s, 0, 0, f.sw, f.sh, 0, 0, w, h)
  }
  const d = ctx.getImageData(0, 0, w, h).data
  const out = new Uint32Array(w * h)
  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    out[p] = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2]
  }
  return out
}

/** Bake a floating block into pixel edits at its placement (in-bounds only). */
export function bakeFloating(f: Floating, width: number, height: number): EditBatch {
  const data = renderFloating(f, f.w, f.h)
  const batch: EditBatch = {}
  for (let j = 0; j < f.h; j++) {
    const py = f.y + j
    if (py < 0 || py >= height) continue
    for (let i = 0; i < f.w; i++) {
      const px = f.x + i
      if (px < 0 || px >= width) continue
      batch[`${px},${py}`] = data[j * f.w + i]
    }
  }
  return batch
}

/** Capture a floating block as a clip (full source resolution). */
export function floatingToClip(f: Floating): Clip {
  if (f.data && !f.src) return { sw: f.sw, sh: f.sh, data: f.data }
  return { sw: f.sw, sh: f.sh, data: renderFloating(f, f.sw, f.sh) }
}

const DASH: Record<StrokeStyle, number[]> = { solid: [], dash: [3, 2], dot: [1, 2] }

/**
 * Draw an antialiased 1px shape onto a canvas context: optional `fillColor`
 * interior (null = outline only), then the `strokeColor` outline.
 */
export function drawShapeVector(
  ctx: CanvasRenderingContext2D,
  kind: ShapeKind,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  strokeColor: number,
  fillColor: number | null,
  style: StrokeStyle = 'solid',
) {
  ctx.lineWidth = 1
  ctx.lineJoin = 'round'
  ctx.lineCap = style === 'dot' ? 'round' : 'butt'
  ctx.setLineDash(DASH[style])
  ctx.beginPath()
  if (kind === 'line') {
    ctx.moveTo(x0 + 0.5, y0 + 0.5)
    ctx.lineTo(x1 + 0.5, y1 + 0.5)
  } else if (kind === 'rect') {
    ctx.rect(Math.min(x0, x1) + 0.5, Math.min(y0, y1) + 0.5, Math.abs(x1 - x0), Math.abs(y1 - y0))
  } else {
    const cx = (x0 + x1 + 1) / 2
    const cy = (y0 + y1 + 1) / 2
    const rx = Math.max(Math.abs(x1 - x0) / 2, 0.5)
    const ry = Math.max(Math.abs(y1 - y0) / 2, 0.5)
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2)
  }
  if (fillColor !== null && kind !== 'line') {
    ctx.fillStyle = toHex(fillColor)
    ctx.fill()
  }
  ctx.strokeStyle = toHex(strokeColor)
  ctx.stroke()
}

/**
 * Antialiased shape edit: render the stroke onto an offscreen copy of the
 * current image and diff it, so the blended edge pixels become edits (which the
 * device then quantises).
 */
export function aaShapeEdit(
  kind: ShapeKind,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  preview: Uint8ClampedArray,
  width: number,
  height: number,
  strokeColor: number,
  fillColor: number | null,
  style: StrokeStyle,
): EditBatch {
  const c = document.createElement('canvas')
  c.width = width
  c.height = height
  const ctx = c.getContext('2d')!
  const img = ctx.createImageData(width, height)
  img.data.set(preview)
  ctx.putImageData(img, 0, 0)
  drawShapeVector(ctx, kind, x0, y0, x1, y1, strokeColor, fillColor, style)
  const after = ctx.getImageData(0, 0, width, height).data
  const batch: EditBatch = {}
  for (let i = 0, p = 0; i < after.length; i += 4, p++) {
    if (
      after[i] !== preview[i] ||
      after[i + 1] !== preview[i + 1] ||
      after[i + 2] !== preview[i + 2]
    ) {
      batch[`${p % width},${(p / width) | 0}`] =
        (after[i] << 16) | (after[i + 1] << 8) | after[i + 2]
    }
  }
  return batch
}
