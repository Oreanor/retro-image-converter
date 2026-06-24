import { useRef, useState } from 'react'
import type { EditBatch } from '../../core/paint'
import {
  anchorOf,
  captureRegion,
  floatingFromClip,
  rectFrom,
  type Clip,
  type Corner,
  type Floating,
  type Rect,
} from '../../core/selection'
import type { DeviceConversion } from '../../core/types'
import { bakeFloating, floatingToClip } from './render'

export const HANDLE_PX = 9

type Drag =
  | { mode: 'new' }
  | { mode: 'move'; offx: number; offy: number }
  | { mode: 'resize'; ax: number; ay: number }
  | null

interface Args {
  conversion: DeviceConversion | null
  applyEdits: (b: EditBatch) => void
  beginEdit: () => void
}

const inside = (r: Rect, x: number, y: number) =>
  x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h

function hitCorner(f: Floating, x: number, y: number, tol: number): Corner | null {
  const corners: [Corner, number, number][] = [
    ['tl', f.x, f.y],
    ['tr', f.x + f.w - 1, f.y],
    ['bl', f.x, f.y + f.h - 1],
    ['br', f.x + f.w - 1, f.y + f.h - 1],
  ]
  for (const [c, cx, cy] of corners) {
    if (Math.abs(x - cx) <= tol && Math.abs(y - cy) <= tol) return c
  }
  return null
}

/**
 * Floating rectangular selection: marquee, lift/move/resize, copy/paste and
 * commit. Coordinates are device-image pixels. The selected pixels live in a
 * floating block until committed, so nothing under them changes meanwhile.
 */
export function useSelection({ conversion, applyEdits, beginEdit }: Args) {
  const [selection, setSelection] = useState<Rect | null>(null)
  const [floating, setFloatingState] = useState<Floating | null>(null)
  const [hasClip, setHasClip] = useState(false)

  const fRef = useRef<Floating | null>(null)
  const selRef = useRef<Rect | null>(null)
  const clip = useRef<Clip | null>(null)
  const drag = useRef<Drag>(null)
  const start = useRef({ x: 0, y: 0 })

  const setFloating = (f: Floating | null) => {
    fRef.current = f
    setFloatingState(f)
  }
  const setSel = (r: Rect | null) => {
    selRef.current = r
    setSelection(r)
  }

  const dims = () => {
    const w = conversion?.width ?? 0
    const h = conversion?.height ?? 0
    return [w, h] as const
  }

  // release a pasted bitmap's GPU memory once the block is gone for good
  const dispose = (f: Floating | null) => {
    if (f?.src instanceof ImageBitmap) f.src.close()
  }

  const commit = () => {
    const f = fRef.current
    if (!f || !conversion) {
      setFloating(null)
      return
    }
    const [w, h] = dims()
    beginEdit()
    applyEdits(bakeFloating(f, w, h))
    dispose(f)
    setFloating(null)
  }

  const begin = (px: number, py: number, tolPx: number) => {
    if (!conversion) return
    const f = fRef.current
    if (f) {
      const corner = hitCorner(f, px, py, tolPx)
      if (corner) {
        const a = anchorOf(f, corner)
        drag.current = { mode: 'resize', ax: a.x, ay: a.y }
        return
      }
      if (inside(f, px, py)) {
        drag.current = { mode: 'move', offx: px - f.x, offy: py - f.y }
        return
      }
      commit() // clicked away — bake it and fall through to a new marquee
    }
    const sel = selRef.current
    if (sel && inside(sel, px, py)) {
      // lift the selected region into a floating block and start moving it
      const lifted = floatingFromClip(captureRegion(conversion.preview, conversion.width, sel), sel.x, sel.y)
      setFloating(lifted)
      setSel(null)
      drag.current = { mode: 'move', offx: px - lifted.x, offy: py - lifted.y }
      return
    }
    setFloating(null)
    start.current = { x: px, y: py }
    drag.current = { mode: 'new' }
    setSel({ x: px, y: py, w: 1, h: 1 })
  }

  const dragTo = (px: number, py: number) => {
    const d = drag.current
    if (!d || !conversion) return
    const [w, h] = dims()
    if (d.mode === 'new') {
      setSel(rectFrom(start.current.x, start.current.y, px, py, w, h))
    } else if (d.mode === 'move') {
      const f = fRef.current!
      setFloating({ ...f, x: px - d.offx, y: py - d.offy })
    } else {
      const f = fRef.current!
      setFloating({ ...f, ...rectFrom(d.ax, d.ay, px, py, w, h) })
    }
  }

  const end = () => {
    const d = drag.current
    drag.current = null
    if (d?.mode === 'new') {
      const s = selRef.current
      if (s && s.w <= 1 && s.h <= 1) setSel(null) // a click, not a drag
    }
  }

  const copy = () => {
    if (!conversion) return
    const f = fRef.current
    if (f) clip.current = floatingToClip(f)
    else if (selRef.current) clip.current = captureRegion(conversion.preview, conversion.width, selRef.current)
    else return
    setHasClip(true)
  }

  /** drop a clip onto the canvas as a centred floating block (commits any current one) */
  const pasteClip = (c: Clip) => {
    if (!conversion) return
    commit()
    const x = Math.max(0, Math.floor((conversion.width - c.sw) / 2))
    const y = Math.max(0, Math.floor((conversion.height - c.sh) / 2))
    setFloating(floatingFromClip({ ...c, data: c.data.slice() }, x, y))
    setSel(null)
  }

  const paste = () => {
    if (clip.current) pasteClip(clip.current)
  }

  /** drop an original bitmap as a floating block (kept full-res for crisp resize) */
  const pasteSource = (src: CanvasImageSource, sw: number, sh: number, w: number, h: number) => {
    if (!conversion) return
    commit()
    const x = Math.max(0, Math.floor((conversion.width - w) / 2))
    const y = Math.max(0, Math.floor((conversion.height - h) / 2))
    setFloating({ x, y, w, h, sw, sh, src })
    setSel(null)
  }

  const cancel = () => {
    if (fRef.current) {
      dispose(fRef.current)
      setFloating(null)
    } else setSel(null)
  }

  /** Draw the floating block onto the result canvas (called from the draw effect). */
  const drawFloating = (ctx: CanvasRenderingContext2D) => {
    const f = fRef.current
    if (!f) return
    if (f.src) {
      // pasted image: resample smoothly from the original at any size
      ctx.imageSmoothingEnabled = true
      ctx.drawImage(f.src, 0, 0, f.sw, f.sh, f.x, f.y, f.w, f.h)
      return
    }
    // lifted pixel block: keep it crisp (nearest)
    const src = document.createElement('canvas')
    src.width = f.sw
    src.height = f.sh
    const sctx = src.getContext('2d')!
    const sd = sctx.createImageData(f.sw, f.sh)
    for (let i = 0; i < f.data!.length; i++) {
      const c = f.data![i]
      sd.data[i * 4] = (c >> 16) & 0xff
      sd.data[i * 4 + 1] = (c >> 8) & 0xff
      sd.data[i * 4 + 2] = c & 0xff
      sd.data[i * 4 + 3] = 255
    }
    sctx.putImageData(sd, 0, 0)
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(src, 0, 0, f.sw, f.sh, f.x, f.y, f.w, f.h)
  }

  return {
    selection,
    floating,
    hasClip,
    begin,
    dragTo,
    end,
    copy,
    paste,
    pasteClip,
    pasteSource,
    commit,
    cancel,
    drawFloating,
  }
}
