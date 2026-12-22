import { slug as slugify } from 'github-slugger'
import type { HomePostRecord, HomeTopographyData, PostSource, TagStat } from './types'

export interface RawPostInput {
  readonly slug: string
  readonly title: string
  readonly date: string
  readonly summary?: string | null
  readonly tags?: readonly string[] | null
  readonly draft?: boolean | null
}

export interface BuildHomeTopographyOptions {
  readonly isProduction?: boolean
}

interface NormalizedEntry {
  readonly record: HomePostRecord
  readonly tagLabels: ReadonlyMap<string, string>
}

function normalizePosts(
  inputs: readonly RawPostInput[],
  source: PostSource,
  isProduction: boolean
): NormalizedEntry[] {
  const hrefPrefix = source === 'blog' ? '/blog/' : '/papers/'
  const entries: NormalizedEntry[] = []

  for (const raw of inputs) {
    if (isProduction && raw.draft === true) {
      continue
    }

    const uniqueTags: string[] = []
    const tagLabels = new Map<string, string>()

    if (Array.isArray(raw.tags)) {
      for (const rawTag of raw.tags) {
        if (typeof rawTag !== 'string') continue
        const trimmed = rawTag.trim()
        if (!trimmed) continue
        const normalized = slugify(trimmed)
        if (!normalized) continue
        if (!tagLabels.has(normalized)) {
          uniqueTags.push(normalized)
          tagLabels.set(normalized, trimmed)
        }
      }
    }

    const parsedTs = Date.parse(raw.date)
    const timestampMs = Number.isFinite(parsedTs) ? parsedTs : 0

    entries.push({
      record: {
        id: `${source}:${raw.slug}`,
        source,
        slug: raw.slug,
        href: `${hrefPrefix}${raw.slug}`,
        title: raw.title,
        date: raw.date,
        timestampMs,
        summary: typeof raw.summary === 'string' ? raw.summary : '',
        tags: uniqueTags,
      },
      tagLabels,
    })
  }

  return entries
}

export function buildHomeTopographyData(
  blogs: readonly RawPostInput[],
  papers: readonly RawPostInput[],
  options: BuildHomeTopographyOptions = {}
): HomeTopographyData {
  const isProduction = options.isProduction ?? process.env.NODE_ENV === 'production'

  const entries = [
    ...normalizePosts(blogs, 'blog', isProduction),
    ...normalizePosts(papers, 'paper', isProduction),
  ]

  // Sort posts descending by date (tie-break deterministically by id ascending)
  entries.sort((a, b) => {
    if (b.record.timestampMs !== a.record.timestampMs) {
      return b.record.timestampMs - a.record.timestampMs
    }
    return a.record.id.localeCompare(b.record.id)
  })

  const tagCounts = new Map<string, number>()
  const latestLabelByTag = new Map<string, string>()

  for (const entry of entries) {
    for (const tag of entry.record.tags) {
      tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1)
      if (!latestLabelByTag.has(tag)) {
        latestLabelByTag.set(tag, entry.tagLabels.get(tag) ?? tag)
      }
    }
  }

  const tags: TagStat[] = Array.from(tagCounts.entries())
    .map(([tag, count]) => ({
      tag,
      label: latestLabelByTag.get(tag) ?? tag,
      count,
    }))
    .sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count
      return a.tag.localeCompare(b.tag)
    })

  return {
    tags,
    posts: entries.map((entry) => entry.record),
  }
}
