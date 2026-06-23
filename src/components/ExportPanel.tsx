import { getDevice } from '../core/devices'
import { saveExport } from '../core/export'
import { useT } from '../i18n/useT'
import { useStore } from '../store'
import type { DeviceConversion } from '../core/types'

export function ExportPanel({ conversion }: { conversion: DeviceConversion | null }) {
  const t = useT()
  const deviceId = useStore((s) => s.deviceId)
  const baseName = useStore((s) => s.baseName)
  const device = getDevice(deviceId)

  return (
    <section className="panel">
      <div className="panel-head">
        <h2>{t('export.title')}</h2>
      </div>
      <div className="export-buttons">
        {device.exportFormats.map((f) => (
          <button
            key={f.id}
            disabled={!conversion}
            onClick={() => conversion && saveExport(conversion, f, baseName)}
          >
            {t(f.label)}
          </button>
        ))}
      </div>
    </section>
  )
}
