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

/** A reader for one branch. It keeps the files of the newest commit in memory, and falls back to the branch by name, at most
 *  five minutes old. It throws when neither way works. */
export function branchFiles(branch: string): (get: typeof fetch, file: string) => Promise<string> {
  let last: { commit: string, files: Map<string, string> } = { commit: '', files: new Map() }
  return async (get, file) => {
    try {
      const commit = await newest(get, branch)
      if (commit !== last.commit) last = { commit, files: new Map() }
      const kept = last.files.get(file)
      if (kept !== undefined) return kept
      const text = await read(get, commit, file)
      if (last.commit === commit) last.files.set(file, text)
      return text
    }
    catch (e) {
      console.error(`${branch}:`, e instanceof Error ? e.message : e)
    }
    return read(get, branch, file)
  }
}
