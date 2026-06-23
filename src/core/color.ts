// Small color helpers. Colors as packed 0xRRGGBB ints unless noted.

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v
}

export function clamp255(v: number): number {
  v = Math.round(v)
  return v < 0 ? 0 : v > 255 ? 255 : v
}

/** Pack float RGB (0..1) into 0xRRGGBB, clamping. */
export function floatToRgb(r: number, g: number, b: number): number {
  return (clamp255(r * 255) << 16) | (clamp255(g * 255) << 8) | clamp255(b * 255)
}

export const rOf = (c: number) => (c >> 16) & 0xff
export const gOf = (c: number) => (c >> 8) & 0xff
export const bOf = (c: number) => c & 0xff

/** Squared euclidean distance between two packed RGB colors. */
export function rgbDist2(a: number, b: number): number {
  const dr = rOf(a) - rOf(b)
  const dg = gOf(a) - gOf(b)
  const db = bOf(a) - bOf(b)
  return dr * dr + dg * dg + db * db
}

/**
 * Perceptual-ish luminance used for the pivot/brightness logic, matching the
 * weighting used by img2spec (b*1 + r*3 + g*5), kept for visual parity.
 */
export function brightnessOf(c: number): number {
  return bOf(c) * 1 + rOf(c) * 3 + gOf(c) * 5
}
