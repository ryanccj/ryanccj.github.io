import test from 'node:test'
import assert from 'node:assert/strict'
import { recommendPostForPosition } from './recommender'
import type { HomePostRecord, TagPeak, TerrainField } from './types'

function makeSyntheticField(peaks: TagPeak[]): TerrainField {
  return {
    seed: 1,
    domainRadius: 10,
    peaks,
    visualHeightAt: () => 0,
    physicsPotentialAt: () => 0,
    gradientAt: () => ({ dx: 0, dz: 0 }),
  }
}

function makePost(id: string, date: string, tags: string[]): HomePostRecord {
  const [source, slug] = id.split(':') as ['blog' | 'paper', string]
  return {
    id,
    source,
    slug,
    href: source === 'blog' ? `/blog/${slug}` : `/papers/${slug}`,
    title: `Title ${id}`,
    date,
    timestampMs: Date.parse(date),
    summary: `Summary for ${id}`,
    tags,
  }
}

const peakLLM: TagPeak = {
  tag: 'llm',
  label: 'LLM',
  count: 10,
  rank: 0,
  x: -2,
  z: 0,
  height: 3.4,
  sigma: 1.5,
}

const peakSystems: TagPeak = {
  tag: 'systems',
  label: 'Systems',
  count: 7,
  rank: 1,
  x: 2,
  z: 0,
  height: 2.8,
  sigma: 1.4,
}

const peakNotes: TagPeak = {
  tag: 'notes',
  label: 'Notes',
  count: 3,
  rank: 2,
  x: 0,
  z: 6,
  height: 1.8,
  sigma: 1.2,
}

// Covers: HOME-B2a
test('recommendPostForPosition anchors to startPos nearest tag (bridging to destination tag when possible) and supports resting-only saddle intersection', () => {
  const field = makeSyntheticField([peakLLM, peakSystems, peakNotes])
  const posts: HomePostRecord[] = [
    makePost('paper:2026/vllm-engine', '2026-09-10T00:00:00.000Z', ['llm', 'systems']),
    makePost('blog:2026/llm-only', '2026-09-20T00:00:00.000Z', ['llm']),
    makePost('blog:2026/systems-only', '2026-09-15T00:00:00.000Z', ['systems']),
    makePost('blog:2026/notes-only', '2026-09-25T00:00:00.000Z', ['notes']),
  ]

  // Start near LLM (-2, 0), roll all the way to Systems (2, 0) -> bridges LLM + Systems
  const bridged = recommendPostForPosition(
    field,
    posts,
    { x: 2, z: 0 },
    { startPos: { x: -2, z: 0 }, rng: () => 0 }
  )
  assert.ok(bridged !== null)
  assert.equal(bridged.mode, 'saddle-intersection')
  assert.equal(bridged.post.id, 'paper:2026/vllm-engine')
  assert.deepEqual(bridged.matchedTags, ['llm', 'systems'])
  assert.ok(bridged.post.tags.includes('llm'))

  // Start near LLM (-2, 0), roll far away to Notes (0, 6) where NO LLM+Notes post exists
  // MUST still return a post containing 'llm' (start tag), NOT 'notes-only'
  const anchored = recommendPostForPosition(
    field,
    posts,
    { x: 0, z: 6 },
    { startPos: { x: -2, z: 0 }, rng: () => 0 }
  )
  assert.ok(anchored !== null)
  assert.equal(anchored.mode, 'nearest-peak')
  assert.equal(anchored.nearestPeak.tag, 'llm')
  assert.deepEqual(anchored.matchedTags, ['llm'])
  assert.ok(anchored.post.tags.includes('llm'))

  // Without startPos: position (-0.4, 0) in saddle between LLM and Systems -> saddle-intersection
  const saddleRec = recommendPostForPosition(field, posts, { x: -0.4, z: 0 }, { rng: () => 0 })
  assert.ok(saddleRec !== null)
  assert.equal(saddleRec.mode, 'saddle-intersection')
  assert.equal(saddleRec.post.id, 'paper:2026/vllm-engine')
  assert.deepEqual(saddleRec.matchedTags, ['llm', 'systems'])
  assert.equal(saddleRec.nearestPeak.tag, 'llm')

  // Saddle without any shared post falls back to nearest-peak ('llm')
  const disjointPosts: HomePostRecord[] = [
    makePost('blog:2026/llm-only', '2026-09-20T00:00:00.000Z', ['llm']),
    makePost('blog:2026/systems-only', '2026-09-15T00:00:00.000Z', ['systems']),
  ]
  const fallbackRec = recommendPostForPosition(
    field,
    disjointPosts,
    { x: -0.4, z: 0 },
    { rng: () => 0 }
  )
  assert.ok(fallbackRec !== null)
  assert.equal(fallbackRec.mode, 'nearest-peak')
  assert.equal(fallbackRec.post.id, 'blog:2026/llm-only')
  assert.deepEqual(fallbackRec.matchedTags, ['llm'])
})

