import { DEVICES, getDevice } from '../core/devices'
import { useT } from '../i18n/useT'
import { useStore } from '../store'
import { Control } from './Control'

export function DevicePanel() {
  const t = useT()
  const deviceId = useStore((s) => s.deviceId)
  const opts = useStore((s) => s.opts)
  const setDevice = useStore((s) => s.setDevice)
  const setOpt = useStore((s) => s.setOpt)
  const resetOpts = useStore((s) => s.resetOpts)
  const setFullscreen = useStore((s) => s.setFullscreen)
  const region = useStore((s) => s.region)
  const setRegion = useStore((s) => s.setRegion)

  const device = getDevice(deviceId)
  const hasRegions = !!device.fullscreenPal
  const preset =
    hasRegions && region === 'pal' && device.fullscreenPal ? device.fullscreenPal : device.fullscreen
  const { width, height } = device.resolution(opts)
  const fs = device.resolution({ ...device.defaults, ...preset })

  const RES_KEYS = ['widthCells', 'heightCells']
  const resControls = device.options.filter((c) => RES_KEYS.includes(c.key))
  const otherControls = device.options.filter((c) => !RES_KEYS.includes(c.key))

  const renderControl = (c: (typeof device.options)[number]) => (
    <Control
      key={c.key}
      control={c}
      value={opts[c.key] ?? device.defaults[c.key]}
      onChange={(v) => setOpt(c.key, v)}
    />
  )

  return (
    <section className="panel">
      <div className="panel-head">
        <h2>{t('device.title')}</h2>
        <button onClick={resetOpts}>{t('common.reset')}</button>
      </div>

      <label className="control">
        <span className="control-label">{t('device.platform')}</span>
        <select value={deviceId} onChange={(e) => setDevice(e.target.value)}>
          {DEVICES.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
      </label>

      {resControls.map(renderControl)}

      <div className="res-readout">{t('device.current')}: {width}×{height}</div>

      <button
        className="fullscreen-btn"
        onClick={setFullscreen}
        title={`${t('device.nativeRes')}: ${fs.width}×${fs.height}`}
      >
        {t('device.fullscreen')} ({fs.width}×{fs.height})
      </button>

      {hasRegions && (
        <div className="region-radios">
          {(['ntsc', 'pal'] as const).map((r) => (
            <label key={r} className="region-radio">
              <input
                type="radio"
                name="region"
                checked={region === r}
                onChange={() => setRegion(r)}
              />
              {r.toUpperCase()}
            </label>
          ))}
        </div>
      )}

      {otherControls.length > 0 && <hr className="panel-sep" />}
      {otherControls.map(renderControl)}
    </section>
  )
}
