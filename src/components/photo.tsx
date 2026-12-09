import { useEffect, useState } from 'react'
import type { Photo } from '../model.ts'

export function PhotoThumb({photo, alt}: {photo: Photo; alt: string}) {
  const [source, setSource] = useState('')
  useEffect(() => {
    const url = URL.createObjectURL(photo.blob)
    setSource(url)
    return () => URL.revokeObjectURL(url)
  }, [photo.blob])
  return source ? <img src={source} alt={alt} loading="lazy" /> : null
}
