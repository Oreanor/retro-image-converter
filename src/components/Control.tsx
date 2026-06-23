import type { Control as ControlType } from '../core/types'
import { useT } from '../i18n/useT'

interface Props {
  control: ControlType
  value: number
  onChange: (v: number) => void
}

export function HintBadge({ text }: { text: string }) {
  return (
    <span className="hint-badge" title={text} aria-label={text}>
      ?
    </span>
  )
}

export function Control({ control, value, onChange }: Props) {
  const t = useT()
  const hint = control.hint ? <HintBadge text={t(control.hint)} /> : null

  if (control.type === 'select') {
    return (
      <label className="control">
        <span className="control-label">
          <span>
            {t(control.label)}
            {hint}
          </span>
        </span>
        <select value={value} onChange={(e) => onChange(Number(e.target.value))}>
          {control.options!.map((opt, i) => (
            <option key={i} value={i}>
              {t(opt)}
            </option>
          ))}
        </select>
      </label>
    )
  }

  const { min = 0, max = 1, step = 0.01 } = control
  return (
    <label className="control">
      <span className="control-label">
        <span>
          {t(control.label)}
          {hint}
        </span>
        <span className="control-value">{Number(value).toFixed(step < 1 ? 2 : 0)}</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  )
}
