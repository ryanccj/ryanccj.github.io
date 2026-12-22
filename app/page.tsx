import { sortPosts, allCoreContent } from 'pliny/utils/contentlayer.js'
import { allBlogs, allPapers } from 'contentlayer/generated'
import { buildHomeTopographyData } from '@/lib/home/data'
import type { ClassicPostSummary } from '@/lib/home/types'
import Main from './Main'

export default async function Page() {
  const sortedBlogs = sortPosts(allBlogs)
  const coreBlogs = allCoreContent(sortedBlogs)
  const classicPosts: ClassicPostSummary[] = coreBlogs.map((post) => ({
    slug: post.slug,
    date: post.date,
    title: post.title,
    summary: post.summary,
    tags: post.tags ?? [],
  }))

  const topography = buildHomeTopographyData(allBlogs, allPapers, {
    isProduction: process.env.NODE_ENV === 'production',
  })

  return <Main topography={topography} classicPosts={classicPosts} />
}
