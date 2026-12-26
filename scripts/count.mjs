// Puts figures on the results pages, takes them down and records INEC's declaration (owner, 26 Dec 2026). The files are on the
// repository's `results` branch and every change is a commit there, so anyone can see what was shown, when, and from whom; the
// pages have it within a minute. A set of figures that doesn't add up, or misses a party, is refused with the reason.
//
//   node scripts/count.mjs parties president                      the parties a set of figures needs
//   node scripts/count.mjs put president Kano "APC 1,234 ADC 1,230 ... total valid 9,999" --from "Channels TV" --at 21:42 --official
//   node scripts/count.mjs put president Nigeria "..." ...         the final figures INEC reads out for the whole country
//   node scripts/count.mjs put governor Kano "..." ...             the whole state at once; --lga Nassarawa for one LGA
//   node scripts/count.mjs drop president Kano --why "wrong state"
//   node scripts/count.mjs winner president APC --from INEC --at "2027-01-20 04:10"
//   node scripts/count.mjs show president
//
// --official says that the figures were officially announced and are on an official page or handle, and nothing goes up without
// it: not a party's, an agent's or an observer group's count, and not a station's own. Publishing a result that is known to be false, or that differs from the
// signed certificate of return, is an offence (Electoral Act 2026, section 124(4)); INEC asks that no private count be
// published and the pages say that a figure isn't final until INEC declares the result.
//
// Nothing is kept without --publish, which commits, pushes and waits until the site has it. --dir <folder> practises instead,
// on files in a folder (serve them with RESULTS_DIR=<folder> pnpm start), with --now to pretend it is another moment. --link
// gives the page or video the figures are from; --file reads them from a file ("-" for what is piped in). Times are Nigerian:
// 21:42, "9:42 PM", "17 Jan 21:42" or a full date. --as-announced lets through totals that don't match the votes, only for when
// INEC itself read them out that way; the commit then says so.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

import { hasFigures, problems, readFigures, standing, timeProblems, validVotes } from '../src/lib/count.ts'
import { placeName } from '../src/lib/names.ts'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const SITE = process.env.COUNT_SITE ?? 'https://whosonmyballot.ng'
const AUTHOR = ['-c', 'user.name=teesmile', '-c', 'user.email=191696523+teesmile@users.noreply.github.com']
const OFFICES = { president: { file: 'jan-2027', date: '2027-01-16', title: 'President' }, governor: { file: 'feb-2027', date: '2027-02-06', title: 'Governor' } }

const data = rel => JSON.parse(fs.readFileSync(path.join(ROOT, 'data/generated', rel), 'utf8'))
const n = x => x.toLocaleString('en-GB')
const plain = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '')
const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
class Stop extends Error {}
const stop = (...lines) => { throw new Stop(lines.join('\n')) }

/** Finds a place by name, or stops with the names that begin the same way. */
function findPlace(list, name, kind, where = '') {
  const want = { abuja: 'fct', fctabuja: 'fct', nassarawa: 'nasarawa' }[plain(name)] ?? plain(name)
  const near = list.filter(p => plain(p.name).startsWith(want.slice(0, 2))).map(p => placeName(p.name))
  return list.find(p => plain(p.name) === want) ?? stop(`No ${kind} called ${name}${where}.${near.length ? ` There is ${near.join(', ')}.` : ''}`)
}
const findState = name => findPlace(data('geo/states.json'), name, 'state')
const findLga = (state, name) => findPlace(data(`geo/${state.code}.json`).lgas, name, 'LGA', ` in ${placeName(state.name)}`)

/** The race, who is on its ballot, and its results file. */
function findRace(office, state) {
  const o = OFFICES[office] ?? stop('The race is president or governor')
  const all = data(`races/${o.file}.json`)
  const race = all.find(r => r.office === office && (office === 'president' || r.state === state.name))
  if (!race) stop(`${placeName(state.name)} has no governorship election on 6 February`)
  const byBallot = [...race.candidates].sort((a, b) => a.ballot_position - b.ballot_position)
  const { hours } = data('election-day.json')
  return {
    key: office === 'president' ? 'president' : `governor/${slug(state.name)}`,
    title: office === 'president' ? 'President' : `Governor of ${placeName(state.name)}`,
    closed: new Date(`${o.date}T${hours.close}:00+01:00`),
    /** The places that make up the whole, and what they are called. */
    places: office === 'president' ? data('geo/states.json') : data(`geo/${state.code}.json`).lgas,
    unit: office === 'president' ? 'states' : 'LGAs',
    order: byBallot.map(c => c.party),
    names: Object.fromEntries(byBallot.filter(c => c.party_name).map(c => [c.party_name, c.party])),
    on: { parties: byBallot.filter(c => c.candidate.name).map(c => c.party), unnamed: byBallot.filter(c => !c.candidate.name).map(c => c.party) },
  }
}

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

