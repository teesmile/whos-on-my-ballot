import { branchFiles } from './branch-files'

/**
 * The other end of the live count (owner, 26 Dec 2026): hands the page the newest results file from the repository's `results`
 * branch. Vercel keeps each answer for a few seconds (many visitors, one question) and goes on giving the last good one if
 * GitHub stops answering. api/results.ts runs it as a Vercel Function.
 */
const files = branchFiles('results')
/** The only files there are: a race's, the Governor tab's, and one with no figures in it that shows the way is clear. */
const FILE = /^(?:president|governor|check|governor\/[a-z]+(?:-[a-z]+)*)$/
/** Fresh for 15 seconds, then renewed behind the scenes, and for a day in place of an error. */
const KEEP = 'public, max-age=0, s-maxage=15, stale-while-revalidate=30, stale-if-error=86400'

const json = (body: string, cache: string, status = 200) => new Response(body, { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': cache } })

export async function resultsFeed(req: Request, get: typeof fetch = fetch): Promise<Response> {
  const url = new URL(req.url)
  const file = url.searchParams.get('race') ?? url.pathname.replace(/^\/api\/results\/|\/$/g, '')
  if (!FILE.test(file)) return json('{}', 'public, s-maxage=3600', 404)
  try {
    return json(await files(get, file), KEEP)
  }
  catch (e) {
    console.error('results, by branch:', e instanceof Error ? e.message : e)
    return json('{}', 'no-store', 502)
  }
}
