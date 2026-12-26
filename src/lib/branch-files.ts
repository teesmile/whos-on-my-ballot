/**
 * Reads the newest files of one of the repository's data branches, for the functions that hand them out: `results` for the
 * count (count-feed.ts) and `updates` for the Updates pages (updates-feed.ts). Every change to either is a commit there.
 * GitHub's own copy of a branch's file can be five minutes old, so this asks which commit the branch is at (always current)
 * and reads the file as of that commit. No platform import here, so the tests can call it directly.
 */
const REPO = 'teesmile/whos-on-my-ballot'
const RAW = `https://raw.githubusercontent.com/${REPO}`

/** The commit a branch is at. Git's own list of branches, which GitHub never answers from a cache. */
async function newest(get: typeof fetch, branch: string): Promise<string> {
  const r = await get(`https://github.com/${REPO}.git/info/refs?service=git-upload-pack`, { signal: AbortSignal.timeout(4000), cache: 'no-store' })
  const commit = r.ok ? new RegExp(`([0-9a-f]{40}) refs/heads/${branch}\\n`).exec(await r.text())?.[1] : undefined
  if (!commit) throw new Error(`no commit for ${branch} (${r.status})`)
  return commit
}

/** A file at a commit or a branch: its text, or "{}" where there is none yet. */
async function read(get: typeof fetch, at: string, file: string): Promise<string> {
  const r = await get(`${RAW}/${at}/${file}.json`, { signal: AbortSignal.timeout(4000), cache: 'no-store' })
  if (r.status === 404) return '{}'
  if (!r.ok) throw new Error(`${file} (${r.status})`)
  const text = await r.text()
  JSON.parse(text) // never pass on half a file
  return text
}

export interface Reader {
  (get: typeof fetch, file: string): Promise<string>
  /** Starts again with nothing in memory, for the tests. */
  forget: () => void
}

/**
 * A reader for one branch. It keeps the files of the newest commit in memory and asks which commit is the newest each time, or
 * at most once in `hold` milliseconds. When that way fails it reads the branch by name, at most five minutes old. When GitHub
 * doesn't answer at all it throws, or gives the last copy it had if `old` ones will do: news may be an hour old, a count may not.
 */
export function branchFiles(branch: string, { hold = 0, old = false }: { hold?: number, old?: boolean } = {}): Reader {
  let commit = ''
  let asked = 0
  let files = new Map<string, string>()
  const had = new Map<string, string>()
  const reader = async (get: typeof fetch, file: string) => {
    try {
      const now = Date.now()
      if (!commit || now - asked >= hold) {
        const newer = await newest(get, branch)
        if (newer !== commit) files = new Map()
        commit = newer
        asked = now
      }
      const at = commit
      const kept = files.get(file)
      if (kept !== undefined) return kept
      const text = await read(get, at, file)
      if (commit === at) files.set(file, text)
      had.set(file, text)
      return text
    }
    catch (e) {
      console.error(`${branch}:`, e instanceof Error ? e.message : e)
    }
    try {
      return await read(get, branch, file)
    }
    catch (e) {
      const last = had.get(file)
      if (!old || last === undefined) throw e
      return last
    }
  }
  return Object.assign(reader, { forget: () => { commit = ''; asked = 0; files = new Map(); had.clear() } })
}
