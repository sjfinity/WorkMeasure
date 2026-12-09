import { newId, type Photo } from './model.ts'

export async function preparePhoto(file: File, itemId: string): Promise<Photo> {
  if (file.size > 40 * 1024 * 1024) throw new Error('Choose a photo smaller than 40 MB.')
  const source = URL.createObjectURL(file)
  try {
    const image = new Image()
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve()
      image.onerror = () => reject(new Error('This image could not be opened. Try taking a new photo or choosing a JPEG.'))
      image.src = source
    })
    const scale = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight))
    const canvas = document.createElement('canvas')
    const width = Math.max(1, Math.round(image.naturalWidth * scale))
    const height = Math.max(1, Math.round(image.naturalHeight * scale))
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d', { alpha: false })
    if (!context) throw new Error('Image processing is unavailable.')
    context.fillStyle = '#fff'
    context.fillRect(0, 0, width, height)
    context.drawImage(image, 0, 0, width, height)
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(value => value ? resolve(value) : reject(new Error('The photo could not be saved.')), 'image/jpeg', 0.8)
    })
    if (blob.size > 3 * 1024 * 1024) throw new Error('The compressed photo is too large.')
    return { id: newId(), itemId, blob, width, height }
  } finally {
    URL.revokeObjectURL(source)
  }
}

export function fileName(title: string, extension: string): string {
  const name = title.trim().replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 80)
  return `${name || 'WorkMeasure'}.${extension}`
}

export function message(error: unknown): string {
  return error instanceof Error || (typeof error === 'object' && error !== null && 'message' in error)
    ? String(error.message) : 'Something went wrong. Please try again.'
}
