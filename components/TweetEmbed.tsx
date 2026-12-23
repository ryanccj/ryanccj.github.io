'use client'

import { useEffect, useRef, useState } from 'react'
import { useTheme } from 'next-themes'

interface TwitterWidgets {
  widgets?: {
    createTweet: (
      tweetId: string,
      element: HTMLElement,
      options?: {
        theme?: 'light' | 'dark'
        align?: 'left' | 'center' | 'right'
        dnt?: boolean
      }
    ) => Promise<HTMLElement | undefined>
  }
}

declare global {
  interface Window {
    twttr?: TwitterWidgets
  }
}

let widgetsPromise: Promise<TwitterWidgets | undefined> | null = null

function loadTwitterWidgets(): Promise<TwitterWidgets | undefined> {
  if (typeof window === 'undefined') return Promise.resolve(undefined)
  if (window.twttr?.widgets?.createTweet) return Promise.resolve(window.twttr)
  if (widgetsPromise) return widgetsPromise

  widgetsPromise = new Promise((resolve) => {
    const existing = document.getElementById('x-widgets-js') as HTMLScriptElement | null
    if (existing) {
      existing.addEventListener('load', () => resolve(window.twttr), { once: true })
      existing.addEventListener('error', () => resolve(undefined), { once: true })
      return
    }

    const script = document.createElement('script')
    script.id = 'x-widgets-js'
    script.src = 'https://platform.x.com/widgets.js'
    script.async = true
    script.charset = 'utf-8'
    script.onload = () => resolve(window.twttr)
    script.onerror = () => {
      widgetsPromise = null
      resolve(undefined)
    }
    document.body.appendChild(script)
  })

  return widgetsPromise
}

export default function TweetEmbed({ id }: { id: string }) {
  const containerRef = useRef<HTMLDivElement>(null)
  const { resolvedTheme } = useTheme()
  const [status, setStatus] = useState<'loading' | 'loaded' | 'fallback'>('loading')

  const tweetTheme: 'light' | 'dark' | undefined =
    resolvedTheme === 'dark' ? 'dark' : resolvedTheme === 'light' ? 'light' : undefined

  useEffect(() => {
    const container = containerRef.current
    if (!container || !tweetTheme) return

    let cancelled = false
    setStatus('loading')
    container.innerHTML = ''

    loadTwitterWidgets().then((twttr) => {
      if (cancelled || !containerRef.current) return
      if (!twttr?.widgets?.createTweet) {
        setStatus('fallback')
        return
      }

      twttr.widgets
        .createTweet(id, containerRef.current, {
          theme: tweetTheme,
          align: 'center',
          dnt: true,
        })
        .then((el) => {
          if (cancelled) return
          setStatus(el ? 'loaded' : 'fallback')
        })
        .catch(() => {
          if (cancelled) return
          setStatus('fallback')
        })
    })

    return () => {
      cancelled = true
    }
  }, [id, tweetTheme])

  return (
    <div className="not-prose my-6">
      <div ref={containerRef} />
      {status === 'fallback' && (
        <a
          href={`https://x.com/i/status/${id}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 rounded-lg border border-paper-border bg-paper-surface px-4 py-2 text-sm text-gray-700 hover:underline dark:border-onedark-border dark:bg-[#22272e] dark:text-gray-200"
        >
          在 X 上檢視貼文
        </a>
      )}
    </div>
  )
}
