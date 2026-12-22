import test from 'node:test'
import assert from 'node:assert/strict'
import { buildHomeTopographyData } from './data'

// Covers: HOME-A1a
test('buildHomeTopographyData merges blogs and papers, normalizes & deduplicates tags, preserves canonical hrefs, and sorts deterministically', () => {
  const blogs = [
    {
      slug: '2026/frontier-lab',
      title: 'How to Land a Job at a Frontier Lab',
      date: '2026-08-15T00:00:00.000Z',
      summary: 'Career advice for AI researchers',
      tags: ['AI Systems', 'ai-systems', 'LLM'],
      draft: false,
    },
    {
      slug: '2025/python-internals',
      title: 'Python Internals',
      date: '2025-05-10T00:00:00.000Z',
      summary: 'Deep dive into CPython',
      tags: ['Python', 'ai systems'],
      draft: false,
    },
  ]

  const papers = [
    {
      slug: '2026/flash-attention-3',
      title: 'FlashAttention-3 Notes',
      date: '2026-09-01T00:00:00.000Z',
      summary: 'Kernel optimizations for Hopper GPUs',
      tags: ['LLM', 'GPU Kernels'],
      draft: false,
    },
    {
      slug: '2024/attention-is-all',
      title: 'Attention Is All You Need',
      date: '2024-01-12T00:00:00.000Z',
      summary: 'Foundational transformer paper',
      tags: ['llm', 'Deep Learning'],
      draft: false,
    },
  ]

  const result = buildHomeTopographyData(blogs, papers, { isProduction: true })

  // Posts sorted descending by date
  assert.deepEqual(
    result.posts.map((p) => p.id),
    [
      'paper:2026/flash-attention-3',
      'blog:2026/frontier-lab',
      'blog:2025/python-internals',
      'paper:2024/attention-is-all',
    ]
  )

  // Canonical routes preserved
  assert.equal(result.posts[0].href, '/papers/2026/flash-attention-3')
  assert.equal(result.posts[1].href, '/blog/2026/frontier-lab')
  assert.equal(result.posts[0].source, 'paper')
  assert.equal(result.posts[1].source, 'blog')

  // Per-post tags deduplicated and slugified
  assert.deepEqual(result.posts[1].tags, ['ai-systems', 'llm'])

  // Tags sorted descending by count, tie-breaking ascending by tag slug
  // llm: 3, ai-systems: 2, deep-learning: 1, gpu-kernels: 1, python: 1
  assert.deepEqual(result.tags, [
    { tag: 'llm', label: 'LLM', count: 3 },
    { tag: 'ai-systems', label: 'AI Systems', count: 2 },
    { tag: 'deep-learning', label: 'Deep Learning', count: 1 },
    { tag: 'gpu-kernels', label: 'GPU Kernels', count: 1 },
    { tag: 'python', label: 'Python', count: 1 },
  ])
})

// Covers: HOME-A1b
test('buildHomeTopographyData excludes drafts in production, includes drafts in dev, handles empty tags and strips whitespace', () => {
  const blogs = [
    {
      slug: '2026/draft-post',
      title: 'Unpublished Draft',
      date: '2026-10-01T00:00:00.000Z',
      summary: 'Secret draft',
      tags: ['DraftOnlyTag', 'LLM'],
      draft: true,
    },
    {
      slug: '2026/no-tags',
      title: 'Untitled Thoughts',
      date: '2026-07-01T00:00:00.000Z',
      summary: '',
      tags: [],
      draft: false,
    },
    {
      slug: '2026/blank-tags',
      title: 'Whitespace Tags',
      date: '2026-06-01T00:00:00.000Z',
      tags: ['   ', '', '  Systems  '],
      draft: false,
    },
  ]

  const papers = [
    {
      slug: '2026/draft-paper',
      title: 'Draft Paper',
      date: '2026-10-02T00:00:00.000Z',
      tags: ['PaperDraft'],
      draft: true,
    },
  ]

  const prod = buildHomeTopographyData(blogs, papers, { isProduction: true })
  assert.equal(prod.posts.length, 2)
  assert.deepEqual(
    prod.posts.map((p) => p.slug),
    ['2026/no-tags', '2026/blank-tags']
  )
  assert.deepEqual(prod.tags, [{ tag: 'systems', label: 'Systems', count: 1 }])
  assert.equal(prod.posts[0].summary, '')
  assert.deepEqual(prod.posts[0].tags, [])
  assert.deepEqual(prod.posts[1].tags, ['systems'])

  const dev = buildHomeTopographyData(blogs, papers, { isProduction: false })
  assert.equal(dev.posts.length, 4)
  assert.ok(dev.tags.some((t) => t.tag === 'draftonlytag'))
  assert.ok(dev.tags.some((t) => t.tag === 'paperdraft'))
})
