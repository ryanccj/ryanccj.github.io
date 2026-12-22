import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildTerrainField,
  computeTerrainMaxHeightBound,
  MAX_SHADER_PEAKS,
  MIN_PEAK_HEIGHT,
  MAX_PEAK_HEIGHT,
} from './topography'
import type { TagStat } from './types'

function makeSampleTags(count: number): TagStat[] {
  return Array.from({ length: count }, (_, idx) => ({
    tag: `tag-${String(idx + 1).padStart(2, '0')}`,
    label: `Tag ${idx + 1}`,
    count: Math.max(1, count - idx),
  }))
}

// Covers: HOME-A2a
test('buildTerrainField is deterministic per seed, distinct across seeds, caps at 32 peaks, scales monotonically via log1p, enforces spacing, and handles empty tags', () => {
  const tags = makeSampleTags(12)
  const fieldA1 = buildTerrainField(tags, 42)
  const fieldA2 = buildTerrainField(tags, 42)
  const fieldB = buildTerrainField(tags, 999)

  // Deterministic for identical seed
  assert.deepEqual(fieldA1.peaks, fieldA2.peaks)

  // Distinct layout for different seeds
  const totalShift = fieldA1.peaks.reduce(
    (acc, peak, i) => acc + Math.hypot(peak.x - fieldB.peaks[i].x, peak.z - fieldB.peaks[i].z),
    0
  )
  assert.ok(
    totalShift > 1.0,
    `Expected distinct peak coordinates across seeds, got shift=${totalShift}`
  )

  // Monotonic height compression matching log1p formula
  const maxCount = Math.max(...tags.map((t) => t.count))
  for (let i = 0; i < fieldA1.peaks.length; i++) {
    const peak = fieldA1.peaks[i]
    const expectedHeight =
      MIN_PEAK_HEIGHT +
      (MAX_PEAK_HEIGHT - MIN_PEAK_HEIGHT) * (Math.log1p(peak.count) / Math.log1p(maxCount))
    assert.ok(Math.abs(peak.height - expectedHeight) < 1e-9)
    if (i > 0) {
      assert.ok(fieldA1.peaks[i - 1].height >= peak.height)
    }
    const radialDist = Math.hypot(peak.x, peak.z)
    assert.ok(radialDist <= fieldA1.domainRadius * 0.8 + 1e-6)
  }

  // Enforced minimum inter-peak spacing & ring-ridge valley spread (top summits don't clump at origin)
  let minPairDist = Infinity
  for (let i = 0; i < fieldA1.peaks.length; i++) {
    for (let j = i + 1; j < fieldA1.peaks.length; j++) {
      const d = Math.hypot(
        fieldA1.peaks[i].x - fieldA1.peaks[j].x,
        fieldA1.peaks[i].z - fieldA1.peaks[j].z
      )
      if (d < minPairDist) minPairDist = d
    }
  }
  assert.ok(minPairDist > 0.75, `Expected spaced peaks, got minPairDist=${minPairDist}`)
  const avgTopRadial =
    fieldA1.peaks.slice(0, 4).reduce((acc, p) => acc + Math.hypot(p.x, p.z), 0) / 4
  assert.ok(
    avgTopRadial >= fieldA1.domainRadius * 0.28,
    `Expected top summits arranged on an organic ring-ridge rather than clumped at origin, got avgTopRadial=${avgTopRadial}`
  )

  // Cap at MAX_SHADER_PEAKS = 32 taking highest-count tags + dynamic max height bound > every peak
  const manyTags = makeSampleTags(40)
  const capped = buildTerrainField(manyTags, 123)
  assert.equal(capped.peaks.length, MAX_SHADER_PEAKS)
  assert.equal(capped.peaks[0].tag, 'tag-01')
  assert.equal(capped.peaks[MAX_SHADER_PEAKS - 1].tag, 'tag-32')
  const maxBound = computeTerrainMaxHeightBound(capped)
  for (const peak of capped.peaks) {
    assert.ok(
      maxBound > capped.visualHeightAt(peak.x, peak.z),
      `Expected maxBound (${maxBound}) > peak visual height (${capped.visualHeightAt(peak.x, peak.z)})`
    )
  }

  // Non-finite counts or domainRadius never produce NaN
  const nonFiniteField = buildTerrainField(
    [
      { tag: 'inf', label: 'Inf', count: Number.POSITIVE_INFINITY },
      { tag: 'nan', label: 'NaN', count: Number.NaN },
      { tag: 'valid', label: 'Valid', count: 3 },
    ],
    77,
    Number.POSITIVE_INFINITY
  )
  assert.equal(nonFiniteField.peaks.length, 1)
  assert.ok(Number.isFinite(nonFiniteField.domainRadius))
  assert.ok(Number.isFinite(nonFiniteField.peaks[0].height))
  assert.ok(Number.isFinite(nonFiniteField.visualHeightAt(0, 0)))

  // Empty tags safety (no NaN)
  const empty = buildTerrainField([], 7)
  assert.deepEqual(empty.peaks, [])
  assert.equal(empty.visualHeightAt(0, 0), 0)
  assert.equal(empty.visualHeightAt(5, -3), 0)
  const gEmpty = empty.gradientAt(0, 0)
  assert.ok(Number.isFinite(gEmpty.dx) && Number.isFinite(gEmpty.dz))
  assert.equal(gEmpty.dx, 0)
  assert.equal(gEmpty.dz, 0)
})

