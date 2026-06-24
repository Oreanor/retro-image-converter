import { useCallback, useRef, useState } from 'react'
import { loadImage } from '../core/image'
import { useT } from '../i18n/useT'
import { useStore } from '../store'

export function ImageDrop() {
  const t = useT()
  const setSource = useStore((s) => s.setSource)
  const inputRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)

  const handleFile = useCallback(
    async (file: File) => {
      const img = await loadImage(file)
      const name = file.name.replace(/\.[^.]+$/, '') || 'image'
      setSource(img, name)
    },
    [setSource],
  )

  return (
    <div
      className={'dropzone' + (dragging ? ' dragging' : '')}
      onDragOver={(e) => {
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault()
        setDragging(false)
        const file = e.dataTransfer.files[0]
        if (file && file.type.startsWith('image/')) handleFile(file)
      }}
      onClick={() => inputRef.current?.click()}
    >
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        hidden
        // the programmatic .click() bubbles back to the dropzone's onClick and
        // would re-open the dialog — stop it here
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) handleFile(file)
          // reset so picking the same file again still fires onChange
          e.target.value = ''
        }}
      />
      <span>{t('drop.hint')}</span>
    </div>
  )
}