// ---------------------------------------------------------------- where the files are

class GitStop extends Error {}
function git(cwd, ...args) {
  try {
    return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  }
  catch (e) {
    throw new GitStop(String(e.stderr || e.message).trim())
  }
}

/** Runs `change` on the files of the results branch as it is now, or of a folder, and keeps what it changed if asked to. */
function withFiles({ dir, publish }, change) {
  if (dir) {
    fs.mkdirSync(dir, { recursive: true })
    return change(path.resolve(dir))
  }
  for (let tries = 1; ; tries++) {
    const tree = fs.mkdtempSync(path.join(os.tmpdir(), 'results-'))
    try {
      const [commit] = git(ROOT, 'ls-remote', 'origin', 'refs/heads/results').split('\t')
      git(ROOT, 'fetch', '--quiet', '--no-write-fetch-head', 'origin', 'results')
      git(ROOT, 'worktree', 'add', '--quiet', '--detach', '--force', tree, commit)
      // GitHub's run checks out only a part of the repository, and a new worktree would leave out the same files
      if (git(ROOT, 'config', '--default', 'false', '--get', 'core.sparseCheckout') === 'true') git(tree, 'sparse-checkout', 'disable')
      const done = change(tree)
      if (!publish || !done.message) return done
      git(tree, 'add', '--all')
      if (!git(tree, 'status', '--porcelain')) return done
      git(tree, ...AUTHOR, 'commit', '--quiet', '--message', done.message)
      git(tree, 'push', '--quiet', 'origin', 'HEAD:refs/heads/results')
      return done
    }
    catch (e) {
      if (!(e instanceof GitStop)) throw e
      // Someone else published in between, or the line dropped: read the branch again and make the change to that.
      if (tries === 10) stop(`${publish ? 'Not published, and nothing has changed on the site' : 'The results branch can\'t be read'}: GitHub didn't answer or wouldn't take it, 10 times.`, e.message)
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200 + Math.random() * 500 * tries)
    }
    finally {
      try { git(ROOT, 'worktree', 'remove', '--force', tree) } catch { fs.rmSync(tree, { recursive: true, force: true }) }
    }
  }
}

const load = (tree, key) => {
  const f = path.join(tree, `${key}.json`)
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : { updated: '', places: {} }
}

function save(tree, race, rc, now) {
  rc.updated = now.toISOString()
  const write = (key, body) => {
    const f = path.join(tree, `${key}.json`)
    fs.mkdirSync(path.dirname(f), { recursive: true })
    fs.writeFileSync(f, `${JSON.stringify(body, null, 1)}\n`)
  }
  write(race.key, rc)
  if (race.key === 'president') return
  // the Governor tab's file: every state with a figure, and the party declared there
  const states = {}
  for (const s of data('geo/states.json')) {
    const one = load(tree, `governor/${slug(s.name)}`)
    if (hasFigures(one) || one.winner) states[s.code] = one.winner ? { winner: one.winner.party } : {}
  }
  write('governor', { updated: rc.updated, states })
}

// ---------------------------------------------------------------- the commands

/** What a set of figures is for: one state or LGA, by its code, or a whole race, without one. */
function findTarget(office, stateName, opt) {
  if (office === 'president' && /^(?:all of )?nigeria$/i.test(stateName ?? '')) return { race: findRace(office), where: 'all of Nigeria', skip: ['Nigeria'] }
  const state = findState(stateName ?? stop('Which state?'))
  const race = findRace(office, state)
  if (office === 'president') return { race, code: state.code, where: placeName(state.name), skip: [state.name] }
  const lga = opt.lga && findLga(state, opt.lga)
  return lga ? { race, code: lga.code, where: `${placeName(lga.name)} LGA`, skip: [state.name, lga.name, 'LGA'] } : { race, where: 'the whole state', skip: [state.name] }
}