// Covers: HOME-B2b
test('recommendPostForPosition applies recency-biased weighting and avoids repeating excludePostId when pool >= 2', () => {
  const field = makeSyntheticField([peakLLM])
  const posts: HomePostRecord[] = [
    makePost('blog:2026/newest', '2026-10-01T00:00:00.000Z', ['llm']),
    makePost('blog:2025/middle', '2025-05-01T00:00:00.000Z', ['llm']),
    makePost('blog:2023/older', '2023-03-01T00:00:00.000Z', ['llm']),
    makePost('blog:2021/oldest', '2021-01-01T00:00:00.000Z', ['llm']),
  ]

  // Deterministic uniform quantile grid in [0, 1)
  const counts = new Map<string, number>()
  const samples = 100
  for (let i = 0; i < samples; i++) {
    const u = (i + 0.5) / samples
    const rec = recommendPostForPosition(field, posts, { x: -2, z: 0 }, { rng: () => u })
    assert.ok(rec !== null)
    counts.set(rec.post.id, (counts.get(rec.post.id) ?? 0) + 1)
  }

  const newestCount = counts.get('blog:2026/newest') ?? 0
  const middleCount = counts.get('blog:2025/middle') ?? 0
  const olderCount = counts.get('blog:2023/older') ?? 0
  const oldestCount = counts.get('blog:2021/oldest') ?? 0
  assert.ok(
    newestCount > middleCount && middleCount > olderCount && olderCount > oldestCount,
    `Expected strictly decreasing recency counts, got newest=${newestCount}, middle=${middleCount}, older=${olderCount}, oldest=${oldestCount}`
  )

  // Immediate repeat avoidance when pool >= 2
  const avoided = recommendPostForPosition(
    field,
    posts,
    { x: -2, z: 0 },
    { excludePostId: 'blog:2026/newest', rng: () => 0 }
  )
  assert.ok(avoided !== null)
  assert.notEqual(avoided.post.id, 'blog:2026/newest')
  assert.equal(avoided.post.id, 'blog:2025/middle')

  // Single-item pool still returns the sole post even if excludePostId matches it
  const soloRec = recommendPostForPosition(
    field,
    [posts[0]],
    { x: -2, z: 0 },
    { excludePostId: 'blog:2026/newest', rng: () => 0 }
  )
  assert.ok(soloRec !== null)
  assert.equal(soloRec.post.id, 'blog:2026/newest')
})

// Covers: HOME-B2c
test('recommendPostForPosition returns null when peaks or matching posts are empty', () => {
  const emptyField = makeSyntheticField([])
  const posts = [makePost('blog:2026/newest', '2026-10-01T00:00:00.000Z', ['llm'])]

  assert.equal(recommendPostForPosition(emptyField, posts, { x: 0, z: 0 }), null)

  const field = makeSyntheticField([peakNotes])
  assert.equal(recommendPostForPosition(field, [], { x: 0, z: 6 }), null)
  assert.equal(recommendPostForPosition(field, posts, { x: 0, z: 6 }), null)
})
