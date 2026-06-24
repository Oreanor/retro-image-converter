import type { Dispatch, SetStateAction } from 'react'
import { useT } from '../../i18n/useT'
import type { StrokeStyle } from '../../core/shapes'
import { useStore, type Tool } from '../../store'
import {
  BucketIcon,
  EllipseIcon,
  EyedropperIcon,
  LineIcon,
  PencilIcon,
  RectIcon,
  RedoIcon,
  SelectIcon,
  UndoIcon,
} from '../icons'
import { PalettePicker } from './PalettePicker'
import { ToolButton } from './ToolButton'
import { fmtZoom, zoomOf } from './util'

interface Props {
  width: number
  height: number
  preview: Uint8ClampedArray
  palette?: number[]
  zoomPos: number
  setZoomPos: Dispatch<SetStateAction<number>>
  aaEnabled: boolean
  setAaEnabled: Dispatch<SetStateAction<boolean>>
  canAA: boolean
  tolerance: number
  setTolerance: Dispatch<SetStateAction<number>>
  fillColor: number | null
  setFillColor: Dispatch<SetStateAction<number | null>>
  strokeStyle: StrokeStyle
  setStrokeStyle: Dispatch<SetStateAction<StrokeStyle>>
}

export function PreviewToolbar({
  width,
  height,
  preview,
  palette,
  zoomPos,
  setZoomPos,
  aaEnabled,
  setAaEnabled,
  canAA,
  tolerance,
  setTolerance,
  fillColor,
  setFillColor,
  strokeStyle,
  setStrokeStyle,
}: Props) {
  const t = useT()
  const tool = useStore((s) => s.tool)
  const setTool = useStore((s) => s.setTool)
  const paintColor = useStore((s) => s.paintColor)
  const setPaintColor = useStore((s) => s.setPaintColor)
  const undo = useStore((s) => s.undo)
  const redo = useStore((s) => s.redo)
  const canUndo = useStore((s) => s.editPast.length > 0)
  const canRedo = useStore((s) => s.editFuture.length > 0)

  const toggle = (id: Tool) => setTool(tool === id ? 'none' : id)

  return (
    <div className="preview-toolbar">
      <span className="preview-meta">
        {width}×{height}
      </span>

      <span className="tb-sep" />

      <input
        type="range"
        className="zoom-slider"
        min={-1}
        max={1}
        step={0.01}
        value={zoomPos}
        onChange={(e) => setZoomPos(Number(e.target.value))}
        onDoubleClick={() => setZoomPos(0)}
        title={t('preview.zoom')}
      />
      <span className="preview-meta zoom-label">{fmtZoom(zoomOf(zoomPos))}</span>

      <span className="tb-sep" />

      <button
        className="tool-btn"
        disabled={!canUndo}
        onClick={undo}
        title={t('preview.undo')}
      >
        <UndoIcon />
      </button>
      <button
        className="tool-btn"
        disabled={!canRedo}
        onClick={redo}
        title={t('preview.redo')}
      >
        <RedoIcon />
      </button>

      <span className="tb-sep" />

      <ToolButton active={tool === 'pencil'} title={t('preview.pencil')} onClick={() => toggle('pencil')}>
        <PencilIcon />
      </ToolButton>
      <ToolButton active={tool === 'line'} title={t('preview.line')} onClick={() => toggle('line')}>
        <LineIcon />
      </ToolButton>
      <ToolButton active={tool === 'rect'} title={t('preview.rect')} onClick={() => toggle('rect')}>
        <RectIcon />
      </ToolButton>
      <ToolButton active={tool === 'ellipse'} title={t('preview.ellipse')} onClick={() => toggle('ellipse')}>
        <EllipseIcon />
      </ToolButton>
      <ToolButton active={tool === 'fill'} title={t('preview.fill')} onClick={() => toggle('fill')}>
        <BucketIcon />
      </ToolButton>
      <ToolButton active={tool === 'select'} title={t('preview.select')} onClick={() => toggle('select')}>
        <SelectIcon />
      </ToolButton>
      <ToolButton active={tool === 'eyedropper'} title={t('preview.eyedropper')} onClick={() => toggle('eyedropper')}>
        <EyedropperIcon />
      </ToolButton>

      {tool === 'fill' && (
        <label className="tol-ctrl" title={t('preview.tolerance')}>
          <input
            type="range"
            className="tol-slider"
            min={0}
            max={128}
            step={1}
            value={tolerance}
            onChange={(e) => setTolerance(Number(e.target.value))}
          />
          <span className="preview-meta tol-label">{tolerance}</span>
        </label>
      )}

      {(tool === 'line' || tool === 'rect' || tool === 'ellipse') && (
        <select
          className="stroke-select"
          value={strokeStyle}
          onChange={(e) => setStrokeStyle(e.target.value as StrokeStyle)}
          title={t('preview.stroke')}
        >
          <option value="solid">{t('preview.stroke.solid')}</option>
          <option value="dash">{t('preview.stroke.dash')}</option>
          <option value="dot">{t('preview.stroke.dot')}</option>
        </select>
      )}

      {canAA && (
        <button
          className={'tool-btn aa-btn' + (aaEnabled ? ' active' : '')}
          onClick={() => setAaEnabled((v) => !v)}
          title={t('preview.aa')}
        >
          AA
        </button>
      )}

      <PalettePicker
        value={paintColor}
        onChange={(v) => v !== null && setPaintColor(v)}
        palette={palette}
        preview={preview}
        title={t('preview.color')}
      />

      {(tool === 'rect' || tool === 'ellipse') && (
        <>
          <span className="fill-label">{t('preview.fill.label')}</span>
          <PalettePicker
            value={fillColor}
            onChange={setFillColor}
            palette={palette}
            preview={preview}
            allowNone
            title={t('preview.fill.color')}
          />
        </>
      )}
    </div>
  )
}
