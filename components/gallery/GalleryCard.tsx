'use client'

/* Static export: these srcset candidates are generated before build, not by a Next image server. */
/* eslint-disable @next/next/no-img-element */
import { useEffect, useRef, useState } from 'react'
import type { GalleryDisplayPhoto } from '@/data/galleryData'

// Match SectionContainer's padding, the grid gaps, and the card's two border pixels.
const gallerySizes = [
  '(min-width: 3200px) calc((100vw - max(clamp(128px, 8vw, 256px), calc(100vw - 2240px)) - 64px) / 5 - 2px)',
  '(min-width: 2560px) calc((100vw - max(clamp(128px, 8vw, 256px), calc(100vw - 2240px)) - 48px) / 4 - 2px)',
  '(min-width: 1024px) calc((100vw - clamp(32px, 8vw, 128px) - 32px) / 3 - 2px)',
  '(min-width: 640px) calc((100vw - clamp(32px, 8vw, 128px) - 16px) / 2 - 2px)',
  'calc(100vw - clamp(32px, 8vw, 128px) - 2px)',
].join(', ')

interface GalleryCardProps {
  photo: GalleryDisplayPhoto
  onClick: () => void
  onPreviewLoad: (id: string, src: string) => void
  eager: boolean
  transitionState?: 'idle' | 'fading-out' | 'fading-in'
}

export default function GalleryCard({
  photo,
  onClick,
  onPreviewLoad,
  eager,
  transitionState = 'idle',
}: GalleryCardProps) {
  const [status, setStatus] = useState<'loading' | 'loaded' | 'error'>('loading')
  const imageRef = useRef<HTMLImageElement>(null)
  useEffect(() => {
    // Cached SSR images may finish before React attaches its load handler.
    const image = imageRef.current
    if (image?.complete) {
      setStatus(image.naturalWidth ? 'loaded' : 'error')
      if (image.naturalWidth) onPreviewLoad(photo.id, image.currentSrc)
    }
  }, [photo.id, onPreviewLoad])
  const fallback =
    photo.variants.find((variant) => variant.width >= 800) ||
    photo.variants[photo.variants.length - 1]
  const transitionClass =
    transitionState === 'fading-out'
      ? 'gallery-card-filter-out'
      : transitionState === 'fading-in'
        ? 'gallery-card-filter-in'
        : ''

  return (
    <div className={`gallery-masonry-item ${transitionClass}`}>
      <button
        type="button"
        onClick={() => {
          const image = imageRef.current
          if (image?.complete && image.naturalWidth) onPreviewLoad(photo.id, image.currentSrc)
          onClick()
        }}
        className="gallery-card-shell group w-full text-left"
        aria-label={`Open photo ${photo.title}`}
      >
        <div
          className="relative"
          style={{
            aspectRatio: `${photo.width} / ${photo.height}`,
            backgroundColor: photo.placeholderColor || '#d4d4d4',
            backgroundImage: `url("${photo.preview}")`,
            backgroundSize: 'cover',
          }}
        >
          <img
            ref={imageRef}
            src={fallback.src}
            srcSet={photo.variants.map((variant) => `${variant.src} ${variant.width}w`).join(', ')}
            sizes={gallerySizes}
            alt={photo.description || photo.title}
            width={photo.width}
            height={photo.height}
            loading={eager ? 'eager' : 'lazy'}
            fetchPriority={eager ? 'high' : 'auto'}
            decoding="async"
            onLoad={(event) => {
              setStatus('loaded')
              onPreviewLoad(photo.id, event.currentTarget.currentSrc)
            }}
            onError={() => setStatus('error')}
            style={{ opacity: status === 'error' ? 0 : undefined }}
            className={`gallery-card-image absolute inset-0 h-full w-full object-cover ${status === 'loaded' ? 'gallery-image-ready' : ''}`}
          />
          <div className="gallery-card-overlay">
            <div>
              <p className="text-lg font-semibold tracking-tight text-white">{photo.title}</p>
              {photo.location ? (
                <p className="mt-1 text-sm text-white/80">{photo.location}</p>
              ) : null}
              {status === 'error' ? (
                <p role="status" className="mt-1 text-sm text-white">
                  Preview unavailable. Open photo to retry.
                </p>
              ) : null}
            </div>
          </div>
        </div>
      </button>
    </div>
  )
}
