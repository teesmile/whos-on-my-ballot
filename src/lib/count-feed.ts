/**
 * The other end of the live count (owner, 26 Dec 2026): hands the page the newest results file from the repository's `results`
 * branch, where every change is a commit. GitHub's own copy of a branch's file can be five minutes old, so this asks which
 * commit the branch is at (always current) and reads the file as of that commit. Vercel keeps each answer for a few seconds
 * (many visitors, one question) and goes on giving the last good one if GitHub stops answering. api/results.ts runs it as a
 * Vercel Function; no platform import here, so the tests can call it directly.
 */
const REPO = 'teesmile/whos-on-my-ballot'
const BRANCH = 'results'
const RAW = `https://raw.githubusercontent.com/${REPO}`
/** The only files there are: a race's, the Governor tab's, and one with no figures in it that shows the way is clear. */
const FILE = /^(?:president|governor|check|governor\/[a-z]+(?:-[a-z]+)*)$/
/** Fresh for 15 seconds, then renewed behind the scenes, and for a day in place of an error. */
const KEEP = 'public, max-age=0, s-maxage=15, stale-while-revalidate=30, stale-if-error=86400'

let last: { commit: string, files: Map<string, string> } = { commit: '', files: new Map() }

const json = (body: string, cache: string, status = 200) => new Response(body, { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': cache } })

/** The commit the results branch is at. Git's own list of branches, which GitHub never answers from a cache. */
async function newest(get: typeof fetch): Promise<string> {
  const r = await get(`https://github.com/${REPO}.git/info/refs?service=git-upload-pack`, { signal: AbortSignal.timeout(4000), cache: 'no-store' })
  const commit = r.ok ? new RegExp(`([0-9a-f]{40}) refs/heads/${BRANCH}\\n`).exec(await r.text())?.[1] : undefined
  if (!commit) throw new Error(`no commit for ${BRANCH} (${r.status})`)
  return commit
}

/** A file at a commit or a branch: its text, or "{}" where the race has none yet. */
async function read(get: typeof fetch, at: string, file: string): Promise<string> {
  const r = await get(`${RAW}/${at}/${file}.json`, { signal: AbortSignal.timeout(4000), cache: 'no-store' })
  if (r.status === 404) return '{}'
  if (!r.ok) throw new Error(`${file} (${r.status})`)
  const text = await r.text()
  JSON.parse(text) // never pass on half a file
  return text
}

export async function resultsFeed(req: Request, get: typeof fetch = fetch): Promise<Response> {
  const url = new URL(req.url)
  const file = url.searchParams.get('race') ?? url.pathname.replace(/^\/api\/results\/|\/$/g, '')
  if (!FILE.test(file)) return json('{}', 'public, s-maxage=3600', 404)
  try {
    const commit = await newest(get)
    if (commit !== last.commit) last = { commit, files: new Map() }
    const kept = last.files.get(file)
    if (kept !== undefined) return json(kept, KEEP)
    const text = await read(get, commit, file)
    if (last.commit === commit) last.files.set(file, text)
    return json(text, KEEP)
  }
  catch (e) {
    console.error('results:', e instanceof Error ? e.message : e)
  }
  try {
    return json(await read(get, BRANCH, file), KEEP) // by the branch's name: at most five minutes old
  }
  catch (e) {
    console.error('results, by branch:', e instanceof Error ? e.message : e)
    return json('{}', 'no-store', 502)
  }
}
