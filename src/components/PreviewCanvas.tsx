import { useEffect, useRef } from 'react'
import { useT } from '../i18n/useT'
import type { DeviceConversion } from '../core/types'

export function PreviewCanvas({ conversion }: { conversion: DeviceConversion | null }) {
  const t = useT()
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !conversion) return
    canvas.width = conversion.width
    canvas.height = conversion.height
    const ctx = canvas.getContext('2d')!
    const imgData = ctx.createImageData(conversion.width, conversion.height)
    imgData.data.set(conversion.preview)
    ctx.putImageData(imgData, 0, 0)
  }, [conversion])

  if (!conversion) {
    return <div className="preview empty">{t('preview.empty')}</div>
  }

  return (
    <div className="preview">
      <canvas ref={canvasRef} className="result-canvas" />
      <div className="preview-meta">
        {conversion.width}×{conversion.height}
      </div>
    </div>
  )
}
