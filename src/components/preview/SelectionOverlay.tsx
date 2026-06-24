import type { Rect } from '../../core/selection'

interface Props {
  rect: Rect | null
  /** show resize handles (only for a floating block, not a bare marquee) */
  handles: boolean
  zoom: number
}

const CORNERS = [
  ['tl', 0, 0],
  ['tr', 1, 0],
  ['bl', 0, 1],
  ['br', 1, 1],
] as const

/** Marquee / floating-selection chrome, drawn in image×zoom space (no events). */
export function SelectionOverlay({ rect, handles, zoom }: Props) {
  if (!rect) return null
  const style = {
    left: rect.x * zoom,
    top: rect.y * zoom,
    width: rect.w * zoom,
    height: rect.h * zoom,
  }
  return (
    <div className="sel-rect" style={style}>
      {handles &&
        CORNERS.map(([id, cx, cy]) => (
          <span
            key={id}
            className="sel-handle"
            style={{ left: `${cx * 100}%`, top: `${cy * 100}%` }}
          />
        ))}
    </div>
  )
}
