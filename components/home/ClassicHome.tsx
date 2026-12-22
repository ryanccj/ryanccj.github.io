import Link from '@/components/Link'
import Tag from '@/components/Tag'
import siteMetadata from '@/data/siteMetadata'
import type { ClassicPostSummary } from '@/lib/home/types'
import { formatDate } from 'pliny/utils/formatDate.js'
import NewsletterForm from 'pliny/ui/NewsletterForm.js'

const MAX_DISPLAY = 5

export interface ClassicHomeProps {
  readonly posts: readonly ClassicPostSummary[]
  readonly show3dSwitch?: boolean
  readonly onSwitchTo3d?: () => void
}

export default function ClassicHome({
  posts,
  show3dSwitch = false,
  onSwitchTo3d,
}: ClassicHomeProps) {
  return (
    <>
      <div className="divide-y divide-gray-200 dark:divide-gray-700">
        <div className="flex flex-wrap items-end justify-between gap-4 pb-8 pt-6">
          <div className="space-y-2 md:space-y-5">
            <h1 className="text-3xl font-extrabold leading-9 tracking-tight text-gray-900 dark:text-gray-100 sm:text-4xl sm:leading-10 md:text-6xl md:leading-14">
              Latest
            </h1>
            <p className="text-lg leading-7 text-gray-500 dark:text-gray-400">
              {siteMetadata.description}
            </p>
          </div>
          {show3dSwitch && onSwitchTo3d && (
            <div className="group relative">
              <button
                type="button"
                onClick={onSwitchTo3d}
                aria-label="Switch to interactive 3D terrain view"
                aria-describedby="tooltip-home-3d-view"
                className="inline-flex items-center gap-2 rounded-full border border-paper-border bg-paper-surface px-4 py-2 text-sm font-medium text-paper-body transition hover:border-paper-muted/70 hover:bg-paper-hover hover:text-paper-text dark:border-onedark-border dark:bg-onedark-elevated dark:text-onedark-body dark:hover:border-onedark-muted dark:hover:bg-onedark-hover dark:hover:text-onedark-text"
              >
                <span
                  className="inline-block h-2 w-2 rounded-full bg-[#ba985a] dark:bg-[#d7ba78]"
                  aria-hidden="true"
                />
                <span>3D View</span>
              </button>
              <span
                id="tooltip-home-3d-view"
                role="tooltip"
                className="pointer-events-none absolute right-0 top-full z-10 mt-2 whitespace-nowrap rounded-lg border border-paper-border bg-paper-bg/95 px-2.5 py-1 text-xs text-paper-body opacity-0 shadow-md backdrop-blur-md transition-opacity duration-150 group-focus-within:opacity-100 group-hover:opacity-100 dark:border-onedark-border dark:bg-onedark-elevated/95 dark:text-onedark-text"
              >
                Return to the interactive 3D topic terrain
              </span>
            </div>
          )}
        </div>
        <ul className="divide-y divide-gray-200 dark:divide-gray-700">
          {!posts.length && 'No posts found.'}
          {posts.slice(0, MAX_DISPLAY).map((post) => {
            const { slug, date, title, summary, tags } = post
            return (
              <li key={slug} className="py-12">
                <article>
                  <div className="space-y-2 xl:grid xl:grid-cols-[240px_minmax(0,1fr)] xl:items-baseline xl:gap-x-8 xl:space-y-0">
                    <dl>
                      <dt className="sr-only">Published on</dt>
                      <dd className="text-base font-medium leading-6 text-gray-500 dark:text-gray-400">
                        <time dateTime={date}>{formatDate(date, siteMetadata.locale)}</time>
                      </dd>
                    </dl>
                    <div className="min-w-0 space-y-5">
                      <div className="space-y-6">
                        <div>
                          <h2 className="text-2xl font-bold leading-8 tracking-tight">
                            <Link
                              href={`/blog/${slug}`}
                              className="text-gray-900 dark:text-gray-100"
                            >
                              {title}
                            </Link>
                          </h2>
                          <div className="flex flex-wrap">
                            {tags.map((tag) => (
                              <Tag key={tag} text={tag} pathPrefix="/blog/tags" />
                            ))}
                          </div>
                        </div>
                        <div className="prose max-w-none text-gray-500 dark:text-gray-400">
                          {summary}
                        </div>
                      </div>
                      <div className="text-base font-medium leading-6">
                        <Link
                          href={`/blog/${slug}`}
                          className="text-primary-500 hover:text-primary-600 dark:hover:text-primary-400"
                          aria-label={`Read more: "${title}"`}
                        >
                          Read more &rarr;
                        </Link>
                      </div>
                    </div>
                  </div>
                </article>
              </li>
            )
          })}
        </ul>
      </div>
      {posts.length > MAX_DISPLAY && (
        <div className="flex justify-end text-base font-medium leading-6">
          <Link
            href="/blog"
            className="text-primary-500 hover:text-primary-600 dark:hover:text-primary-400"
            aria-label="All posts"
          >
            All Posts &rarr;
          </Link>
        </div>
      )}
      {siteMetadata.newsletter?.provider && (
        <div className="flex items-center justify-center pt-4">
          <NewsletterForm />
        </div>
      )}
    </>
  )
}
