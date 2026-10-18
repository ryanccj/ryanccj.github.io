import type { GalleryDisplayPhoto, GalleryPhoto } from '@/data/galleryData'
import manifest from './generated/manifest.json'

// Resolved on the server at build time; raw metadata stays independent of the host.
export function resolveGalleryPhotos(photos: GalleryPhoto[]): GalleryDisplayPhoto[] {
  const base = (process.env.GALLERY_IMAGE_BASE_URL || '').replace(/\/$/, '')
  if (base && !/^https?:\/\/[^/]+(?:\/.*)?$/.test(base)) {
    throw new Error('GALLERY_IMAGE_BASE_URL must be an absolute HTTP(S) URL')
  }
  return photos.map((photo) => {
    const asset = manifest[photo.src] as Omit<GalleryDisplayPhoto, keyof GalleryPhoto> & {
      width: number
      height: number
    }
    if (!asset) throw new Error(`Missing Gallery source: ${photo.src}. Run yarn gallery:generate.`)
    return {
      ...photo,
      width: asset.width,
      height: asset.height,
      src: base + photo.src,
      variants: asset.variants.map((variant) => ({ ...variant, src: base + variant.src })),
      preview: asset.preview,
    }
  })
}
