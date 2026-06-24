import { useEffect, useMemo, useState } from 'react'
import { DevicePanel } from './components/DevicePanel'
import { ExportPanel } from './components/ExportPanel'
import { HelpModal } from './components/HelpModal'
import { ImageDrop } from './components/ImageDrop'
import { ModifierPanel } from './components/ModifierPanel'
import { PreviewCanvas } from './components/preview/PreviewCanvas'
import { MoonIcon, SunIcon } from './components/icons'
import { getDevice } from './core/devices'
import { blankFloat, imageToFloat } from './core/image'
import { runPipeline } from './core/pipeline'
import { useStore } from './store'

export default function App() {
  const source = useStore((s) => s.source)
  const deviceId = useStore((s) => s.deviceId)
  const opts = useStore((s) => s.opts)
  const modifiers = useStore((s) => s.modifiers)
  const edits = useStore((s) => s.edits)
  const lang = useStore((s) => s.lang)
  const toggleLang = useStore((s) => s.toggleLang)
  const theme = useStore((s) => s.theme)
  const toggleTheme = useStore((s) => s.toggleTheme)

  const [helpOpen, setHelpOpen] = useState(false)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  const device = getDevice(deviceId)

  const base = useMemo(() => {
    const { width, height } = device.resolution(opts)
    // no image loaded yet: start from a blank canvas so you can draw from scratch
    return source ? imageToFloat(source, width, height) : blankFloat(width, height)
  }, [source, device, opts])

  const conversion = useMemo(() => {
    if (!base) return null
    return runPipeline(base, modifiers, device, opts, edits)
  }, [base, modifiers, device, opts, edits])

  return (
    <div className="app">
      <header className="app-header">
        <h1>Retro Image Converter</h1>
        <div className="header-right">
          <button className="icon-btn lang-btn" onClick={toggleLang} title="Language">
            {lang.toUpperCase()}
          </button>
          <button className="icon-btn" onClick={toggleTheme} title="Theme">
            {theme === 'dark' ? <MoonIcon /> : <SunIcon />}
          </button>
          <button className="icon-btn help-btn" onClick={() => setHelpOpen(true)} title="?">
            ?
          </button>
        </div>
      </header>

      <div className="layout">
        <aside className="sidebar left">
          <ImageDrop />
          <DevicePanel />
          <ExportPanel conversion={conversion} />
        </aside>

        <main className="stage">
          <PreviewCanvas conversion={conversion} />
        </main>

        <aside className="sidebar right">
          <ModifierPanel />
        </aside>
      </div>

      {helpOpen && <HelpModal onClose={() => setHelpOpen(false)} />}
    </div>
  )
}
