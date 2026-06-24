// Pure builders for manual pixel edits (no DOM). Each returns a batch of
// `"x,y" -> packed 0xRRGGBB` overrides to feed into the store / pipeline.

import { bOf, gOf, rOf } from './color'
import { filledShapeKeys, strokedShapeKeys, type ShapeKind, type StrokeStyle } from './shapes'

export type EditBatch = Record<string, number>

/** The colour-constraint cell (знакоместо): a `w`×`h` block with `colors` slots. */
export interface Cell {
  w: number
  h: number
  colors: number
}

/** Packed 0xRRGGBB of a preview pixel (RGBA buffer). */
export function colorAt(preview: Uint8ClampedArray, width: number, x: number, y: number): number {
  const i = (y * width + x) * 4
  return (preview[i] << 16) | (preview[i + 1] << 8) | preview[i + 2]
}

/**
 * Pencil edit: add the paint colour as a new slot if the знакоместо has room,
 * otherwise recolour the clicked colour's whole slot so the cell's colour count
 * stays within the device's per-cell limit.
 */
export function pencilEdit(
  preview: Uint8ClampedArray,
  width: number,
  height: number,
  cell: Cell,
  x: number,
  y: number,
  paintColor: number,
): EditBatch {
  const target = colorAt(preview, width, x, y)
  if (target === paintColor) return {}
  const x0 = Math.floor(x / cell.w) * cell.w
  const y0 = Math.floor(y / cell.h) * cell.h
  const xe = Math.min(x0 + cell.w, width)
  const ye = Math.min(y0 + cell.h, height)

  const colors = new Set<number>()
  for (let py = y0; py < ye; py++)
    for (let px = x0; px < xe; px++) colors.add(colorAt(preview, width, px, py))

  const batch: EditBatch = {}
  if (colors.has(paintColor) || colors.size < cell.colors) {
    batch[`${x},${y}`] = paintColor
  } else {
    for (let py = y0; py < ye; py++)
      for (let px = x0; px < xe; px++)
        if (colorAt(preview, width, px, py) === target) batch[`${px},${py}`] = paintColor
  }
  return batch
}

/** Flood fill the 4-connected region whose colour is within `tolerance`. */
export function floodFill(
  preview: Uint8ClampedArray,
  width: number,
  height: number,
  sx: number,
  sy: number,
  paintColor: number,
  tolerance: number,
): EditBatch {
  const start = colorAt(preview, width, sx, sy)
  if (start === paintColor) return {}
  const sr = rOf(start)
  const sg = gOf(start)
  const sb = bOf(start)
  const within = (c: number) =>
    Math.abs(rOf(c) - sr) <= tolerance &&
    Math.abs(gOf(c) - sg) <= tolerance &&
    Math.abs(bOf(c) - sb) <= tolerance

  const seen = new Uint8Array(width * height)
  const batch: EditBatch = {}
  const stack: number[] = [sx, sy]
  while (stack.length) {
    const y = stack.pop()!
    const x = stack.pop()!
    if (x < 0 || y < 0 || x >= width || y >= height) continue
    const idx = y * width + x
    if (seen[idx] || !within(colorAt(preview, width, x, y))) continue
    seen[idx] = 1
    batch[`${x},${y}`] = paintColor
    stack.push(x + 1, y, x - 1, y, x, y + 1, x, y - 1)
  }
  return batch
}

/**
 * Crisp (non-AA) shape: optional interior `fillColor` (null = outline only),
 * then the outline in `strokeColor` on top.
 */
export function crispShapeEdit(
  kind: ShapeKind,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  width: number,
  height: number,
  strokeColor: number,
  fillColor: number | null,
  style: StrokeStyle,
): EditBatch {
  const batch: EditBatch = {}
  if (fillColor !== null && kind !== 'line') {
    for (const k of filledShapeKeys(kind, x0, y0, x1, y1, width, height)) batch[k] = fillColor
  }
  for (const k of strokedShapeKeys(kind, x0, y0, x1, y1, width, height, style)) batch[k] = strokeColor
  return batch
}
