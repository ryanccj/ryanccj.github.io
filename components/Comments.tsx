'use client'

import { Comments as CommentsComponent } from 'pliny/comments/index.js'
import { useTheme } from 'next-themes'
import { useState } from 'react'
import siteMetadata from '@/data/siteMetadata'

export default function Comments({ slug }: { slug: string }) {
  const [loadComments, setLoadComments] = useState(false)
  const { theme, resolvedTheme } = useTheme()

  if (!siteMetadata.comments?.provider) {
    return null
  }

  const isDark = theme === 'dark' || resolvedTheme === 'dark'
  const commentsConfig =
    siteMetadata.comments.provider === 'giscus' && siteMetadata.comments.giscusConfig
      ? {
          ...siteMetadata.comments,
          giscusConfig: {
            ...siteMetadata.comments.giscusConfig,
            theme: isDark
              ? siteMetadata.comments.giscusConfig.darkTheme
              : siteMetadata.comments.giscusConfig.theme,
          },
        }
      : siteMetadata.comments

  return (
    <>
      {loadComments ? (
        <div className="rounded-xl border border-paper-border bg-paper-surface p-5 text-left dark:border-onedark-border dark:bg-[#22272e] sm:p-6">
          <CommentsComponent commentsConfig={commentsConfig} slug={slug} />
        </div>
      ) : (
        <button onClick={() => setLoadComments(true)}>Load Comments</button>
      )}
    </>
  )
}
