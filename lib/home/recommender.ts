import type { HomePostRecord, RecommendationResult, TagPeak, TerrainField } from './types'

export const SADDLE_RATIO = 1.65
export const RECENCY_DECAY = 0.55

export interface RecommendOptions {
  readonly startPos?: { readonly x: number; readonly z: number }
  readonly excludePostId?: string
  readonly rng?: () => number
}

function rankPeaksByDistance(
  peaks: readonly TagPeak[],
  pos: { readonly x: number; readonly z: number }
): Array<{ peak: TagPeak; dist: number }> {
  return peaks
    .map((peak) => ({
      peak,
      dist: Math.hypot(peak.x - pos.x, peak.z - pos.z),
    }))
    .sort((a, b) => {
      if (a.dist !== b.dist) return a.dist - b.dist
      return a.peak.rank - b.peak.rank
    })
}

function sampleRecencyWeighted(
  candidates: readonly HomePostRecord[],
  rng: () => number
): HomePostRecord {
  const sorted = [...candidates].sort((a, b) => {
    if (b.timestampMs !== a.timestampMs) return b.timestampMs - a.timestampMs
    return a.id.localeCompare(b.id)
  })

  if (sorted.length === 1) {
    return sorted[0]
  }

  const weights = sorted.map((_, rank) => Math.exp(-RECENCY_DECAY * rank))
  const totalWeight = weights.reduce((acc, w) => acc + w, 0)

  const rawU = rng()
  const clampedU = Number.isFinite(rawU) ? Math.min(Math.max(rawU, 0), 1 - Number.EPSILON) : 0
  let threshold = clampedU * totalWeight

  for (let i = 0; i < sorted.length; i++) {
    threshold -= weights[i]
    if (threshold <= 0) {
      return sorted[i]
    }
  }

  return sorted[sorted.length - 1]
}

export function recommendPostForPosition(
  field: TerrainField,
  posts: readonly HomePostRecord[],
  pos: { readonly x: number; readonly z: number },
  opts: RecommendOptions = {}
): RecommendationResult | null {
  if (field.peaks.length === 0 || posts.length === 0) {
    return null
  }

  const endRanked = rankPeaksByDistance(field.peaks, pos)
  const endNearest = endRanked[0]
  const endSecond = endRanked[1]

  let mode: 'saddle-intersection' | 'nearest-peak' = 'nearest-peak'
  let matchedTags: readonly string[] = [endNearest.peak.tag]
  let anchorPeak: TagPeak = endNearest.peak
  let pool: HomePostRecord[] = []

  if (opts.startPos) {
    const startNearest = rankPeaksByDistance(field.peaks, opts.startPos)[0]
    const startPosts = posts.filter((post) => post.tags.includes(startNearest.peak.tag))

    if (startPosts.length > 0) {
      anchorPeak = startNearest.peak

      // Prefer a post bridging the starting peak tag and the resting peak (or saddle) tag
      const candidateEndPeaks: TagPeak[] = []
      if (endNearest.peak.tag !== startNearest.peak.tag) {
        candidateEndPeaks.push(endNearest.peak)
      }
      if (
        endSecond &&
        endSecond.peak.tag !== startNearest.peak.tag &&
        endNearest.dist > 0 &&
        endSecond.dist <= SADDLE_RATIO * endNearest.dist
      ) {
        candidateEndPeaks.push(endSecond.peak)
      }

      for (const destPeak of candidateEndPeaks) {
        const bridged = startPosts.filter((post) => post.tags.includes(destPeak.tag))
        if (bridged.length > 0) {
          mode = 'saddle-intersection'
          matchedTags = [startNearest.peak.tag, destPeak.tag]
          pool = bridged
          break
        }
      }

      if (pool.length === 0) {
        mode = 'nearest-peak'
        matchedTags = [startNearest.peak.tag]
        pool = startPosts
      }
    }
  }

  // Resting-only fallback (when startPos is omitted or start peak has zero matching posts)
  if (pool.length === 0) {
    anchorPeak = endNearest.peak
    const inSaddle =
      endSecond !== undefined &&
      endNearest.dist > 0 &&
      endSecond.dist <= SADDLE_RATIO * endNearest.dist

    if (inSaddle && endSecond) {
      const intersection = posts.filter(
        (post) => post.tags.includes(endNearest.peak.tag) && post.tags.includes(endSecond.peak.tag)
      )
      if (intersection.length > 0) {
        mode = 'saddle-intersection'
        matchedTags = [endNearest.peak.tag, endSecond.peak.tag]
        pool = intersection
      }
    }

    if (pool.length === 0) {
      pool = posts.filter((post) => post.tags.includes(endNearest.peak.tag))
      mode = 'nearest-peak'
      matchedTags = [endNearest.peak.tag]
    }
  }

  if (pool.length === 0) {
    return null
  }

  const filteredPool =
    opts.excludePostId && pool.length >= 2
      ? pool.filter((post) => post.id !== opts.excludePostId)
      : pool

  const effectivePool = filteredPool.length > 0 ? filteredPool : pool
  const post = sampleRecencyWeighted(effectivePool, opts.rng ?? Math.random)

  return {
    post,
    matchedTags,
    nearestPeak: anchorPeak,
    mode,
  }
}