// Covers: HOME-A2b
test('buildTerrainField analytical gradientAt matches central finite differences of physicsPotentialAt, visualHeightAt omits rim, and perimeter gradients point inward', () => {
  const tags = makeSampleTags(8)
  const field = buildTerrainField(tags, 2026)

  const samplePoints: Array<[number, number]> = [
    [0, 0],
    [1.25, -2.1],
    [-3.4, 2.8],
    [field.peaks[0].x + 0.35, field.peaks[0].z - 0.2],
    [field.domainRadius * 0.85, 0],
    [0, -field.domainRadius * 0.92],
    [field.domainRadius * 0.68, field.domainRadius * 0.68],
  ]

  const eps = 1e-5
  for (const [x, z] of samplePoints) {
    const grad = field.gradientAt(x, z)
    const numDx =
      (field.physicsPotentialAt(x + eps, z) - field.physicsPotentialAt(x - eps, z)) / (2 * eps)
    const numDz =
      (field.physicsPotentialAt(x, z + eps) - field.physicsPotentialAt(x, z - eps)) / (2 * eps)

    assert.ok(
      Math.abs(grad.dx - numDx) < 1e-3,
      `dx mismatch at (${x},${z}): analytical=${grad.dx}, numerical=${numDx}`
    )
    assert.ok(
      Math.abs(grad.dz - numDz) < 1e-3,
      `dz mismatch at (${x},${z}): analytical=${grad.dz}, numerical=${numDz}`
    )
  }

  // Visual height omits outer confining rim while physics potential includes it near domainRadius
  const rimR = field.domainRadius * 0.96
  const visRim = field.visualHeightAt(rimR, 0)
  const physRim = field.physicsPotentialAt(rimR, 0)
  assert.ok(
    physRim > visRim + 0.1,
    `Expected physicsPotentialAt (${physRim}) > visualHeightAt (${visRim}) at rim`
  )

  // Outer perimeter negative gradient (downhill direction) points inward toward origin
  const perimeterAngles = [0, Math.PI / 4, Math.PI / 2, Math.PI, -Math.PI * 0.75]
  for (const angle of perimeterAngles) {
    const px = Math.cos(angle) * (field.domainRadius * 0.98)
    const pz = Math.sin(angle) * (field.domainRadius * 0.98)
    const g = field.gradientAt(px, pz)
    // Downhill direction is (-g.dx, -g.dz); radial outward vector is (px, pz).
    // Dot product (-g · p) must be < 0 (meaning g · p > 0) so downhill pushes inward.
    const radialDot = g.dx * px + g.dz * pz
    assert.ok(
      radialDot > 0,
      `Expected inward downhill force at angle ${angle}, got g·p=${radialDot}`
    )
  }
})
