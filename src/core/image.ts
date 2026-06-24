import type { FloatImage } from './types'

/** Decode a File/Blob into an HTMLImageElement. */
export function loadImage(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      resolve(img)
    }
    img.onerror = (e) => {
      URL.revokeObjectURL(url)
      reject(e)
    }
    img.src = url
  })
}

let scratch: HTMLCanvasElement | null = null

/** Scale a source image into a WxH float RGB buffer (0..1), stretching to fit. */
export function imageToFloat(
  source: CanvasImageSource,
  width: number,
  height: number,
): FloatImage {
  if (!scratch) scratch = document.createElement('canvas')
  scratch.width = width
  scratch.height = height
  const ctx = scratch.getContext('2d', { willReadFrequently: true })!
  ctx.clearRect(0, 0, width, height)
  ctx.drawImage(source, 0, 0, width, height)
  const img = ctx.getImageData(0, 0, width, height)
  const data = new Float32Array(width * height * 3)
  const src = img.data
  for (let i = 0, j = 0; i < src.length; i += 4, j += 3) {
    data[j] = src[i] / 255
    data[j + 1] = src[i + 1] / 255
    data[j + 2] = src[i + 2] / 255
  }
  return { width, height, data }
}

/** A blank (black) WxH float RGB buffer — a canvas to draw on from scratch. */
export function blankFloat(width: number, height: number): FloatImage {
  return { width, height, data: new Float32Array(width * height * 3) }
}

/** Deep copy a float image. */
export function cloneFloat(img: FloatImage): FloatImage {
  return { width: img.width, height: img.height, data: img.data.slice() }
}
