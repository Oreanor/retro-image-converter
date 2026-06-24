import { useEffect, useRef, useState } from 'react'
import { useT } from '../../i18n/useT'
import { getDevice } from '../../core/devices'
import { colorAt, crispShapeEdit, floodFill, pencilEdit } from '../../core/paint'
import { filledShapeKeys, strokedShapeKeys, type StrokeStyle } from '../../core/shapes'
import { useStore } from '../../store'
import type { DeviceConversion } from '../../core/types'
import { PreviewToolbar } from './PreviewToolbar'
import { SelectionOverlay } from './SelectionOverlay'
import { useSelection, HANDLE_PX } from './useSelection'
import { aaShapeEdit, drawShapeVector, imageToFloatingSource } from './render'
import { DEFAULT_ZOOM_POS, isShapeTool, toHex, zoomOf } from './util'

export function PreviewCanvas({ conversion }: { conversion: DeviceConversion | null }) {
  const t = useT()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  // current drag gesture
  const gesture = useRef<'paint' | 'pan' | 'shape' | 'select' | null>(null)
  const panStart = useRef({ x: 0, y: 0, ox: 0, oy: 0 })
  const shapeStart = useRef<[number, number]>([0, 0])
  const shapeEnd = useRef<[number, number]>([0, 0])
  const [zoomPos, setZoomPos] = useState(DEFAULT_ZOOM_POS)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [aaEnabled, setAaEnabled] = useState(true)
  const [tolerance, setTolerance] = useState(0)
  // shape interior fill colour; null = outline only
  const [fillColor, setFillColor] = useState<number | null>(null)
  const [strokeStyle, setStrokeStyle] = useState<StrokeStyle>('solid')

  // wheel zooms, centred on the cursor; native non-passive listener so we can
  // preventDefault (React's onWheel is passive and would let the page scroll)
  const zoomPosRef = useRef(zoomPos)
  zoomPosRef.current = zoomPos
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const cur = zoomPosRef.current
      const next = Math.max(-1, Math.min(1, cur - e.deltaY * 0.0015))
      if (next === cur) return
      const s = zoomOf(next) / zoomOf(cur)
      const canvas = canvasRef.current
      if (canvas) {
        const r = canvas.getBoundingClientRect()
        const ccx = e.clientX - (r.left + r.width / 2)
        const ccy = e.clientY - (r.top + r.height / 2)
        // keep the point under the cursor fixed (canvas is flex-centred + panned)
        setPan((p) => ({ x: p.x + ccx * (1 - s), y: p.y + ccy * (1 - s) }))
      }
      setZoomPos(next)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  const deviceId = useStore((s) => s.deviceId)
  const opts = useStore((s) => s.opts)
  const tool = useStore((s) => s.tool)
  const setTool = useStore((s) => s.setTool)
  const paintColor = useStore((s) => s.paintColor)
  const setPaintColor = useStore((s) => s.setPaintColor)
  const applyEdits = useStore((s) => s.applyEdits)
  const beginEdit = useStore((s) => s.beginEdit)
  const undo = useStore((s) => s.undo)
  const redo = useStore((s) => s.redo)
  const device = getDevice(deviceId)
  const sel = useSelection({ conversion, applyEdits, beginEdit })
  // ZX has only 2 colours per cell — AA there just causes clash, so force crisp
  const canAA = deviceId !== 'zx'
  const aa = aaEnabled && canAA

  // undo / redo shortcuts
  const selRef = useRef(sel)
  selRef.current = sel
  const toolRef = useRef(tool)
  toolRef.current = tool
  const convRef = useRef(conversion)
  convRef.current = conversion

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const ctrl = e.ctrlKey || e.metaKey
      const k = e.key.toLowerCase()
      if (ctrl && k === 'z') {
        e.preventDefault()
        if (e.shiftKey) redo()
        else undo()
      } else if (ctrl && k === 'y') {
        e.preventDefault()
        redo()
      } else if (toolRef.current === 'select') {
        // Ctrl+V is handled by the window 'paste' listener (it sees the OS clipboard)
        const s = selRef.current
        if (ctrl && k === 'c') {
          e.preventDefault()
          s.copy()
        } else if (k === 'enter') {
          s.commit()
        } else if (k === 'escape') {
          s.cancel()
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [undo, redo])

  // paste: an image from the OS clipboard (e.g. a screenshot) drops in as a
  // floating block scaled to fit; otherwise reuse the internal selection clip
  useEffect(() => {
    const onPaste = async (e: ClipboardEvent) => {
      const conv = convRef.current
      if (!conv) return
      const items = e.clipboardData?.items
      const imageItem = items && Array.from(items).find((it) => it.type.startsWith('image/'))
      if (imageItem) {
        const blob = imageItem.getAsFile()
        if (!blob) return
        e.preventDefault()
        try {
          const f = await imageToFloatingSource(blob, conv.width, conv.height)
          setTool('select')
          selRef.current.pasteSource(f.src, f.sw, f.sh, f.w, f.h)
        } catch {
          /* unreadable image — ignore */
        }
      } else if (toolRef.current === 'select') {
        e.preventDefault()
        selRef.current.paste()
      }
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [setTool])

  // leaving the select tool bakes any floating selection in place
  useEffect(() => {
    if (tool !== 'select') selRef.current.commit()
  }, [tool])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !conversion) return
    canvas.width = conversion.width
    canvas.height = conversion.height
    const ctx = canvas.getContext('2d')!
    const imgData = ctx.createImageData(conversion.width, conversion.height)
    imgData.data.set(conversion.preview)
    ctx.putImageData(imgData, 0, 0)
    sel.drawFloating(ctx)
  }, [conversion, sel.floating])

  // re-centre when the working resolution changes
  const dims = conversion ? `${conversion.width}x${conversion.height}` : ''
  useEffect(() => {
    setPan({ x: 0, y: 0 })
  }, [dims])

  if (!conversion) {
    return <div className="preview empty">{t('preview.empty')}</div>
  }

  const { width, height, preview } = conversion

  /** pointer event -> integer pixel coords, or null if outside the canvas */
  const pixelOf = (e: React.PointerEvent): [number, number] | null => {
    const rect = canvasRef.current!.getBoundingClientRect()
    const x = Math.floor(((e.clientX - rect.left) / rect.width) * width)
    const y = Math.floor(((e.clientY - rect.top) / rect.height) * height)
    if (x < 0 || y < 0 || x >= width || y >= height) return null
    return [x, y]
  }

  /** pointer event -> pixel coords clamped into the canvas (for shape drags) */
  const clampPixel = (e: React.PointerEvent): [number, number] => {
    const rect = canvasRef.current!.getBoundingClientRect()
    const x = Math.floor(((e.clientX - rect.left) / rect.width) * width)
    const y = Math.floor(((e.clientY - rect.top) / rect.height) * height)
    return [Math.max(0, Math.min(width - 1, x)), Math.max(0, Math.min(height - 1, y))]
  }

  const paint = (e: React.PointerEvent) => {
    const p = pixelOf(e)
    if (!p) return
    if (tool === 'eyedropper' || e.altKey || e.ctrlKey) {
      setPaintColor(colorAt(preview, width, p[0], p[1]))
    } else if (tool === 'pencil') {
      const cell = device.cell?.(opts) ?? { w: 1, h: 1, colors: Infinity }
      applyEdits(pencilEdit(preview, width, height, cell, p[0], p[1], paintColor))
    }
  }

  /** live shape preview: restore the committed image, then draw the shape */
  const drawShapePreview = () => {
    const ctx = canvasRef.current!.getContext('2d')!
    const img = ctx.createImageData(width, height)
    img.data.set(preview)
    ctx.putImageData(img, 0, 0)
    const [x0, y0] = shapeStart.current
    const [x1, y1] = shapeEnd.current
    if (!isShapeTool(tool)) return
    if (aa) {
      drawShapeVector(ctx, tool, x0, y0, x1, y1, paintColor, fillColor, strokeStyle)
    } else {
      const draw = (keys: Set<string>, color: number) => {
        ctx.fillStyle = toHex(color)
        for (const k of keys) {
          const c = k.indexOf(',')
          ctx.fillRect(+k.slice(0, c), +k.slice(c + 1), 1, 1)
        }
      }
      if (fillColor !== null) draw(filledShapeKeys(tool, x0, y0, x1, y1, width, height), fillColor)
      draw(strokedShapeKeys(tool, x0, y0, x1, y1, width, height, strokeStyle), paintColor)
    }
  }

  const commitShape = () => {
    if (!isShapeTool(tool)) return
    const [x0, y0] = shapeStart.current
    const [x1, y1] = shapeEnd.current
    const batch = aa
      ? aaShapeEdit(tool, x0, y0, x1, y1, preview, width, height, paintColor, fillColor, strokeStyle)
      : crispShapeEdit(tool, x0, y0, x1, y1, width, height, paintColor, fillColor, strokeStyle)
    applyEdits(batch)
  }

  const onDown = (e: React.PointerEvent) => {
    const pick = tool === 'eyedropper' || e.altKey || e.ctrlKey
    canvasRef.current!.setPointerCapture(e.pointerId)
    if (e.button === 1 || (tool === 'none' && !pick)) {
      gesture.current = 'pan'
      panStart.current = { x: e.clientX, y: e.clientY, ox: pan.x, oy: pan.y }
    } else if (!pick && tool === 'select') {
      gesture.current = 'select'
      const [x, y] = clampPixel(e)
      sel.begin(x, y, Math.max(1, HANDLE_PX / zoomOf(zoomPos)))
    } else if (!pick && tool === 'fill') {
      gesture.current = null // one-shot, no drag
      const p = pixelOf(e)
      if (p) {
        beginEdit()
        applyEdits(floodFill(preview, width, height, p[0], p[1], paintColor, tolerance))
      }
    } else if (!pick && isShapeTool(tool)) {
      gesture.current = 'shape'
      beginEdit()
      shapeStart.current = clampPixel(e)
      shapeEnd.current = shapeStart.current
      drawShapePreview()
    } else {
      gesture.current = 'paint'
      // pencil edits start one undo step; eyedropper / colour-pick don't
      if (!pick) beginEdit()
      paint(e)
    }
  }
  const onMove = (e: React.PointerEvent) => {
    if (gesture.current === 'pan') {
      setPan({
        x: panStart.current.ox + (e.clientX - panStart.current.x),
        y: panStart.current.oy + (e.clientY - panStart.current.y),
      })
    } else if (gesture.current === 'shape') {
      shapeEnd.current = clampPixel(e)
      drawShapePreview()
    } else if (gesture.current === 'select') {
      const [x, y] = clampPixel(e)
      sel.dragTo(x, y)
    } else if (gesture.current === 'paint') {
      paint(e)
    }
  }
  const onUp = () => {
    if (gesture.current === 'shape') commitShape()
    else if (gesture.current === 'select') sel.end()
    gesture.current = null
  }

  const editing = tool !== 'none'

  return (
    <div className="preview">
      <PreviewToolbar
        width={width}
        height={height}
        preview={preview}
        palette={device.palette}
        zoomPos={zoomPos}
        setZoomPos={setZoomPos}
        aaEnabled={aaEnabled}
        setAaEnabled={setAaEnabled}
        canAA={canAA}
        tolerance={tolerance}
        setTolerance={setTolerance}
        fillColor={fillColor}
        setFillColor={setFillColor}
        strokeStyle={strokeStyle}
        setStrokeStyle={setStrokeStyle}
      />

      <div className="preview-scroll" ref={scrollRef}>
        <div
          className="canvas-wrap"
          style={{
            width: width * zoomOf(zoomPos),
            height: height * zoomOf(zoomPos),
            transform: `translate(${pan.x}px, ${pan.y}px)`,
          }}
        >
          <canvas
            ref={canvasRef}
            className={'result-canvas ' + (editing ? 'editing' : 'panning')}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
          />
          {tool === 'select' && (
            <SelectionOverlay
              rect={sel.floating ?? sel.selection}
              handles={!!sel.floating}
              zoom={zoomOf(zoomPos)}
            />
          )}
        </div>
      </div>
    </div>
  )
}