/** Once every place is in and the whole race has been announced too: whether the two agree, party by party. */
function compare(rc, race) {
  if (!rc.whole || Object.keys(rc.places).length < race.places.length) return []
  const sum = Object.fromEntries(standing({ ...rc, whole: undefined }).rows.map(r => [r.party, r.votes]))
  const off = race.order.filter(p => (sum[p] ?? 0) !== (rc.whole.votes[p] ?? 0)).map(p => `${p} ${n(sum[p] ?? 0)} against ${n(rc.whole.votes[p] ?? 0)}`)
  return [off.length ? `The ${race.places.length} ${race.unit} on the site add up to something else than the final figures for the whole: ${off.join(', ')}. The page shows the final ones.` : `The ${race.places.length} ${race.unit} on the site add up to the same.`]
}

function put(office, stateName, text, opt, now) {
  const { race, code, where, skip } = findTarget(office, stateName, opt)
  const read = readFigures(text, race.order, race.names, skip)
  const f = { votes: read.votes }
  for (const k of ['rejected', 'accredited', 'registered']) if (read[k] !== undefined) f[k] = read[k]
  f.source = (opt.from ?? '').trim()
  if (opt.link) f.link = opt.link.trim()
  f.at = readTime(opt.at, now)
  const wrong = [...read.problems, ...problems(f, read, race.on, race.closed, now, opt['as-announced'])]
  if (!opt.official) wrong.push('Nobody has said that these figures were officially announced. Tick the box for it on the form, or add --official. A party\'s, an agent\'s, an observer group\'s or a station\'s own count can\'t go up')
  if (wrong.length) stop(`Not kept: ${race.title}, ${where}.`, ...wrong.map(w => `- ${w}.`))
  const sum = validVotes(f)
  const odd = read.valid !== sum ? ` (the total read out was ${n(read.valid)}, and the votes add up to ${n(sum)})` : ''
  return withFiles(opt, (tree) => {
    const rc = load(tree, race.key)
    const was = code ? rc.places[code] : rc.whole
    if (code) rc.places[code] = f
    else rc.whole = f
    rc.places = Object.fromEntries(Object.entries(rc.places).sort(([a], [b]) => a.localeCompare(b)))
    save(tree, race, rc, now)
    const changed = was ? race.order.filter(p => was.votes[p] !== f.votes[p]).map(p => `${p} ${n(was.votes[p] ?? 0)} -> ${n(f.votes[p] ?? 0)}`) : []
    return {
      race, rc, message: `${race.title}: ${where}${was ? ' corrected' : ''}, from ${f.source}${odd}`,
      say: [
        `${race.title}, ${where}: ${n(sum)} valid votes for ${Object.keys(f.votes).length} parties, from ${f.source}. ${odd ? `Kept as announced${odd}.` : 'They add up.'}`,
        ...was ? [changed.length ? `It replaces the earlier figures: ${changed.join(', ')}.` : 'The votes are the same as before.'] : [],
        ...code ? [`${Object.keys(rc.places).length} in so far.`] : [],
        ...compare(rc, race),
      ],
    }
  })
}

function drop(office, stateName, opt, now) {
  const { race, code, where } = findTarget(office, stateName, opt)
  return withFiles(opt, (tree) => {
    const rc = load(tree, race.key)
    if (code ? !rc.places[code] : !rc.whole) stop(`${race.title}: there are no figures for ${where}`)
    if (code) delete rc.places[code]
    else delete rc.whole
    save(tree, race, rc, now)
    return { race, rc, message: `${race.title}: ${where} taken down${opt.why ? ` (${opt.why})` : ''}`, say: [`${race.title}, ${where}: taken down.`] }
  })
}

function winner(office, rest, opt, now) {
  const state = office === 'governor' ? findState(rest.shift() ?? stop('Which state?')) : null
  const race = findRace(office, state)
  const party = (rest[0] ?? '').trim().toUpperCase()
  if (party !== 'NONE' && !race.on.parties.includes(party)) stop(`${party || 'Nothing'} is not a party with a candidate for ${race.title}`)
  const d = { party, source: (opt.from ?? '').trim(), ...opt.link ? { link: opt.link.trim() } : {}, at: readTime(opt.at, now) }
  const wrong = party === 'NONE' ? [] : [...d.source ? [] : ['No source named'], ...timeProblems(d.at, race.closed, now)]
  if (wrong.length) stop(`Not kept: ${race.title}.`, ...wrong.map(w => `- ${w}.`))
  return withFiles(opt, (tree) => {
    const rc = load(tree, race.key)
    if (party === 'NONE') delete rc.winner
    else rc.winner = d
    save(tree, race, rc, now)
    const say = party === 'NONE'
      ? [`${race.title}: no winner is shown.`]
      : [`${race.title}: shown as declared by INEC for ${party}.`, ...rc.whole ? [] : [`INEC's final figures for ${office === 'president' ? 'all of Nigeria' : 'the whole state'} aren't up yet. Put them up too, so the page shows exactly what was declared.`]]
    return { race, rc, message: party === 'NONE' ? `${race.title}: declaration taken down` : `${race.title}: INEC declared ${party} the winner`, say }
  })
}

