// Shared types for the conversion pipeline.
//
// The pipeline is: source image -> scaled float RGB buffer -> stack of
// modifiers (mutating the float buffer) -> a Device that quantizes the result
// into a target platform's constraints (palette + attribute clash, etc).

/** Working image: RGB stored as floats, nominally 0..1 but may exceed during processing. */
export interface FloatImage {
  width: number
  height: number
  /** length = width * height * 3, channel order [R, G, B] */
  data: Float32Array
}

export interface ChannelMask {
  r: boolean
  g: boolean
  b: boolean
}

/** Context passed to modifiers; lets dithering snap to the target palette. */
export interface ProcessContext {
  /** quantize a float RGB triple to the nearest color the device can show */
  estimate: (r: number, g: number, b: number) => [number, number, number]
}

// ---------------------------------------------------------------------------
// Modifiers
// ---------------------------------------------------------------------------

export type ControlType = 'slider' | 'select'

export interface Control {
  key: string
  label: string
  type: ControlType
  min?: number
  max?: number
  step?: number
  /** option labels for a 'select' control; value stored is the option index */
  options?: string[]
  /** translation key for a hover hint */
  hint?: string
}

/** A modifier definition (behaviour + UI metadata), keyed by `type`. */
export interface ModifierDef {
  type: string
  name: string
  /** translation key for a hover hint */
  hint?: string
  /** default parameter values */
  defaults: Record<string, number>
  controls: Control[]
  /** whether to expose per-channel R/G/B enable toggles */
  channels: boolean
  /** mutate `img.data` in place */
  process: (
    img: FloatImage,
    params: Record<string, number>,
    ch: ChannelMask,
    ctx: ProcessContext,
  ) => void
}

/** A serializable modifier instance living in app state. */
export interface ModifierInstance {
  id: string
  type: string
  enabled: boolean
  ch: ChannelMask
  params: Record<string, number>
}

// ---------------------------------------------------------------------------
// Devices (target platforms)
// ---------------------------------------------------------------------------

export interface ExportFormat {
  id: string
  label: string
  /** file extension without dot */
  ext: string
  mime: string
  binary: boolean
}

export interface DeviceConversion {
  width: number
  height: number
  /** RGBA preview, length = width * height * 4 */
  preview: Uint8ClampedArray
  /** produce export payload for a given format id */
  exportData: (formatId: string, baseName: string) => Uint8Array | string
}

export interface Device {
  id: string
  name: string
  options: Control[]
  defaults: Record<string, number>
  exportFormats: ExportFormat[]
  /** option values that yield the platform's native full-screen resolution (NTSC/base) */
  fullscreen: Record<string, number>
  /** PAL full-screen variant; present only for platforms with a region difference */
  fullscreenPal?: Record<string, number>
  /** fixed master palette as packed 0xRRGGBB ints, for the manual pixel-edit
   *  picker; omitted for devices whose palette is too large to enumerate */
  palette?: number[]
  /** internal working resolution given current options */
  resolution: (opts: Record<string, number>) => { width: number; height: number }
  /** the colour-constraint cell (знакоместо): `w`×`h` pixels sharing a budget of
   *  `colors` distinct colours. A manual edit adds the paint colour as a new slot
   *  if the cell has room, otherwise recolours an existing slot across the block.
   *  Omit for devices with no per-cell limit. */
  cell?: (opts: Record<string, number>) => { w: number; h: number; colors: number }
  /** quantize a float RGB triple to the nearest displayable color (for dithering) */
  estimate: (r: number, g: number, b: number) => [number, number, number]
  /** quantize a processed float image into the device's constraints */
  convert: (img: FloatImage, opts: Record<string, number>) => DeviceConversion
}
