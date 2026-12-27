'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTheme } from 'next-themes'
import Link from '@/components/Link'
import siteMetadata from '@/data/siteMetadata'
import {
  getHomeStageMode,
  getSafeBrowserStorage,
  probeWebGL2,
  readViewPreference,
  resolveHomeViewState,
  transitionHomeViewState,
  writeViewPreference,
} from '@/lib/home/capability'
import { shouldHandleStageKeyEvent } from '@/lib/home/interaction'
import { recommendPostForPosition } from '@/lib/home/recommender'
import { buildTerrainField } from '@/lib/home/topography'
import type {
  ClassicPostSummary,
  HomeTopographyData,
  HomeViewState,
  RecommendationResult,
  TagPeak,
  ThemeMode,
} from '@/lib/home/types'
import { formatDate } from 'pliny/utils/formatDate.js'
import ClassicHome from './ClassicHome'
import type { ProjectedPeakLabel, TerrainEngine } from './terrainEngine'

export interface HomeExperienceProps {
  readonly topography: HomeTopographyData
  readonly classicPosts: readonly ClassicPostSummary[]
}

const NOSCRIPT_OVERRIDE_CSS = `
[data-home-js-stage]{display:none!important}
.home-shell-frame{height:auto!important;max-height:none!important;overflow:visible!important}
.home-shell-main{flex:none!important;margin-bottom:auto!important}
.site-footer-inner{margin-top:4rem!important;padding-bottom:0!important;flex-direction:column!important}
.site-footer-credit{display:block!important}
`

function createRandomSeed(): number {
  return Math.floor(Math.random() * 0xffffffff) >>> 0
}

