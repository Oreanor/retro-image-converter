// Small UI helpers for the preview: zoom mapping, hex colours, tool predicates.

import type { ShapeKind } from '../../core/shapes'
import type { Tool } from '../../store'

// Zoom slider is exponential: position -1..1 maps to 1/8 .. 8, centre (0) = 1x.
export const ZOOM_BASE = 8
export const zoomOf = (pos: number) => Math.pow(ZOOM_BASE, pos)
export const DEFAULT_ZOOM_POS = Math.log(3) / Math.log(ZOOM_BASE) // ~3x to start

export const toHex = (rgb: number) => '#' + (rgb & 0xffffff).toString(16).padStart(6, '0')
export const fromHex = (hex: string) => parseInt(hex.slice(1), 16)

export const fmtZoom = (z: number) =>
  (z >= 1 ? z.toFixed(z % 1 === 0 ? 0 : 1) : `1/${Math.round(1 / z)}`) + '×'

export const isShapeTool = (t: Tool): t is ShapeKind =>
  t === 'line' || t === 'rect' || t === 'ellipse'
