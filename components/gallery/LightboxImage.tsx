'use client'
/* eslint-disable @next/next/no-img-element */
import { useState } from 'react'
import type { GalleryDisplayPhoto } from '@/data/galleryData'

// Mounted with a photo-specific key so events from a previous photo cannot change this state.
export default function LightboxImage({
  photo,
  previewSrc,
}: {
  photo: GalleryDisplayPhoto
  previewSrc?: string
}) {
  const [status, setStatus] = useState<'loading' | 'loaded' | 'error'>('loading')
  const [attempt, setAttempt] = useState(0)
  return (
    <div className="mx-auto" style={{ width: `min(100%, ${(68 * photo.width) / photo.height}vh)` }}>
      <div
        className="relative overflow-hidden rounded-[1.75rem] shadow-2xl shadow-black/30"
        style={{
          aspectRatio: `${photo.width} / ${photo.height}`,
          backgroundColor: photo.placeholderColor || '#d4d4d4',
        }}
        aria-busy={status === 'loading'}
      >
        <img
          src={previewSrc || photo.preview}
          alt=""
          aria-hidden="true"
          width={photo.width}
          height={photo.height}
          className="absolute inset-0 h-full w-full object-contain"
        />
        <img
          key={attempt}
          src={
            attempt
              ? `${photo.src}${photo.src.includes('?') ? '&' : '?'}retry=${attempt}`
              : photo.src
          }
          alt={photo.description || photo.title}
          width={photo.width}
          height={photo.height}
          loading="eager"
          decoding="async"
          onLoad={() => setStatus('loaded')}
          onError={() => setStatus('error')}
          className="gallery-full-image absolute inset-0 h-full w-full object-contain"
          style={{ opacity: status === 'loaded' ? 1 : 0 }}
        />
        {status !== 'loaded' ? (
          <div className="absolute inset-x-0 bottom-0 bg-black/65 p-3 text-center text-sm text-white">
            <span role="status">
              {status === 'error' ? 'Unable to load full-size photo.' : 'Loading full-size photo…'}
            </span>
            {status === 'error' ? (
              <button
                type="button"
                className="ml-3 rounded border border-white px-3 py-1"
                onClick={() => {
                  setStatus('loading')
                  setAttempt((value) => value + 1)
                }}
              >
                Retry
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  )
}