function show(office, stateName, opt) {
  const race = findRace(office, office === 'governor' ? findState(stateName ?? stop('Which state?')) : null)
  return withFiles({ ...opt, publish: false }, (tree) => {
    const rc = load(tree, race.key)
    const left = race.places.filter(p => !rc.places[p.code]).map(p => placeName(p.name))
    if (!hasFigures(rc)) return { say: [`${race.title}: no figures yet.`] }
    const { valid, rows } = standing(rc)
    return {
      say: [
        `${race.title}: ${rc.whole ? 'the whole race' : `${Object.keys(rc.places).length} in`}, ${n(valid)} valid votes${rc.winner ? `, INEC declared ${rc.winner.party}` : ''}.`,
        ...rows.map(r => `${r.party.padEnd(5)}${n(r.votes).padStart(12)}${`${(100 * r.share).toFixed(1)}%`.padStart(8)}   a quarter in ${r.quarters}`),
        ...left.length ? [`Still to come: ${left.join(', ')}.`] : [],
      ],
    }
  })
}

/** Asks the site itself until it has this version, so "published" means people can see it. */
async function waitForSite(key, updated) {
  const from = Date.now()
  while (Date.now() - from < 180_000) {
    try {
      const r = await fetch(`${SITE}/api/results/${key}/`, { cache: 'no-store' })
      if (r.ok && (await r.json()).updated === updated) return Math.round((Date.now() - from) / 1000)
    }
    catch { /* try again */ }
    await new Promise(done => setTimeout(done, 3000))
  }
  return null
}

export async function main(argv, now = new Date()) {
  const { values: opt, positionals } = parseArgs({
    args: argv, allowPositionals: true,
    options: { from: { type: 'string' }, link: { type: 'string' }, at: { type: 'string' }, lga: { type: 'string' }, why: { type: 'string' }, file: { type: 'string' }, dir: { type: 'string' }, now: { type: 'string' }, publish: { type: 'boolean' }, official: { type: 'boolean' }, 'as-announced': { type: 'boolean' } },
  })
  const [command, office, ...rest] = positionals
  if (opt.dir && opt.publish) stop('--dir practises and --publish puts it online: one or the other')
  if (opt.now && !opt.dir) stop('--now is for practice, with --dir')
  if (opt.now) now = new Date(readTime(opt.now, now))
  let done
  if (command === 'parties') {
    const race = findRace(office, office === 'governor' ? findState(rest[0] ?? stop('Which state?')) : null)
    return [race.on.parties.join('\n')]
  }
  else if (command === 'put') {
    const text = opt.file ? fs.readFileSync(opt.file === '-' ? 0 : opt.file, 'utf8') : rest.slice(1).join(' ')
    done = put(office, rest[0], text, opt, now)
  }
  else if (command === 'drop') done = drop(office, rest[0], opt, now)
  else if (command === 'winner') done = winner(office, rest, opt, now)
  else if (command === 'show') done = show(office, rest[0], opt)
  else stop('Say what to do: put, drop, winner, show or parties. The top of scripts/count.mjs has an example of each.')
  if (done.message && opt.publish) {
    const s = await waitForSite(done.race.key, done.rc.updated)
    done.say.push(s === null ? 'Published, but the site had not picked it up after 3 minutes.' : `On the site after ${s} seconds: ${SITE}/results/${done.race.key === 'president' ? '' : `${done.race.key}/`}`)
  }
  else if (done.message && !opt.dir) done.say.push('Only a check: nothing is published without --publish.')
  return done.say
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    console.log((await main(process.argv.slice(2))).join('\n'))
  }
  catch (e) {
    if (!(e instanceof Stop)) throw e
    console.log(e.message)
    process.exitCode = 1
  }
}
