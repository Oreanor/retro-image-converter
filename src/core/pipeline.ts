import { getModifierDef } from './modifiers'
import { cloneFloat } from './image'
import type { Device, DeviceConversion, FloatImage, ModifierInstance, ProcessContext } from './types'

/**
 * Manual per-pixel edits, keyed `"x,y"` at the device's internal resolution,
 * value = packed 0xRRGGBB. Injected after the modifier stack but before the
 * device quantizes, so each platform still enforces its own cell constraints
 * (attribute clash etc.) on the painted pixels.
 */
export type PixelEdits = Record<string, number>

/**
 * Apply the modifier stack to a base float image and quantize with the device.
 * `base` is left untouched (a working copy is made).
 */
export function runPipeline(
  base: FloatImage,
  modifiers: ModifierInstance[],
  device: Device,
  opts: Record<string, number>,
  edits?: PixelEdits,
): DeviceConversion {
  const work = cloneFloat(base)
  const ctx: ProcessContext = {
    estimate: (r, g, b) => device.estimate(r, g, b),
  }
  for (const inst of modifiers) {
    if (!inst.enabled) continue
    const def = getModifierDef(inst.type)
    if (!def) continue
    const params = { ...def.defaults, ...inst.params }
    def.process(work, params, inst.ch, ctx)
  }
  if (edits) applyEdits(work, edits)
  return device.convert(work, opts)
}

function applyEdits(img: FloatImage, edits: PixelEdits): void {
  for (const key in edits) {
    const comma = key.indexOf(',')
    const x = +key.slice(0, comma)
    const y = +key.slice(comma + 1)
    if (x < 0 || y < 0 || x >= img.width || y >= img.height) continue
    const rgb = edits[key]
    const i = (y * img.width + x) * 3
    img.data[i] = ((rgb >> 16) & 0xff) / 255
    img.data[i + 1] = ((rgb >> 8) & 0xff) / 255
    img.data[i + 2] = (rgb & 0xff) / 255
  }
}
