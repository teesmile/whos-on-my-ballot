import { branchFiles } from './branch-files'
import type { Updates } from './updates'
import { feedXml, fill, type Filled, latestJson, listPage, nonePage, onePage, sitemapXml } from './updates-html'

/**
 * Answers for everything under /updates/ (owner, 26 Dec 2026): the list, each update, the feed, the sitemap, and the newest
 * four for the home page's card. It reads updates.json from the repository's `updates` branch and puts it into the page's
 * frame, which was built with the site. Vercel keeps each answer for a minute, and the reader keeps the last good copy in case
 * GitHub stops answering. api/updates.ts runs it as a Vercel Function; no platform import here, so the tests can call it directly.
 */
export const updatesFile = branchFiles('updates', { hold: 15_000, old: true })
const KEEP = 'public, max-age=0, s-maxage=60, stale-while-revalidate=600, stale-if-error=86400'

const answer = (body: string, type: string, status = 200, cache = KEEP) => new Response(body, { status, headers: { 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': cache } })

export async function readUpdates(get: typeof fetch = fetch): Promise<Updates> {
  const data = JSON.parse(await updatesFile(get, 'updates')) as Partial<Updates>
  return { updated: data.updated ?? '', list: data.list ?? [] }
}

/** `frame` is the built page with the marks still in it (scripts/postbuild.mjs). */
export async function updatesPage(req: Request, frame: string, get: typeof fetch = fetch, now = new Date()): Promise<Response> {
  const url = new URL(req.url)
  const what = url.searchParams.get('page') ?? (url.pathname.replace(/^\/updates\/|\/$/g, '') || 'list')
  let data: Updates
  try {
    data = await readUpdates(get)
  }
  catch (e) {
    console.error('updates:', e instanceof Error ? e.message : e)
    if (what === 'latest') return answer('{"list":[]}', 'application/json', 502, 'no-store')
    const down: Filled = { ...nonePage(), title: 'Updates', top: '<h1>Updates</h1><p class="lead">The updates didn’t load. Try again in a minute.</p>' }
    return answer(fill(frame, down), 'text/html', 503, 'no-store')
  }
  if (what === 'latest') return answer(latestJson(data), 'application/json')
  if (what === 'feed' || what === 'feed.xml') return answer(feedXml(data), 'application/rss+xml')
  if (what === 'sitemap' || what === 'sitemap.xml') return answer(sitemapXml(data, now), 'application/xml')
  const n = what === 'list' ? 1 : Number(/^page-([2-9]|[1-9]\d+)$/.exec(what)?.[1])
  const page = n ? listPage(data, now, n) : onePage(data, what)
  return page ? answer(fill(frame, page), 'text/html') : answer(fill(frame, nonePage()), 'text/html', 404)
}
