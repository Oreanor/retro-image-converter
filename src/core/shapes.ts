// Pure pixel-shape rasterisers (no DOM). Each plots onto a callback so the
// caller decides what to do with the pixels (bounds-check, collect, draw).

export type ShapeKind = 'line' | 'rect' | 'ellipse'
export type StrokeStyle = 'solid' | 'dash' | 'dot'

type Plot = (x: number, y: number) => void

/** Bresenham line. */
export function plotLine(x0: number, y0: number, x1: number, y1: number, push: Plot) {
  const dx = Math.abs(x1 - x0)
  const dy = -Math.abs(y1 - y0)
  const sx = x0 < x1 ? 1 : -1
  const sy = y0 < y1 ? 1 : -1
  let err = dx + dy
  for (;;) {
    push(x0, y0)
    if (x0 === x1 && y0 === y1) break
    const e2 = 2 * err
    if (e2 >= dy) {
      err += dy
      x0 += sx
    }
    if (e2 <= dx) {
      err += dx
      y0 += sy
    }
  }
}

function plotRect(x0: number, y0: number, x1: number, y1: number, push: Plot) {
  const xa = Math.min(x0, x1)
  const xb = Math.max(x0, x1)
  const ya = Math.min(y0, y1)
  const yb = Math.max(y0, y1)
  for (let x = xa; x <= xb; x++) {
    push(x, ya)
    push(x, yb)
  }
  for (let y = ya; y <= yb; y++) {
    push(xa, y)
    push(xb, y)
  }
}

function plotEllipse(x0: number, y0: number, x1: number, y1: number, push: Plot) {
  const xa = Math.min(x0, x1)
  const xb = Math.max(x0, x1)
  const ya = Math.min(y0, y1)
  const yb = Math.max(y0, y1)
  const cx = (xa + xb) / 2
  const cy = (ya + yb) / 2
  const rx = (xb - xa) / 2
  const ry = (yb - ya) / 2
  if (rx < 0.5 || ry < 0.5) {
    plotLine(xa, ya, xb, yb, push)
    return
  }
  // scan both axes so the 1px outline stays connected for any aspect ratio
  for (let x = xa; x <= xb; x++) {
    const t = 1 - ((x - cx) * (x - cx)) / (rx * rx)
    if (t < 0) continue
    const d = ry * Math.sqrt(t)
    push(x, Math.round(cy - d))
    push(x, Math.round(cy + d))
  }
  for (let y = ya; y <= yb; y++) {
    const t = 1 - ((y - cy) * (y - cy)) / (ry * ry)
    if (t < 0) continue
    const d = rx * Math.sqrt(t)
    push(Math.round(cx - d), y)
    push(Math.round(cx + d), y)
  }
}

/** Rasterise a shape outline into a set of in-bounds `"x,y"` pixel keys. */
export function shapeKeys(
  kind: ShapeKind,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  width: number,
  height: number,
): Set<string> {
  const out = new Set<string>()
  const push: Plot = (x, y) => {
    if (x >= 0 && y >= 0 && x < width && y < height) out.add(`${x},${y}`)
  }
  if (kind === 'line') plotLine(x0, y0, x1, y1, push)
  else if (kind === 'rect') plotRect(x0, y0, x1, y1, push)
  else plotEllipse(x0, y0, x1, y1, push)
  return out
}

/** Ordered 1px outline path of a shape (for dash/dot patterning). */
function outlinePath(
  kind: ShapeKind,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): [number, number][] {
  const pts: [number, number][] = []
  if (kind === 'line') {
    plotLine(x0, y0, x1, y1, (x, y) => pts.push([x, y]))
    return pts
  }
  const xa = Math.min(x0, x1)
  const xb = Math.max(x0, x1)
  const ya = Math.min(y0, y1)
  const yb = Math.max(y0, y1)
  if (kind === 'rect') {
    for (let x = xa; x <= xb; x++) pts.push([x, ya])
    for (let y = ya + 1; y <= yb; y++) pts.push([xb, y])
    for (let x = xb - 1; x >= xa; x--) pts.push([x, yb])
    for (let y = yb - 1; y > ya; y--) pts.push([xa, y])
    return pts
  }
  const cx = (xa + xb) / 2
  const cy = (ya + yb) / 2
  const rx = (xb - xa) / 2
  const ry = (yb - ya) / 2
  if (rx < 0.5 || ry < 0.5) {
    plotLine(xa, ya, xb, yb, (x, y) => pts.push([x, y]))
    return pts
  }
  const steps = Math.max(8, Math.ceil(2 * Math.PI * Math.max(rx, ry)))
  let last = ''
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * 2 * Math.PI
    const x = Math.round(cx + rx * Math.cos(a))
    const y = Math.round(cy + ry * Math.sin(a))
    const k = `${x},${y}`
    if (k !== last) {
      pts.push([x, y])
      last = k
    }
  }
  return pts
}

/** Shape outline keys honouring a line style (solid keeps exact rasterisation). */
export function strokedShapeKeys(
  kind: ShapeKind,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  width: number,
  height: number,
  style: StrokeStyle,
): Set<string> {
  if (style === 'solid') return shapeKeys(kind, x0, y0, x1, y1, width, height)
  const out = new Set<string>()
  const [on, off] = style === 'dot' ? [1, 2] : [3, 2]
  const period = on + off
  outlinePath(kind, x0, y0, x1, y1).forEach(([x, y], i) => {
    if (i % period < on && x >= 0 && y >= 0 && x < width && y < height) out.add(`${x},${y}`)
  })
  return out
}

/** Rasterise a filled shape interior (line has none — returns its outline). */
export function filledShapeKeys(
  kind: ShapeKind,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  width: number,
  height: number,
): Set<string> {
  if (kind === 'line') return shapeKeys(kind, x0, y0, x1, y1, width, height)
  const out = new Set<string>()
  const push: Plot = (x, y) => {
    if (x >= 0 && y >= 0 && x < width && y < height) out.add(`${x},${y}`)
  }
  const xa = Math.min(x0, x1)
  const xb = Math.max(x0, x1)
  const ya = Math.min(y0, y1)
  const yb = Math.max(y0, y1)
  if (kind === 'rect') {
    for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) push(x, y)
    return out
  }
  // ellipse
  const cx = (xa + xb) / 2
  const cy = (ya + yb) / 2
  const rx = (xb - xa) / 2
  const ry = (yb - ya) / 2
  if (rx < 0.5 || ry < 0.5) return shapeKeys('line', xa, ya, xb, yb, width, height)
  for (let y = ya; y <= yb; y++) {
    for (let x = xa; x <= xb; x++) {
      const nx = (x - cx) / rx
      const ny = (y - cy) / ry
      if (nx * nx + ny * ny <= 1) push(x, y)
    }
  }
  return out
}
