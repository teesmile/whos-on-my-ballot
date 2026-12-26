import type { Metadata } from 'next'

import { Subscribe } from '@/components/Subscribe'
import { pageMeta } from '@/lib/seo'
import { FEED_PATH, MARK } from '@/lib/updates-html'

/**
 * The frame of every Updates page (owner, 26 Dec 2026). It is built with the site, with marks where the words go, and
 * scripts/postbuild.mjs takes it out of the site's files; the function behind /updates/ (api/updates.ts) fills the marks with
 * the newest updates when somebody opens a page. So an update needs no build, and every page has the same header, menu, email
 * box and footer as the rest of the site.
 */
export const metadata: Metadata = {
  ...pageMeta({ title: MARK.title, path: MARK.path, description: MARK.description }),
  alternates: { canonical: MARK.path, types: { 'application/rss+xml': [{ url: FEED_PATH, title: 'Who’s on my ballot? updates' }] } },
}

export default function UpdatesFrame() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: MARK.graph }} />
      <div className="up">
        <div className="up-top">{MARK.top}</div>
        <Subscribe />
        <div className="up-rest">{MARK.rest}</div>
      </div>
    </>
  )
}
