// Puts updates on the Updates pages, puts them right and takes them down (owner, 26 Dec 2026). They are in updates.json on the
// repository's `updates` branch and every change is a commit there, so the pages have it within a minute or so and anyone can
// see what was said, and when. An update that breaks a rule (src/lib/updates.ts) is refused with the reasons.
//
//   node scripts/updates.mjs list 20                         the newest 20, with their addresses
//   node scripts/updates.mjs add new.json --publish          one update, or a list of them: { "topic", "title", "text": [..],
//                                                            "means"?, "sources": [{ "name", "url" }], "links"?: [{ "text", "href" }] }
//   node scripts/updates.mjs fix <address> new.json --publish    changes the fields given, and the page says when it was updated
//                                                            (--wording when only the words change and not what they say)
//   node scripts/updates.mjs drop <address> --why "not confirmed" --publish
//   node scripts/updates.mjs email --subject "..." --intro "..." --top "<address>, <address>" --publish
//                                                            this evening's email: its own words, and which updates come first
//   node scripts/updates.mjs pages "peter obi"               this site's pages about a name, a state or a race, to link to
//
// Without --publish it only checks. --dir <folder> practises on files in a folder (serve them with UPDATES_DIR=<folder> pnpm
// start), with --now to pretend it is another moment. The address and the time are filled in when they are left out.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

import { dayOf, dayText, newestFirst, problemsOf, timeText, todays } from '../src/lib/updates.ts'
import { onSite, readTime, SITE, Stop, stop, withFiles } from './branch.mjs'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const BRANCH = 'updates'
const FILE = 'updates.json'

const plain = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()
/** The address made from a headline: whole words, up to 70 letters. */
const slugOf = (title) => {
  let out = ''
  for (const w of plain(title).split(' ')) if (`${out}-${w}`.length <= 71) out += `${out ? '-' : ''}${w}`; else break
  return out
}
const SMALL = new Set(['the', 'and', 'for', 'with', 'from', 'that', 'this', 'over', 'into', 'says', 'will', 'has', 'have', 'its', 'was', 'are', 'ahead', 'before', 'after', '2027'])
const tellTale = t => new Set(plain(t).split(' ').filter(w => w.length > 2 && !SMALL.has(w)))
/** An update already up whose headline is about the same thing. */
function twin(u, list, now) {
  const mine = tellTale(u.title)
  return list.find((o) => {
    if (o.slug === u.slug || now.getTime() - new Date(o.at).getTime() > 5 * 86_400_000) return false
    const theirs = tellTale(o.title)
    const both = [...mine].filter(w => theirs.has(w)).length
    return both >= 4 && both / Math.min(mine.size, theirs.size) >= 0.7
  })
}

// ---------------------------------------------------------------- this site's own pages

const data = rel => JSON.parse(fs.readFileSync(path.join(ROOT, 'data/generated', rel), 'utf8'))
const slugged = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
const FIXED = { '/': 'Find your ballot', '/election-day/': 'Election day: dates, times and what to bring', '/results/': 'Results', '/about/': 'About this site', '/about/find-your-polling-unit/': 'How to find your polling unit', '/about/photo-credits/': 'Photo credits', '/about/state-assembly-wards/': 'Which wards make up each State Assembly seat', '/send-photo/': 'Send a candidate’s photo', '/corrections/': 'Corrections', '/updates/': 'All updates' }
let known
/** Every page an update may link to, with what it is about. */
function pages() {
  if (known) return known
  known = new Map(Object.entries(FIXED))
  for (const s of data('geo/states.json')) known.set(`/state/${s.code}/`, `${s.name}: find your polling unit`)
  for (const f of ['jan-2027', 'feb-2027']) {
    for (const r of data(`races/${f}.json`)) {
      known.set(`/race/${r.id}/`, `${r.office}, ${[r.name, r.state].filter(Boolean).join(', ') || 'Nigeria'}: every candidate`)
      if (r.office === 'governor') known.set(`/results/governor/${slugged(r.state)}/`, `Governor of ${r.state}: results`)
      for (const c of r.candidates) if (c.candidate.name) known.set(`/c/${c.id}/`, `${c.candidate.name}, ${c.party}, ${r.office}, ${[r.name, r.state].filter(Boolean).join(', ') || 'Nigeria'}`)
    }
  }
  return known
}

