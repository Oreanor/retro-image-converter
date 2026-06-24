import { useState } from 'react'
import { useT } from '../../i18n/useT'
import { fromHex, toHex } from './util'

interface Props {
  value: number | null
  onChange: (rgb: number | null) => void
  /** device master palette, or undefined for large-palette devices */
  palette?: number[]
  /** current image, used to derive a palette when the device has none */
  preview: Uint8ClampedArray
  /** offer a "none" choice (e.g. shape fill = no fill) */
  allowNone?: boolean
  title?: string
}

/** Distinct colours present in the image (fallback picker for RGB555 etc.). */
function usedColors(preview: Uint8ClampedArray): number[] {
  const set = new Set<number>()
  for (let i = 0; i < preview.length && set.size <= 1024; i += 4) {
    set.add((preview[i] << 16) | (preview[i + 1] << 8) | preview[i + 2])
  }
  return Array.from(set).sort((a, b) => a - b)
}

export function PalettePicker({ value, onChange, palette, preview, allowNone, title }: Props) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const swatches = open ? (palette ?? usedColors(preview)) : null

  return (
    <div className="palette-wrap">
      <button
        className={'swatch-btn' + (value === null ? ' none' : '')}
        style={value === null ? undefined : { background: toHex(value) }}
        onClick={() => setOpen((v) => !v)}
        title={title ?? t('preview.color')}
      />
      {open && (
        <div className="palette-pop">
          {swatches && swatches.length > 0 && (
            <div className="palette-grid">
              {allowNone && (
                <button
                  className={'pal-cell none' + (value === null ? ' active' : '')}
                  title={t('preview.fill.none')}
                  onClick={() => {
                    onChange(null)
                    setOpen(false)
                  }}
                />
              )}
              {swatches.map((c, i) => (
                <button
                  key={i}
                  className={'pal-cell' + (c === value ? ' active' : '')}
                  style={{ background: toHex(c) }}
                  onClick={() => {
                    onChange(c)
                    setOpen(false)
                  }}
                />
              ))}
            </div>
          )}
          <input
            type="color"
            className="color-input"
            value={toHex(value ?? 0)}
            onChange={(e) => onChange(fromHex(e.target.value))}
          />
        </div>
      )}
    </div>
  )
}
