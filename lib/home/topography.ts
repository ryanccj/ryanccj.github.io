import type { TagPeak, TagStat, TerrainField } from './types'

export const MAX_SHADER_PEAKS = 32
export const DEFAULT_DOMAIN_RADIUS = 10
export const MIN_PEAK_HEIGHT = 0.85
export const MAX_PEAK_HEIGHT = 3.6
export const RIM_INNER_RATIO = 0.76
export const RIM_STRENGTH = 0.85

/** Deterministic Mulberry32 PRNG producing floats in [0, 1). */
export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function buildTerrainField(
  tags: readonly TagStat[],
  seed: number,
  domainRadius = DEFAULT_DOMAIN_RADIUS
): TerrainField {
  const safeRadius =
    Number.isFinite(domainRadius) && domainRadius > 0 ? domainRadius : DEFAULT_DOMAIN_RADIUS
  const rimInner = RIM_INNER_RATIO * safeRadius

  const rimPotentialAt = (x: number, z: number): number => {
    const r = Math.hypot(x, z)
    if (r <= rimInner) return 0
    const excess = r - rimInner
    return RIM_STRENGTH * excess * excess
  }

  if (tags.length === 0) {
    return {
      seed,
      domainRadius: safeRadius,
      peaks: [],
      visualHeightAt: () => 0,
      physicsPotentialAt: (x, z) => rimPotentialAt(x, z),
      gradientAt: (x, z) => {
        const r = Math.hypot(x, z)
        if (r <= rimInner || r === 0) {
          return { dx: 0, dz: 0 }
        }
        const dRimDr = 2 * RIM_STRENGTH * (r - rimInner)
        return {
          dx: dRimDr * (x / r),
          dz: dRimDr * (z / r),
        }
      },
    }
  }

  // Sort deterministically by highest count (tie-break by tag asc) and cap at MAX_SHADER_PEAKS
  const cappedTags = [...tags]
    .filter((t) => Number.isFinite(t.count) && t.count > 0)
    .sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count
      return a.tag.localeCompare(b.tag)
    })
    .slice(0, MAX_SHADER_PEAKS)

  if (cappedTags.length === 0) {
    return buildTerrainField([], seed, safeRadius)
  }

  const rng = createSeededRng(seed)
  const maxCount = Math.max(1, cappedTags[0].count)
  const logDenominator = Math.log1p(maxCount) // >= ln(2) > 0
  const activeRadius = 0.78 * safeRadius
  const baseMinSpacing = Math.min(
    2.9,
    Math.max(1.35, (activeRadius * 1.52) / Math.sqrt(cappedTags.length))
  )

  const ringCount = Math.min(6, cappedTags.length)
  const ringBaseAngle = rng() * Math.PI * 2
  const peaks: TagPeak[] = []

  for (let rank = 0; rank < cappedTags.length; rank++) {
    const stat = cappedTags[rank]
    const weight = Math.log1p(stat.count) / logDenominator
    const height = MIN_PEAK_HEIGHT + (MAX_PEAK_HEIGHT - MIN_PEAK_HEIGHT) * weight
    const sigma = 0.96 + 0.44 * weight

    // Arrange prominent summits around an organic ring-ridge framing a central valley/saddles
    // so particles naturally descend inward between neighboring tag basins rather than solely outward.
    const isMajorRing = rank < ringCount && cappedTags.length >= 3
    const minRing = isMajorRing ? 0.34 * activeRadius : 0.22 * activeRadius
    const maxRing = isMajorRing ? 0.74 * activeRadius : 0.78 * activeRadius
    const sectorCenter = ringBaseAngle + (rank / Math.max(1, ringCount)) * Math.PI * 2
    const sectorJitter = ((Math.PI * 2) / Math.max(3, ringCount)) * 0.72

    let chosenX = 0
    let chosenZ = 0
    let found = false
    let bestFallbackDist = -1
    let fallbackX = 0
    let fallbackZ = 0

    let requiredSpacing = baseMinSpacing
    for (let pass = 0; pass < 6 && !found; pass++) {
      for (let attempt = 0; attempt < 90; attempt++) {
        const angle =
          isMajorRing && pass < 3
            ? sectorCenter + (rng() - 0.5) * sectorJitter
            : rng() * Math.PI * 2
        const u = rng()
        const r = Math.sqrt(minRing * minRing + u * (maxRing * maxRing - minRing * minRing))
        const candidateX = Math.cos(angle) * r
        const candidateZ = Math.sin(angle) * r

        let nearestDist = Infinity
        for (const existing of peaks) {
          const d = Math.hypot(candidateX - existing.x, candidateZ - existing.z)
          if (d < nearestDist) nearestDist = d
        }

        if (nearestDist > bestFallbackDist) {
          bestFallbackDist = nearestDist
          fallbackX = candidateX
          fallbackZ = candidateZ
        }

        if (nearestDist >= requiredSpacing) {
          chosenX = candidateX
          chosenZ = candidateZ
          found = true
          break
        }
      }
      requiredSpacing *= 0.86
    }

    if (!found) {
      chosenX = fallbackX
      chosenZ = fallbackZ
    }

    peaks.push({
      tag: stat.tag,
      label: stat.label,
      count: stat.count,
      rank,
      x: chosenX,
      z: chosenZ,
      height,
      sigma,
    })
  }

  const visualHeightAt = (x: number, z: number): number => {
    let total = 0
    for (let i = 0; i < peaks.length; i++) {
      const p = peaks[i]
      const dx = x - p.x
      const dz = z - p.z
      const invTwoSigmaSq = 1 / (2 * p.sigma * p.sigma)
      total += p.height * Math.exp(-(dx * dx + dz * dz) * invTwoSigmaSq)
    }
    return total
  }

  const physicsPotentialAt = (x: number, z: number): number => {
    return visualHeightAt(x, z) + rimPotentialAt(x, z)
  }

  const gradientAt = (x: number, z: number): { dx: number; dz: number } => {
    let gx = 0
    let gz = 0

    for (let i = 0; i < peaks.length; i++) {
      const p = peaks[i]
      const dx = x - p.x
      const dz = z - p.z
      const sigmaSq = p.sigma * p.sigma
      const contribution = p.height * Math.exp(-(dx * dx + dz * dz) / (2 * sigmaSq))
      const factor = -contribution / sigmaSq
      gx += factor * dx
      gz += factor * dz
    }

    const r = Math.hypot(x, z)
    if (r > rimInner && r > 0) {
      const dRimDr = 2 * RIM_STRENGTH * (r - rimInner)
      gx += dRimDr * (x / r)
      gz += dRimDr * (z / r)
    }

    return { dx: gx, dz: gz }
  }

  return {
    seed,
    domainRadius: safeRadius,
    peaks,
    visualHeightAt,
    physicsPotentialAt,
    gradientAt,
  }
}

/**
 * Computes a safe upper vertical bound above the highest overlapping Gaussian summit
 * so analytical ray-marching never starts below tall multi-peak summits.
 */
export function computeTerrainMaxHeightBound(field: TerrainField): number {
  let maxH = 0
  for (const peak of field.peaks) {
    const h = field.visualHeightAt(peak.x, peak.z)
    if (Number.isFinite(h) && h > maxH) {
      maxH = h
    }
  }
  return Math.max(4.5, maxH + 0.75)
}
