import type { DeviceConversion, ExportFormat } from './types'

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function previewToPngBlob(conv: DeviceConversion): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = conv.width
  canvas.height = conv.height
  const ctx = canvas.getContext('2d')!
  const imgData = ctx.createImageData(conv.width, conv.height)
  imgData.data.set(conv.preview)
  ctx.putImageData(imgData, 0, 0)
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/png'),
  )
}

export async function saveExport(
  conv: DeviceConversion,
  format: ExportFormat,
  baseName: string,
) {
  const filename = `${baseName}.${format.ext}`
  if (format.id === 'png') {
    triggerDownload(await previewToPngBlob(conv), filename)
    return
  }
  const data = conv.exportData(format.id, baseName)
  const part: BlobPart = typeof data === 'string' ? data : (data as Uint8Array<ArrayBuffer>)
  triggerDownload(new Blob([part], { type: format.mime }), filename)
}
