// What the two tools that write to a data branch share (scripts/count.mjs to `results`, scripts/updates.mjs to `updates`): the
// branch's files as they are now, one commit for each change, and the wait until the site has it.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
export const SITE = process.env.WOOB_SITE ?? 'https://whosonmyballot.ng'
const AUTHOR = ['-c', 'user.name=teesmile', '-c', 'user.email=191696523+teesmile@users.noreply.github.com']

/** A reason to stop that is said in words, without a trace. */
export class Stop extends Error {}
export const stop = (...lines) => { throw new Stop(lines.join('\n')) }

/** A time as people write it, in Nigeria, as a full one: "21:42" is today's, or yesterday's if today's is still to come. */
export function readTime(text, now) {
  const iso = d => `${new Date(d.getTime() + 3_600_000).toISOString().slice(0, 16)}:00+01:00`
  if (!text) return iso(now)
  const t = /^(?:(.*?)[ T,]+)?(\d{1,2})[:.](\d{2})(?::\d{2})?\s*(am|pm)?(?:\+01:00)?$/i.exec(text.trim())
  if (!t) return text
  const [, day, h, m, half] = t
  const hour = half ? Number(h) % 12 + (half.toLowerCase() === 'pm' ? 12 : 0) : Number(h)
  const clock = `${String(hour).padStart(2, '0')}:${m}:00+01:00`
  const today = iso(now).slice(0, 10)
  if (!day) {
    const at = new Date(`${today}T${clock}`)
    return at.getTime() > now.getTime() + 5 * 60_000 ? iso(new Date(at.getTime() - 86_400_000)) : `${today}T${clock}`
  }
  const d = /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : (() => {
    const p = /^(\d{1,2}) ([a-z]{3})[a-z]*(?: (\d{4}))?$/i.exec(day.replace(/^[a-z]+day,? /i, ''))
    const month = p ? 'janfebmaraprmayjunjulaugsepoctnovdec'.indexOf(p[2].toLowerCase()) / 3 + 1 : 0
    return month >= 1 ? `${p[3] ?? today.slice(0, 4)}-${String(month).padStart(2, '0')}-${p[1].padStart(2, '0')}` : ''
  })()
  return d ? `${d}T${clock}` : text
}

class GitStop extends Error {}
function git(cwd, ...args) {
  try {
    return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  }
  catch (e) {
    throw new GitStop(String(e.stderr || e.message).trim())
  }
}

/** Runs `change` on the files of a data branch as it is now, or of a folder, and keeps what it changed if asked to. */
export function withFiles(branch, { dir, publish }, change) {
  if (dir) {
    fs.mkdirSync(dir, { recursive: true })
    return change(path.resolve(dir))
  }
  for (let tries = 1; ; tries++) {
    const tree = fs.mkdtempSync(path.join(os.tmpdir(), `${branch}-`))
    try {
      const [commit] = git(ROOT, 'ls-remote', 'origin', `refs/heads/${branch}`).split('\t')
      git(ROOT, 'fetch', '--quiet', '--no-write-fetch-head', 'origin', branch)
      git(ROOT, 'worktree', 'add', '--quiet', '--detach', '--force', tree, commit)
      // GitHub's run checks out only a part of the repository, and a new worktree would leave out the same files
      if (git(ROOT, 'config', '--default', 'false', '--get', 'core.sparseCheckout') === 'true') git(tree, 'sparse-checkout', 'disable')
      const done = change(tree)
      if (!publish || !done.message) return done
      git(tree, 'add', '--all')
      if (!git(tree, 'status', '--porcelain')) return done
      git(tree, ...AUTHOR, 'commit', '--quiet', '--message', done.message)
      git(tree, 'push', '--quiet', 'origin', `HEAD:refs/heads/${branch}`)
      return done
    }
    catch (e) {
      if (!(e instanceof GitStop)) throw e
      // Someone else published in between, or the line dropped: read the branch again and make the change to that.
      if (tries === 10) stop(`${publish ? 'Not published, and nothing has changed on the site' : `The ${branch} branch can't be read`}: GitHub didn't answer or wouldn't take it, 10 times.`, e.message)
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200 + Math.random() * 500 * tries)
    }
    finally {
      try { git(ROOT, 'worktree', 'remove', '--force', tree) } catch { fs.rmSync(tree, { recursive: true, force: true }) }
    }
  }
}

/** Asks the site itself until it has the change, so "published" means people can see it. The seconds it took, or null. */
export async function onSite(address, has) {
  const from = Date.now()
  while (Date.now() - from < 180_000) {
    try {
      const r = await fetch(`${SITE}${address}`, { cache: 'no-store' })
      if (r.ok && await has(r)) return Math.round((Date.now() - from) / 1000)
    }
    catch { /* try again */ }
    await new Promise(done => setTimeout(done, 3000))
  }
  return null
}
