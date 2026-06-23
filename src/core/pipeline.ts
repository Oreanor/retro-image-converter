import { getModifierDef } from './modifiers'
import { cloneFloat } from './image'
import type { Device, DeviceConversion, FloatImage, ModifierInstance, ProcessContext } from './types'

/**
 * Apply the modifier stack to a base float image and quantize with the device.
 * `base` is left untouched (a working copy is made).
 */
export function runPipeline(
  base: FloatImage,
  modifiers: ModifierInstance[],
  device: Device,
  opts: Record<string, number>,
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
  return device.convert(work, opts)
}