export default function HomeExperience({ topography, classicPosts }: HomeExperienceProps) {
  const { resolvedTheme } = useTheme()
  const activeTheme: ThemeMode = resolvedTheme === 'dark' ? 'dark' : 'light'

  const [viewState, setViewState] = useState<HomeViewState>({ kind: 'detecting' })
  const [seed, setSeed] = useState<number>(202601)
  const [recommendation, setRecommendation] = useState<RecommendationResult | null>(null)
  const [hasDroppedParticle, setHasDroppedParticle] = useState(false)

  const canvasHostRef = useRef<HTMLDivElement | null>(null)
  const engineRef = useRef<TerrainEngine | null>(null)
  const labelElementsRef = useRef<Map<string, HTMLButtonElement>>(new Map())
  const labelCacheRef = useRef<
    Map<string, { transform: string; visible: boolean; highlighted: boolean; active: boolean }>
  >(new Map())
  const lastRecommendedIdRef = useRef<string | undefined>(undefined)
  const recommendationRef = useRef<RecommendationResult | null>(recommendation)
  const activeThemeRef = useRef<ThemeMode>(activeTheme)
  const prefersReducedMotionRef = useRef<boolean>(false)

  useEffect(() => {
    activeThemeRef.current = activeTheme
  }, [activeTheme])

  useEffect(() => {
    recommendationRef.current = recommendation
  }, [recommendation])

  const hasTags = topography.tags.length > 0

  const field = useMemo(() => buildTerrainField(topography.tags, seed), [topography.tags, seed])
  const fieldRef = useRef(field)
  useEffect(() => {
    fieldRef.current = field
  }, [field])

  const tagLabelMap = useMemo(() => {
    const map = new Map<string, string>()
    for (const stat of topography.tags) {
      map.set(stat.tag, stat.label)
    }
    return map
  }, [topography.tags])

  // Client capability & preference gate
  useEffect(() => {
    const probeStatus = probeWebGL2(() => document.createElement('canvas'))
    const prefersReducedMotion = Boolean(
      window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
    )
    prefersReducedMotionRef.current = prefersReducedMotion
    const preference = readViewPreference(getSafeBrowserStorage())

    setSeed(createRandomSeed())
    setViewState(
      resolveHomeViewState({
        hasTags,
        probeStatus,
        prefersReducedMotion,
        preference,
      })
    )
  }, [hasTags])

  // Propagate live OS prefers-reduced-motion changes without recreating WebGL context
  useEffect(() => {
    const mediaQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    if (!mediaQuery) return

    prefersReducedMotionRef.current = mediaQuery.matches
    const handleChange = (event: MediaQueryListEvent) => {
      prefersReducedMotionRef.current = event.matches
      engineRef.current?.setReducedMotion(event.matches)
    }

    if (typeof mediaQuery.addEventListener === 'function') {
      mediaQuery.addEventListener('change', handleChange)
      return () => {
        mediaQuery.removeEventListener('change', handleChange)
      }
    }

    mediaQuery.addListener?.(handleChange)
    return () => {
      mediaQuery.removeListener?.(handleChange)
    }
  }, [])

  const handleLabelsProject = useCallback((projected: readonly ProjectedPeakLabel[]) => {
    const cache = labelCacheRef.current
    for (const item of projected) {
      const el = labelElementsRef.current.get(item.tag)
      if (!el) continue

      const transform = `translate3d(${item.x.toFixed(1)}px, ${item.y.toFixed(1)}px, 0) translate(-50%, -100%)`
      const prev = cache.get(item.tag)

      if (!prev || prev.transform !== transform) {
        el.style.transform = transform
      }
      if (!prev || prev.visible !== item.visible) {
        if (!item.visible && document.activeElement === el) {
          el.blur()
        }
        el.dataset.visible = item.visible ? 'true' : 'false'
        el.setAttribute('aria-hidden', item.visible ? 'false' : 'true')
        el.tabIndex = item.visible ? 0 : -1
      }
      if (!prev || prev.highlighted !== item.highlighted) {
        el.dataset.highlighted = item.highlighted ? 'true' : 'false'
      }
      if (!prev || prev.active !== item.active) {
        el.dataset.active = item.active ? 'true' : 'false'
      }

      cache.set(item.tag, {
        transform,
        visible: item.visible,
        highlighted: item.highlighted,
        active: item.active,
      })
    }
  }, [])

  // Lazily mount Three.js terrain engine ONLY when viewState resolves to 'scene3d'
  useEffect(() => {
    if (viewState.kind !== 'scene3d') {
      engineRef.current?.dispose()
      engineRef.current = null
      return
    }

    const container = canvasHostRef.current
    if (!container) return
    const labelCache = labelCacheRef.current

    let cancelled = false

    ;(async () => {
      try {
        const { createTerrainEngine } = await import('./terrainEngine')
        if (cancelled || !canvasHostRef.current) return

        const engine = createTerrainEngine({
          container: canvasHostRef.current,
          field: fieldRef.current,
          theme: activeThemeRef.current,
          reducedMotion: prefersReducedMotionRef.current,
          initialActiveTags: recommendationRef.current?.post.tags ?? [],
          onParticleSettled: (roll) => {
            const rec = recommendPostForPosition(fieldRef.current, topography.posts, roll.end, {
              startPos: roll.start,
              excludePostId: lastRecommendedIdRef.current,
            })
            setHasDroppedParticle(true)
            lastRecommendedIdRef.current = rec?.post.id
            setRecommendation(rec)
          },
          onLabelsProject: handleLabelsProject,
          onContextLost: () => {
            engineRef.current = null
            setViewState((prev) => transitionHomeViewState(prev, { type: 'context-lost' }))
          },
        })

        engineRef.current = engine
      } catch {
        if (!cancelled) {
          setViewState((prev) => transitionHomeViewState(prev, { type: 'init-error' }))
        }
      }
    })()

    return () => {
      cancelled = true
      labelCache.clear()
      engineRef.current?.dispose()
      engineRef.current = null
    }
  }, [viewState.kind, topography.posts, handleLabelsProject])

  // Smooth runtime theme palette sync without recreating WebGL context
  useEffect(() => {
    engineRef.current?.setTheme(activeTheme)
  }, [activeTheme])

  // Sync updated terrain field when user re-seeds
  useEffect(() => {
    engineRef.current?.updateField(field)
  }, [field])

  // Light up all peaks matching the currently selected post's tags
  useEffect(() => {
    engineRef.current?.setActiveTags(recommendation ? recommendation.post.tags : [])
  }, [recommendation])

  const handleToggleMode = useCallback(() => {
    const next = transitionHomeViewState(viewState, { type: 'toggle-mode', hasTags })
    if (next === viewState) return
    setViewState(next)
    const storage = getSafeBrowserStorage()
    if (next.kind === 'classic' && next.reason === 'user-classic') {
      writeViewPreference(storage, 'classic')
    } else if (next.kind === 'scene3d') {
      writeViewPreference(storage, '3d')
    }
  }, [viewState, hasTags])

  const handleReseed = useCallback(() => {
    engineRef.current?.cancelParticle()
    setSeed((prev) => {
      const next = createRandomSeed()
      return next === prev ? (next + 1) >>> 0 : next
    })
    setRecommendation(null)
    setHasDroppedParticle(false)
    engineRef.current?.resetCamera()
  }, [])

  const handleStageKeyDown = useCallback((event: React.KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null
    if (
      !shouldHandleStageKeyEvent({
        key: event.key,
        metaKey: event.metaKey,
        ctrlKey: event.ctrlKey,
        altKey: event.altKey,
        target,
      })
    ) {
      return
    }
    event.preventDefault()
    engineRef.current?.handleStageKey(event.key)
  }, [])

  const handlePeakClick = useCallback((peak: TagPeak) => {
    engineRef.current?.focusPeak(peak)
  }, [])

  const stageMode = getHomeStageMode(viewState)

  if (viewState.kind === 'classic') {
    return (
      <div data-home-stage={stageMode} data-home-fallback-reason={viewState.reason}>
        <ClassicHome
          posts={classicPosts}
          show3dSwitch={viewState.webglSupported && hasTags}
          onSwitchTo3d={handleToggleMode}
        />
      </div>
    )
  }

  return (
    <div
      data-home-stage={stageMode}
      className="relative isolate z-0 flex h-full min-h-0 w-full flex-1 flex-col"
    >
      <div
        data-home-js-stage="true"
        tabIndex={0}
        role="application"
        aria-label="Interactive 3D topographic tag landscape. Drag to orbit, scroll to zoom, click or press Space to drop a particle and discover a recommended post."
        onKeyDown={handleStageKeyDown}
        className="relative flex h-full min-h-0 w-full flex-1 flex-col overflow-hidden outline-none focus-visible:ring-1 focus-visible:ring-[#d7ba78]/50"
      >
        {/* Full-bleed transparent WebGL2 canvas host */}
        <div
          ref={canvasHostRef}
          data-home-canvas-host="true"
          style={{
            maskImage:
              'linear-gradient(to bottom, transparent 0%, black 5%, black 92%, transparent 100%)',
            WebkitMaskImage:
              'linear-gradient(to bottom, transparent 0%, black 5%, black 92%, transparent 100%)',
          }}
          className="absolute inset-0 h-full w-full cursor-grab active:cursor-grabbing"
        />

        {/* Projected progressive peak labels (LOD updated smoothly via refs) */}
        <div
          role="group"
          className="pointer-events-none absolute inset-0 overflow-hidden"
          aria-label="Topic peaks"
        >
          {viewState.kind === 'scene3d' &&
            field.peaks.map((peak) => (
              <button
                key={peak.tag}
                type="button"
                ref={(el) => {
                  if (el) {
                    labelElementsRef.current.set(peak.tag, el)
                  } else {
                    labelElementsRef.current.delete(peak.tag)
                  }
                }}
                data-peak-tag={peak.tag}
                data-visible="false"
                data-highlighted="false"
                data-active="false"
                aria-hidden="true"
                tabIndex={-1}
                onClick={(e) => {
                  e.stopPropagation()
                  handlePeakClick(peak)
                }}
                className="home-peak-label group pointer-events-none absolute left-0 top-0 select-none rounded-full border border-paper-border/80 bg-paper-bg/85 px-2.5 py-0.5 text-xs font-medium tracking-tight text-paper-text opacity-0 shadow-sm backdrop-blur-sm transition-[opacity,background-color,border-color,color,box-shadow] duration-200 will-change-transform hover:border-[#d7ba78] hover:bg-[#d7ba78]/20 hover:text-[#1f232a] data-[visible=true]:pointer-events-auto data-[active=true]:z-[3] data-[active=true]:border-[#d7ba78] data-[highlighted=true]:border-[#d7ba78] data-[active=true]:bg-[#d7ba78] data-[active=true]:text-[#1f232a] data-[visible=true]:opacity-95 data-[active=true]:shadow-md data-[active=true]:shadow-[#d7ba78]/35 data-[active=true]:ring-2 data-[active=true]:ring-[#d7ba78]/35 dark:border-onedark-border/80 dark:bg-onedark-bg/85 dark:text-onedark-text dark:hover:border-[#d7ba78] dark:hover:bg-onedark-bg/85 dark:hover:text-[#d7ba78] dark:data-[active=true]:border-[#d7ba78] dark:data-[highlighted=true]:border-[#d7ba78] dark:data-[active=true]:bg-[#d7ba78] dark:data-[active=true]:text-[#1f232a] dark:data-[active=true]:shadow-[#d7ba78]/35 dark:data-[active=true]:ring-[#d7ba78]/35"
              >
                <span>{peak.label}</span>
                <span className="ml-1 text-[10px] text-paper-muted group-data-[active=true]:text-[#1f232a]/85 dark:text-onedark-muted dark:group-data-[active=true]:text-[#1f232a]/85">
                  {peak.count}
                </span>
              </button>
            ))}
        </div>

        {/* Editorial guide & view controls */}
        <div className="pointer-events-none relative z-[2] flex items-start justify-between gap-4 pt-1">
          <div className="max-w-lg space-y-1.5">
            <h1 className="font-serif text-xl font-medium tracking-tight text-paper-text dark:text-onedark-text sm:text-[1.65rem] sm:leading-snug">
              Explore Posts by Terrain
            </h1>
            <p className="text-sm leading-relaxed text-paper-body dark:text-onedark-body">
              Each peak is a topic sized by post count. Click any peak or slope to roll a particle
              downhill and pick a matching read &mdash; drag to orbit, scroll to zoom.
            </p>
          </div>

          {viewState.kind === 'scene3d' && (
            <div className="pointer-events-auto flex shrink-0 items-center gap-2">
              <div className="group relative">
                <button
                  type="button"
                  onClick={handleReseed}
                  aria-label="Reseed: randomize a new mountain layout"
                  aria-describedby="tooltip-home-reseed"
                  className="inline-flex items-center gap-1.5 rounded-full border border-paper-border/80 bg-paper-bg/80 px-3 py-1.5 text-xs font-medium text-paper-body backdrop-blur-md transition hover:border-paper-muted/70 hover:bg-paper-surface hover:text-paper-text dark:border-onedark-border/80 dark:bg-onedark-bg/80 dark:text-onedark-body dark:hover:border-onedark-muted dark:hover:bg-onedark-elevated dark:hover:text-onedark-text"
                >
                  <span>Reseed</span>
                </button>
                <span
                  id="tooltip-home-reseed"
                  role="tooltip"
                  className="pointer-events-none absolute right-0 top-full z-10 mt-2 whitespace-nowrap rounded-lg border border-paper-border bg-paper-bg/95 px-2.5 py-1 text-xs text-paper-body opacity-0 shadow-md backdrop-blur-md transition-opacity duration-150 group-focus-within:opacity-100 group-hover:opacity-100 dark:border-onedark-border dark:bg-onedark-elevated/95 dark:text-onedark-text"
                >
                  Randomize a new mountain layout
                </span>
              </div>
              <div className="group relative">
                <button
                  type="button"
                  onClick={handleToggleMode}
                  aria-label="Classic: switch to the traditional post list"
                  aria-describedby="tooltip-home-classic"
                  className="inline-flex items-center gap-1.5 rounded-full border border-paper-border/80 bg-paper-bg/80 px-3 py-1.5 text-xs font-medium text-paper-body backdrop-blur-md transition hover:border-paper-muted/70 hover:bg-paper-surface hover:text-paper-text dark:border-onedark-border/80 dark:bg-onedark-bg/80 dark:text-onedark-body dark:hover:border-onedark-muted dark:hover:bg-onedark-elevated dark:hover:text-onedark-text"
                >
                  <span>Classic</span>
                </button>
                <span
                  id="tooltip-home-classic"
                  role="tooltip"
                  className="pointer-events-none absolute right-0 top-full z-10 mt-2 whitespace-nowrap rounded-lg border border-paper-border bg-paper-bg/95 px-2.5 py-1 text-xs text-paper-body opacity-0 shadow-md backdrop-blur-md transition-opacity duration-150 group-focus-within:opacity-100 group-hover:opacity-100 dark:border-onedark-border dark:bg-onedark-elevated/95 dark:text-onedark-text"
                >
                  Switch to the traditional post list
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Floating accessible recommendation card */}
        <div
          aria-live="polite"
          aria-atomic="true"
          className="pointer-events-none relative z-[2] mt-auto flex items-end justify-between gap-4 pb-2"
        >
          {recommendation ? (
            <aside
              data-home-recommendation-card="true"
              className="pointer-events-auto w-full max-w-md rounded-2xl border border-paper-border/90 bg-paper-bg/90 p-4 shadow-lg shadow-black/5 backdrop-blur-md transition dark:border-onedark-border/90 dark:bg-onedark-elevated/90 dark:shadow-black/30"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-paper-muted dark:text-onedark-muted">
                  <span className="rounded-full bg-[#d7ba78]/35 px-2 py-0.5 text-[#1f232a] dark:bg-[#d7ba78]/15 dark:text-[#d7ba78]">
                    {recommendation.post.source === 'paper' ? 'Paper' : 'Blog'}
                  </span>
                  {recommendation.post.tags.map((tag) => (
                    <span
                      key={tag}
                      className="rounded-full border border-paper-border/80 px-2 py-0.5 normal-case tracking-normal text-paper-body dark:border-onedark-border dark:text-onedark-body"
                    >
                      {tagLabelMap.get(tag) ?? tag}
                    </span>
                  ))}
                  <span aria-hidden="true">&middot;</span>
                  <time dateTime={recommendation.post.date}>
                    {formatDate(recommendation.post.date, siteMetadata.locale)}
                  </time>
                </div>
                <button
                  type="button"
                  onClick={() => setRecommendation(null)}
                  aria-label="Dismiss recommendation"
                  className="-mr-1 -mt-1 inline-flex h-6 w-6 items-center justify-center rounded-full text-paper-muted transition hover:bg-paper-hover hover:text-paper-text dark:text-onedark-muted dark:hover:bg-onedark-hover dark:hover:text-onedark-text"
                >
                  &times;
                </button>
              </div>
              <h2 className="mt-2 text-base font-semibold leading-snug tracking-tight text-paper-text dark:text-onedark-text">
                <Link
                  href={recommendation.post.href}
                  className="hover:underline focus-visible:underline"
                >
                  {recommendation.post.title}
                </Link>
              </h2>
              {recommendation.post.summary && (
                <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-paper-body dark:text-onedark-body">
                  {recommendation.post.summary}
                </p>
              )}
              <div className="mt-3 flex items-center justify-between text-xs font-medium">
                <Link
                  href={recommendation.post.href}
                  className="inline-flex items-center gap-1 text-[#73521b] transition hover:text-[#553b10] dark:text-[#d7ba78] dark:hover:text-[#ead39d]"
                >
                  <span>Read {recommendation.post.source === 'paper' ? 'paper note' : 'post'}</span>
                  <span aria-hidden="true">&rarr;</span>
                </Link>
                <span className="text-[11px] text-paper-muted dark:text-onedark-muted">
                  {recommendation.mode === 'saddle-intersection'
                    ? 'Saddle intersection'
                    : 'Nearest basin'}
                </span>
              </div>
            </aside>
          ) : hasDroppedParticle ? (
            <div className="text-xs text-paper-muted/90 dark:text-onedark-muted/90">
              No matching posts found for this basin.
            </div>
          ) : null}
        </div>
      </div>

      {/* Zero-JS classic homepage fallback with explicit viewport-unlock style override */}
      <noscript>
        <style>{NOSCRIPT_OVERRIDE_CSS}</style>
        <ClassicHome posts={classicPosts} />
      </noscript>
    </div>
  )
}
