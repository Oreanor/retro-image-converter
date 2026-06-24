// Rectangular marquee selection + floating (movable/resizable) pixel block.
// All coordinates are device-image pixels. A floating block holds its own source
// pixels so moving/resizing never touches the underlying image until committed.

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

/**
 * A block placed at x,y, scaled to w×h from an sw×sh source. The source is
 * either packed pixels (`data`, from an internal lift — sampled nearest to stay
 * crisp) or an original bitmap (`src`, from a pasted image — resampled smoothly
 * so resizing never degrades back from a shrunk copy).
 */
export interface Floating extends Rect {
  sw: number
  sh: number
  data?: Uint32Array // packed 0xRRGGBB, length sw*sh
  src?: CanvasImageSource
}

export interface Clip {
  sw: number
  sh: number
  data: Uint32Array
}

export type Corner = 'tl' | 'tr' | 'bl' | 'br'

/** Rectangle covering two inclusive pixel corners, clamped to the image. */
export function rectFrom(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  width: number,
  height: number,
): Rect {
  const xa = Math.max(0, Math.min(x0, x1))
  const ya = Math.max(0, Math.min(y0, y1))
  const xb = Math.min(width - 1, Math.max(x0, x1))
  const yb = Math.min(height - 1, Math.max(y0, y1))
  return { x: xa, y: ya, w: xb - xa + 1, h: yb - ya + 1 }
}

/** Copy a region of the preview into a packed-pixel clip. */
export function captureRegion(preview: Uint8ClampedArray, width: number, r: Rect): Clip {
  const data = new Uint32Array(r.w * r.h)
  for (let j = 0; j < r.h; j++) {
    for (let i = 0; i < r.w; i++) {
      const p = ((r.y + j) * width + (r.x + i)) * 4
      data[j * r.w + i] = (preview[p] << 16) | (preview[p + 1] << 8) | preview[p + 2]
    }
  }
  return { sw: r.w, sh: r.h, data }
}

export function floatingFromClip(clip: Clip, x: number, y: number): Floating {
  return { x, y, w: clip.sw, h: clip.sh, sw: clip.sw, sh: clip.sh, data: clip.data }
}

/** The opposite corner (the anchor) that stays fixed while resizing `corner`. */
export function anchorOf(f: Floating, corner: Corner): { x: number; y: number } {
  const left = corner === 'tr' || corner === 'br'
  const top = corner === 'bl' || corner === 'br'
  return { x: left ? f.x : f.x + f.w - 1, y: top ? f.y : f.y + f.h - 1 }
}
