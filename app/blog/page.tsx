import ListLayout from '@/layouts/ListLayoutWithTags'
import { allCoreContent, sortPosts } from 'pliny/utils/contentlayer.js'
import { allBlogs } from 'contentlayer/generated'
import { genPageMetadata } from 'app/seo'
import blogTagData from 'app/blog-tag-data.json'
import { POSTS_PER_PAGE } from '@/layouts/listPagination'

const BLOG_SUBTITLE = 'Longer thoughts, lessons, and stories written out in full.'

export const metadata = genPageMetadata({
  title: 'Blog',
  description: BLOG_SUBTITLE,
})

export default function BlogPage() {
  const posts = allCoreContent(sortPosts(allBlogs))
  const pageNumber = 1
  const initialDisplayPosts = posts.slice(
    POSTS_PER_PAGE * (pageNumber - 1),
    POSTS_PER_PAGE * pageNumber
  )
  const pagination = {
    currentPage: pageNumber,
    totalPages: Math.ceil(posts.length / POSTS_PER_PAGE),
  }

  return (
    <ListLayout
      posts={posts}
      initialDisplayPosts={initialDisplayPosts}
      pagination={pagination}
      title="All Posts"
      subtitle={BLOG_SUBTITLE}
      tagCounts={blogTagData as Record<string, number>}
      tagBasePath="/blog/tags"
    />
  )
}
