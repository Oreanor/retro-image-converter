import { useState } from 'react'
import { MODIFIERS, getModifierDef } from '../core/modifiers'
import { useT } from '../i18n/useT'
import { useStore } from '../store'
import type { ModifierInstance } from '../core/types'
import { Control, HintBadge } from './Control'

function ModifierCard({ inst, index, total }: { inst: ModifierInstance; index: number; total: number }) {
  const t = useT()
  const def = getModifierDef(inst.type)
  const { toggleModifier, removeModifier, moveModifier, toggleChannel, setParam } = useStore()
  if (!def) return null

  return (
    <div className={'mod-card' + (inst.enabled ? '' : ' disabled')}>
      <div className="mod-head">
        <label className="mod-title">
          <input type="checkbox" checked={inst.enabled} onChange={() => toggleModifier(inst.id)} />
          {t(def.name)}
          {def.hint && <HintBadge text={t(def.hint)} />}
        </label>
        <div className="mod-actions">
          <button disabled={index === 0} onClick={() => moveModifier(inst.id, -1)} title={t('common.up')}>
            ▲
          </button>
          <button
            disabled={index === total - 1}
            onClick={() => moveModifier(inst.id, 1)}
            title={t('common.down')}
          >
            ▼
          </button>
          <button onClick={() => removeModifier(inst.id)} title={t('common.remove')}>
            ✕
          </button>
        </div>
      </div>

      {def.controls.map((c) => (
        <Control
          key={c.key}
          control={c}
          value={inst.params[c.key] ?? def.defaults[c.key]}
          onChange={(v) => setParam(inst.id, c.key, v)}
        />
      ))}

      {def.channels && (
        <div className="channels">
          {(['r', 'g', 'b'] as const).map((c) => (
            <label key={c} className={'chan chan-' + c}>
              <input type="checkbox" checked={inst.ch[c]} onChange={() => toggleChannel(inst.id, c)} />
              {c.toUpperCase()}
            </label>
          ))}
        </div>
      )}
    </div>
  )
}

export function ModifierPanel() {
  const t = useT()
  const modifiers = useStore((s) => s.modifiers)
  const addModifier = useStore((s) => s.addModifier)
  const [type, setType] = useState(MODIFIERS[0].type)

  return (
    <section className="panel">
      <div className="panel-head">
        <h2>{t('mod.title')}</h2>
      </div>

      <div className="add-modifier">
        <select value={type} onChange={(e) => setType(e.target.value)}>
          {MODIFIERS.map((m) => (
            <option key={m.type} value={m.type}>
              {t(m.name)}
            </option>
          ))}
        </select>
        <button onClick={() => addModifier(type)}>{t('common.add')}</button>
      </div>

      {modifiers.length === 0 && <p className="hint">{t('mod.empty')}</p>}

      <div className="mod-list">
        {modifiers.map((m, i) => (
          <ModifierCard key={m.id} inst={m} index={i} total={modifiers.length} />
        ))}
      </div>
    </section>
  )
}