function find(text) {
  const want = plain(text).split(' ')
  const hits = [...pages()].filter(([href, about]) => { const t = plain(`${about} ${href}`); return want.every(w => t.includes(w)) })
  if (!hits.length) return [`No page of this site is about ${text}.`]
  return [...hits.slice(0, 25).map(([href, about]) => `${href}   ${about}`), ...hits.length > 25 ? [`and ${hits.length - 25} more: say more words`] : []]
}

// ---------------------------------------------------------------- the commands

const read = (tree) => {
  const f = path.join(tree, FILE)
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : { updated: '', list: [] }
}
function write(tree, list, now) {
  fs.writeFileSync(path.join(tree, FILE), `${JSON.stringify({ updated: now.toISOString(), list: newestFirst(list) }, null, 1)}\n`)
}
const from = file => JSON.parse(fs.readFileSync(file === '-' ? 0 : file ?? stop('Which file?'), 'utf8'))
const FIELDS = ['slug', 'at', 'changed', 'topic', 'title', 'text', 'means', 'sources', 'links']
/** The site's own quotation marks and apostrophes, whichever were typed. */
const curly = t => t.replace(/(^|[\s([])"/g, '$1“').replace(/"/g, '”').replace(/(^|[\s([])'(?=\S)/g, '$1‘').replace(/'/g, '’').trim()
/** The fields in one order, whatever order they were typed in, and nothing else. */
function tidy(u) {
  const words = { ...u, title: curly(u.title ?? ''), text: (u.text ?? []).map(curly), ...u.means ? { means: curly(u.means) } : {}, ...u.links ? { links: u.links.map(l => ({ text: curly(l.text ?? ''), href: l.href })) } : {} }
  return Object.fromEntries(FIELDS.filter(k => words[k] !== undefined && !((k === 'means' || k === 'links') && !words[k]?.length)).map(k => [k, words[k]]))
}

function wrongWith(u, list, now, again) {
  const out = problemsOf(u, list.filter(o => o !== u), now)
  for (const l of u.links ?? []) if (!pages().has(l.href.replace(/#.*$/, ''))) out.push(`This site has no page at ${l.href}. Look for one with: node scripts/updates.mjs pages "<name>"`)
  const same = !again && twin(u, list, now)
  if (same) out.push(`This looks like an update that is already up, /updates/${same.slug}/ (${same.title}). Put that one right with "fix", or add --again if it really is news`)
  return out
}

function add(file, opt, now) {
  const news = [from(file)].flat()
  if (!news.length) stop('There is no update in that file')
  return withFiles(BRANCH, opt, (tree) => {
    const { list } = read(tree)
    const made = []
    const wrong = []
    for (const n of news) {
      const u = tidy({ ...n, slug: n.slug ?? slugOf(n.title ?? ''), at: n.at ? new Date(readTime(n.at, now)).toISOString() : now.toISOString() })
      const why = wrongWith(u, [...made, ...list], now, opt.again)
      if (why.length) wrong.push(`Not put up: ${u.title ?? 'an update without a headline'}`, ...why.map(w => `- ${w}.`))
      else made.unshift(u)
    }
    if (!made.length) stop(...wrong)
    write(tree, [...made, ...list], now)
    return {
      message: made.length === 1 ? `${made[0].topic}: ${made[0].title}` : `${made.length} updates: ${made.map(u => u.title).join('; ')}`.slice(0, 300),
      say: [...made.map(u => `${opt.publish ? 'Up' : 'Good to go up'}: ${u.title}\n  ${SITE}/updates/${u.slug}/`), ...wrong],
      check: { address: `/updates/${made[0].slug}/`, has: async r => r.ok },
    }
  })
}

function fix(slug, file, opt, now) {
  const change = from(file)
  return withFiles(BRANCH, opt, (tree) => {
    const { list } = read(tree)
    const old = list.find(u => u.slug === slug) ?? stop(`There is no update at /updates/${slug}/`)
    const u = tidy({ ...old, ...change, slug: old.slug, at: old.at, changed: opt.wording ? old.changed : now.toISOString() })
    const wrong = wrongWith(u, list.filter(o => o !== old), now, true)
    if (wrong.length) stop(`Not changed: ${old.title}`, ...wrong.map(w => `- ${w}.`))
    write(tree, list.map(o => o === old ? u : o), now)
    return { message: `Put right: ${u.title}`, say: [`${opt.publish ? 'Put right' : 'Good to go'}: ${u.title}\n  ${SITE}/updates/${u.slug}/`], check: { address: `/updates/${u.slug}/`, has: async r => (await r.text()).includes(u.title.replace(/&/g, '&amp;')) } }
  })
}

function drop(slug, opt, now) {
  if (!opt.why?.trim()) stop('Say why, with --why "..."')
  return withFiles(BRANCH, opt, (tree) => {
    const { list } = read(tree)
    const old = list.find(u => u.slug === slug) ?? stop(`There is no update at /updates/${slug}/`)
    write(tree, list.filter(u => u !== old), now)
    return { message: `Taken down: ${old.title} (${opt.why.trim()})`, say: [`Taken down: ${old.title}`], check: { address: '/api/updates/latest/', has: async r => !(await r.text()).includes(`/updates/${slug}/`) } }
  })
}

function email(opt, now) {
  const top = [...new Set((opt.top ?? '').split(',').map(s => s.trim().replace(/^.*\/updates\/|\/$/g, '')).filter(Boolean))]
  const words = { date: dayOf(now), ...opt.subject ? { subject: curly(opt.subject) } : {}, ...opt.intro ? { intro: curly(opt.intro) } : {}, ...top.length ? { top } : {} }
  const all = `${words.subject ?? ''}\n${words.intro ?? ''}`
  const wrong = [
    ...words.subject && words.subject.length > 90 ? ['The subject is longer than 90 letters'] : [],
    ...words.intro && words.intro.split(/\s+/).length > 60 ? ['The opening is longer than 60 words'] : [],
    .../[\u2013\u2014]/.test(all) ? ['Plain hyphens only, no long dashes'] : [],
    ...top.length > 5 ? ['Five updates at most come first'] : [],
    ...!words.subject && !words.intro && !top.length ? ['Give a --subject, an --intro, the --top updates or all of them'] : [],
  ]
  if (wrong.length) stop('Not kept.', ...wrong.map(w => `- ${w}.`))
  return withFiles(BRANCH, opt, (tree) => {
    const today = new Set(todays(read(tree), words.date).map(u => u.slug))
    const missing = top.filter(slug => !today.has(slug))
    if (missing.length) stop('Not kept.', ...missing.map(slug => `- No update of today has the address ${slug}.`))
    fs.writeFileSync(path.join(tree, 'email.json'), `${JSON.stringify(words, null, 1)}\n`)
    return { message: `Evening email for ${words.date}`, say: [`The email for ${dayText(words.date)} is ready${opt.publish ? '' : ' to be kept'}.`] }
  })
}

const show = (n, opt) => withFiles(BRANCH, { ...opt, publish: false }, (tree) => {
  const { list } = read(tree)
  return { say: list.length ? newestFirst(list).slice(0, n).map(u => `${dayOf(u.at)} ${timeText(u.at).padStart(8)}  ${u.topic.padEnd(10)} ${u.title}\n    ${u.slug}`) : ['No updates yet.'] }
})

export async function main(argv, now = new Date()) {
  const { values: opt, positionals: [command, ...rest] } = parseArgs({
    args: argv, allowPositionals: true,
    options: { why: { type: 'string' }, subject: { type: 'string' }, intro: { type: 'string' }, top: { type: 'string' }, dir: { type: 'string' }, now: { type: 'string' }, publish: { type: 'boolean' }, again: { type: 'boolean' }, wording: { type: 'boolean' } },
  })
  if (opt.dir && opt.publish) stop('--dir practises and --publish puts it online: one or the other')
  if (opt.now && !opt.dir) stop('--now is for practice, with --dir')
  if (opt.now) now = new Date(readTime(opt.now, now))
  if (command === 'pages') return find(rest.join(' ') || stop('About what?'))
  const done = command === 'list' ? show(Number(rest[0] ?? 15), opt)
    : command === 'add' ? add(rest[0], opt, now)
      : command === 'fix' ? fix(rest[0] ?? stop('Which update?'), rest[1], opt, now)
        : command === 'drop' ? drop(rest[0] ?? stop('Which update?'), opt, now)
          : command === 'email' ? email(opt, now)
            : stop('Say what to do: list, add, fix, drop, email or pages. The top of scripts/updates.mjs has an example of each.')
  if (done.message && opt.publish) {
    const s = done.check && await onSite(done.check.address, done.check.has)
    if (done.check) done.say.push(s === null ? 'Published, but the site had not picked it up after 3 minutes.' : `On the site after ${s} seconds.`)
  }
  else if (done.message && !opt.dir) done.say.push('Only a check: nothing is published without --publish.')
  return done.say
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    console.log((await main(process.argv.slice(2))).join('\n'))
  }
  catch (e) {
    if (!(e instanceof Stop) && !(e instanceof SyntaxError)) throw e
    console.log(e.message)
    process.exitCode = 1
  }
}
