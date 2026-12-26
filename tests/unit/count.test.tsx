import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { Count, STATES } from '../../src/components/Count'
import { ResultsBoard } from '../../src/components/Results'
import { type Figures, hasFigures, problems, type RaceCount, readFigures, standing, validVotes } from '../../src/lib/count'
import { resultsFeed } from '../../src/lib/count-feed'
import { boardText, leadText, noteText, percent, placeText, stations, statesText, when } from '../../src/lib/count-text'
import { presidentialRace, states } from '../../src/lib/data'

// Every figure here is made up by a rule (a party's place in the ballot times ten), so none can pass for a real one.
const race = presidentialRace()
const named = race.candidates.filter(c => c.candidate.name)
const ballot = [...race.candidates].sort((a, b) => a.ballot_position - b.ballot_position).map(c => c.party)
const on = { parties: ballot.filter(p => named.some(c => c.party === p)), unnamed: ballot.filter(p => !named.some(c => c.party === p)) }
const made = (times = 10): Record<string, number> => Object.fromEntries(on.parties.map((p, i) => [p, (i + 1) * times]))
const CLOSED = new Date('2027-01-16T14:30:00+01:00')
const NOW = new Date('2027-01-17T22:00:00+01:00')
const figures = (over: Partial<Figures> = {}): Figures => ({ votes: made(), source: 'A station', at: '2027-01-17T21:42:00+01:00', ...over })
const total = validVotes({ votes: made() })

describe('a set of figures is kept only when it is whole and adds up', () => {
  const check = (f: Figures, valid = validVotes(f), cast?: number) => problems(f, { valid, cast }, on, CLOSED, NOW)
  it('passes with every party that has a candidate, 0 votes included', () => {
    expect(on.unnamed).toEqual(['A']) // INEC lists this ticket without a candidate: it may be left out, or have a figure
    expect(check(figures())).toEqual([])
    expect(check(figures({ votes: { ...made(), ZLP: 0 } }))).toEqual([])
    expect(check(figures({ votes: { A: 3, ...made() } }))).toEqual([])
    expect(check(figures({ rejected: 5, accredited: total + 5, registered: total + 5, link: 'https://example.com/a?b=c' }))).toEqual([])
  })
  it('names the party with no figure, and one that is not on the ballot', () => {
    const { APC: _apc, YPP: _ypp, ...rest } = made()
    expect(check(figures({ votes: rest }))).toEqual(['No figure for APC and YPP'])
    expect(check(figures({ votes: { ...made(), YP: 1 } }))).toEqual(['YP is not on this ballot'])
  })
  it('compares the sum with the total read out, and says how far apart they are', () => {
    expect(check(figures(), total + 100)).toEqual([`The votes add up to ${total.toLocaleString('en-GB')} and the total read out is ${(total + 100).toLocaleString('en-GB')}: 100 short`])
    expect(check(figures(), total - 1)[0]).toMatch(/: 1 over$/)
    expect(problems(figures(), {}, on, CLOSED, NOW)).toEqual(['No total of valid votes to check the figures against'])
    expect(check(figures({ rejected: 90 }), total, total + 90)).toEqual([])
    expect(check(figures({ rejected: 90 }), total, total + 91)).toEqual([`With the rejected votes they make ${(total + 90).toLocaleString('en-GB')} and the total read out is ${(total + 91).toLocaleString('en-GB')}: 1 short`])
    // INEC itself has read out totals that don't match; those can go up only when that is said out loud
    expect(problems(figures({ rejected: 90 }), { valid: total + 10, cast: 5 }, on, CLOSED, NOW, true)).toEqual([])
    expect(problems(figures({ source: '' }), { valid: total + 10 }, on, CLOSED, NOW, true)).toEqual(['No station or page named'])
  })
  it('refuses more votes than voters, a part of a vote, and nothing but zeros', () => {
    expect(check(figures({ rejected: 10, accredited: total + 9 }))[0]).toMatch(/^More votes .* than accredited voters/)
    expect(check(figures({ accredited: total + 9, registered: total }))[0]).toMatch(/^More voters than are registered/)
    expect(check(figures({ votes: { ...made(), APC: 1.5 } }))).toContain('APC is not a number of votes')
    expect(check(figures({ votes: Object.fromEntries(on.parties.map(p => [p, 0])) }))).toContain('Every figure is 0')
  })
  it('needs a station, a plain https link if any, and a time after voting ended and not still to come', () => {
    expect(check(figures({ source: ' ' }))).toEqual(['No station or page named'])
    for (const link of ['javascript:alert(1)', 'http://example.com', 'https://a b']) expect(check(figures({ link }))).toEqual(['The link is not a full https address'])
    expect(check(figures({ at: 'soon' }))).toEqual(['The time is not a time'])
    expect(check(figures({ at: '2027-01-16T14:00:00+01:00' }))).toEqual(['The time is before voting ended'])
    expect(check(figures({ at: '2027-01-17T22:06:00+01:00' }))).toEqual(['The time is still to come'])
  })
})

describe('figures as people type or paste them', () => {
  const all = on.parties
  it('reads one line or many, with commas, colons, dashes or brackets, and any order', () => {
    const want = made(1234)
    const sum = validVotes({ votes: want }).toLocaleString('en-GB')
    const lines = all.map(p => `${p}: ${want[p].toLocaleString('en-GB')}`)
    expect(readFigures(`${lines.join('\n')}\nTotal valid votes: ${sum}\nRejected votes 1,200`, ballot)).toEqual({ votes: want, valid: Number(sum.replaceAll(',', '')), rejected: 1200, problems: [] })
    const forms = [(p: string) => `${p} ${want[p]}`, (p: string) => `${p.toLowerCase()} - ${want[p].toLocaleString('en-GB')}`, (p: string) => `${p} (${want[p]}) votes;`, (p: string) => `${p} \u2013 ${want[p].toLocaleString('en-GB').replaceAll(',', ' ')},`]
    for (const form of forms) expect(readFigures([...all].reverse().map(form).join(' '), ballot), form('APC')).toEqual({ votes: want, problems: [] })
    expect(Object.keys(readFigures([...all].reverse().map(forms[0]).join(' '), ballot).votes)).toEqual(all) // kept in ballot order
  })
  it('reads results the way news sites print them', () => {
    // the shapes are from pages about the 2023 election, the numbers are made up by the rule above
    const v = made(1234)
    const sum = validVotes({ votes: v })
    const names = { 'Accord': 'A', 'Action Alliance': 'AA', 'Labour Party': 'LP' }
    const list = (f: (p: string, x: number) => string, by: string) => all.map(p => f(p, v[p])).join(by)
    const want = { votes: v, valid: sum, rejected: 900, cast: sum + 900, accredited: sum + 1000, registered: 9_000_000, problems: [] }
    const c = (x: number) => x.toLocaleString('en-GB')
    expect(readFigures(`Jigawa state Total no of registered voters 9000000 Total no of accredited voters ${sum + 1000} Total valid votes ${sum} Total no of rejected votes 900 Total votes cast ${c(sum + 900)} Cancelled votes 52846 Scores by Political PARTIES A 450 ${list((p, x) => `${p} ${x}`, ' ')}`, ballot, names, ['Jigawa']))
      .toEqual({ ...want, votes: { A: 450, ...v }, cancelled: 52846 })
    expect(readFigures(`Registered voters:9000000 Accredited voters -${sum + 1000} ${list((p, x) => `${p}-${x}`, ' ')} Valid votes -${sum} Rejected votes-:900 Total vote cast-${sum + 900}.`, ballot)).toEqual(want)
    expect(readFigures(`Accord \u2013 69, Action Alliance \u2013 ${v.AA}, ${list((p, x) => p === 'AA' ? '' : p === 'LP' ? `Labour Party \u2013 ${c(x)}` : `${p}\u2013 ${c(x)}`, ', ')} and total number of valid votes was ${c(sum)}`, ballot, names)).toEqual({ votes: { A: 69, ...v }, valid: sum, problems: [] })
    expect(readFigures(`${list((p, x) => `${p} polled ${c(x).replace(',', ', ')} votes`, '\n')}\nVotes cast : ${c(sum + 900)}\nVotes rejected: 900\nValid votes ${c(sum)}`, ballot)).toEqual({ votes: v, valid: sum, rejected: 900, cast: sum + 900, problems: [] })
  })
  it('never takes one party for another: AA is not A, AAC is not AA, YPP is not YP', () => {
    expect(readFigures('A 1 AA 2 AAC 3 AP 9', ['A', 'AA', 'AAC'])).toEqual({ votes: { A: 1, AA: 2, AAC: 3 }, problems: ['Not understood: AP 9'] })
    expect(readFigures('YPP 7', ['YP', 'YPP'])).toEqual({ votes: { YPP: 7 }, problems: [] })
  })
  it('says what it could not read instead of leaving it out', () => {
    expect(readFigures('APC 1,000 and Labour 500', ballot).problems).toEqual(['Not understood: Labour 500'])
    expect(readFigures('APC 1,000 APC 1,100', ballot).problems).toEqual(['APC is there twice: 1000 and 1100'])
    expect(readFigures('APC 1,000 APC 1000', ballot).problems).toEqual([])
    expect(readFigures('APC 1.2m', ballot).problems).toHaveLength(1)
  })
})

const count = (over: Partial<RaceCount> = {}): RaceCount => ({
  updated: '2027-01-17T20:45:00.000Z',
  places: { 19: figures(), 24: figures({ votes: { ...made(20), AA: 100_000 }, source: 'Another station' }) },
  ...over,
})

describe('the sums a page shows', () => {
  it('adds the places up, orders by votes and keeps ballot order where votes are equal', () => {
    const { valid, rows } = standing(count())
    expect(valid).toBe(total + 2 * total - 20 + 100_000)
    expect(rows[0]).toMatchObject({ party: 'AA', votes: 100_010, quarters: 1 })
    expect(rows.slice(1).map(r => r.party)).toEqual(on.parties.filter(p => p !== 'AA').reverse())
    expect(rows.reduce((s, r) => s + r.share, 0)).toBeCloseTo(1)
    const level = standing({ updated: '', places: { 19: figures({ votes: Object.fromEntries(on.parties.map(p => [p, 5])) }) } })
    expect(level.rows.map(r => r.party)).toEqual(on.parties)
  })
  it('counts a quarter in whole votes: exactly a quarter is a quarter, one vote less is not', () => {
    const f = (x: number, y: number) => figures({ votes: { APC: x, ADC: y } })
    const quarters = (places: Figures[]) => standing({ updated: '', places: Object.fromEntries(places.map((p, i) => [String(i), p])) }).rows.find(r => r.party === 'APC')!.quarters
    expect(quarters([f(25, 75)])).toBe(1)
    expect(quarters([f(24, 75)])).toBe(0)
    expect(quarters([f(333_333, 999_999), f(333_332, 999_999), f(1, 0)])).toBe(2)
  })
  it('a whole race announced at once stands before the sum of its places', () => {
    const rc = count({ whole: figures({ votes: made(1000) }) })
    expect(standing(rc).valid).toBe(100 * total)
    expect(standing(rc, '19').valid).toBe(total)
    expect(hasFigures({ updated: '', places: {} })).toBe(false)
    expect(hasFigures({ updated: '', places: {}, whole: figures() })).toBe(true)
  })
})

describe('what the pages say about a count, always in Nigerian time', () => {
  it('gives the time, the stations and how many places are in, and never says who is ahead', () => {
    expect(when('2027-01-17T20:42:00Z')).toBe('9:42 PM, Sunday 17 January')
    expect(when('2027-01-17T23:30:00Z', false)).toBe('12:30 AM, 18 January')
    expect(boardText(count(), '37 states')).toEqual({ title: 'Counting', when: 'Updated 9:45 PM, Sunday 17 January', big: '2', small: 'of 37 states in', chips: ['From A station and Another station', 'INEC hasn’t declared a winner yet'] })
    expect(boardText(count(), '37 states', '24').chips).toEqual(['From Another station', 'Announced 9:42 PM, 17 January', 'INEC hasn’t declared a winner yet'])
    const winner = { party: 'AA', source: 'INEC', at: '2027-01-20T04:10:00+01:00' }
    expect(boardText(count({ winner }), '37 states')).toMatchObject({ title: 'Declared', when: 'By INEC at 4:10 AM, Wednesday 20 January', chips: ['From A station and Another station'] })
    expect(boardText({ updated: count().updated, places: {}, whole: figures() }, '44 LGAs')).toMatchObject({ big: 'All in', small: 'the whole state at once' })
    expect(boardText({ updated: count().updated, places: {}, whole: figures() }, '37 states').small).toBe('the whole country at once')
    expect(stations([figures(), figures({ source: 'B' }), figures({ source: 'B' }), figures({ source: 'C' }), figures({ source: 'D' })])).toBe('B, A station and 2 more')
  })
  it('heads the rows with the whole race or the place picked', () => {
    expect(placeText(count(), 'All of Nigeria', undefined, undefined, 37)).toEqual({ where: 'All of Nigeria so far', votes: `${(3 * total + 99_980).toLocaleString('en-GB')} votes counted` })
    expect(placeText(count(), 'All of Nigeria', undefined, undefined, 2).where).toBe('All of Nigeria')
    expect(placeText(count(), 'All of Nigeria', 'Kano', '19', 37)).toEqual({ where: 'Kano', votes: `${total.toLocaleString('en-GB')} votes counted` })
    expect(percent(1 / 3)).toBe('33.3%')
  })
  it('says that the figures are from official pages and handles, what was added up here, and that nothing is final before INEC declares it', () => {
    const [unit, final] = [['state', 'states'] as [string, string], ' Not final until INEC declares the result.']
    const winner = { party: 'AA', source: 'INEC', at: '2027-01-20T04:10:00+01:00' }
    expect(noteText(count(), unit)).toBe(`Added up from the states, as announced on official pages and handles.${final}`)
    expect(noteText(count(), ['LGA', 'LGAs'])).toBe(`Added up from the LGAs, as announced on official pages and handles.${final}`)
    expect(noteText(count(), unit, '19')).toBe(`As announced on an official page or handle.${final}`)
    expect(noteText(count({ whole: figures() }), unit)).toBe(`As announced on an official page or handle.${final}`)
    expect(noteText(count({ winner }), unit)).toBe('Added up from the states, as announced on official pages and handles.')
    expect(noteText(count({ winner, whole: figures() }), unit)).toBe('As announced on an official page or handle.')
  })
  it('the Governor tab counts states, and is declared only when every one is', () => {
    const s = { updated: count().updated, states: { 19: {}, 24: { winner: 'AA' } } }
    expect(statesText(s, '28 states')).toMatchObject({ title: 'Counting', big: '2', small: 'of 28 states in', chips: ['1 declared by INEC so far'] })
    expect(statesText({ ...s, states: { 24: { winner: 'AA' } } }, '1 states').title).toBe('Declared')
  })
  it('the line under the heading speaks for both elections', () => {
    expect(leadText('before', 'before')).toBe('Results for President will appear here from 16 January 2027, and for Governor from 6 February 2027.')
    expect(leadText('counting', 'before')).toBe('The count for President, state by state, as the results are announced. Results for Governor will appear here from 6 February 2027.')
    expect(leadText('declared', 'counting')).toBe('The result for President, as INEC declared it. The count for Governor is on in the states that voted.')
  })
})

describe('the rows of the count', () => {
  const places = states()
  const rows = (rc: RaceCount | null) => renderToStaticMarkup(<Count id="p" r={race} whole="All of Nigeria" places={places} unit={STATES} rc={rc} />)
  const items = (h: string) => [...h.matchAll(/<li data-party="([^"]+)"( hidden="")?>([\s\S]*?)<\/li>/g)].map(m => ({ party: m[1], hidden: !!m[2], html: m[3] }))
  it('are in the page before there are figures, hidden, in ballot order and with no number in them', () => {
    const h = rows(null)
    expect(h).toMatch(/^<section class="count"[^>]* hidden="">/)
    expect(items(h).map(x => x.party)).toEqual(ballot)
    expect(h.replace(/<svg[\s\S]*?<\/svg>|<[^>]+>/g, ' ')).not.toMatch(/\d|%/)
  })
  it('are the same for every party but for its figures: same parts, same order, same classes, no colour of its own', () => {
    const shape = (html: string) => html.replace(/<svg[\s\S]*?<\/svg>/g, '<pic>').replace(/<img[^>]*>/g, '<pic>').replace(/<span class="photo ph" aria-hidden="true"><\/span>/g, '<pic>')
      .replace(/href="[^"]*"/g, '').replace(/value="[^"]*"/g, '').replace(/>[^<]+</g, '><')
    const h = rows(count())
    const shown = items(h).filter(x => !x.hidden)
    expect(new Set(shown.map(x => shape(x.html))).size).toBe(1)
    expect(h).not.toMatch(/style=|#[0-9a-f]{6}|rgb\(/i)
    expect(h).not.toMatch(/\b(lead|leads|leading|ahead|behind|winning|losing)\b/i)
  })
  it('show most votes first, leave out a ticket with no candidate and no figure, and say where every place’s figures come from', () => {
    const h = rows(count({ places: { ...count().places, 24: { ...count().places[24], link: 'https://example.com/x' } } }))
    expect(items(h).filter(x => !x.hidden).map(x => x.party)).toEqual(standing(count()).rows.map(r => r.party))
    expect(items(h).filter(x => x.hidden).map(x => x.party)).toEqual(['A'])
    expect(h).toContain('<b>1 state</b>')
    expect(h).toMatch(/<li data-place="19"><strong>Kano<\/strong><span data-votes="true">1,710 votes<\/span><span data-source="true">A station<\/span><span data-at="true">9:42 PM, 17 January<\/span><\/li>/)
    expect(h).toContain('<a href="https://example.com/x" target="_blank" rel="noopener noreferrer nofollow">Another station</a>')
    expect(h.match(/<li data-place="\d\d" hidden="">/g)).toHaveLength(35)
  })
  it('mark a winner only once INEC has declared one, and until then the words are nowhere in the page, not even hidden', () => {
    expect(rows(null) + rows(count())).not.toMatch(/declared|winner/i)
    const h = rows(count({ winner: { party: 'NRM', source: 'INEC', at: '2027-01-20T04:10:00+01:00' } }))
    expect(items(h).filter(x => x.html.includes('<span class="lv-won" data-won="true">Declared the winner by INEC</span>')).map(x => x.party)).toEqual(['NRM'])
    expect(h.match(/declared/gi)).toHaveLength(1)
  })
  it('a board published with figures says so without any script', () => {
    const h = renderToStaticMarkup(<ResultsBoard id="p" title="President" r={race} places="37 states" waiting="Wait" map={null} feed="president" text={boardText(count(), '37 states')} />)
    expect(h).toContain('<p class="board-day" data-title="true">Counting</p>')
    expect(h).toContain('<p class="board-left" data-left="true"><strong>2</strong><span>of 37 states in</span></p>')
    expect(h).toContain('<p class="board-wait" data-waiting="true" hidden="">')
  })
})

describe('the function that hands out the newest figures', () => {
  const COMMIT = 'a'.repeat(40)
  const refs = (c: string) => `001e# service=git-upload-pack\n0000014f${'b'.repeat(40)} HEAD\0symref=HEAD:refs/heads/x\n003f${'c'.repeat(40)} refs/heads/results-board\n003f${c} refs/heads/results\n0000`
  const github = (files: Record<string, string>, commit = COMMIT) => vi.fn<typeof fetch>(async (u) => {
    const url = String(u)
    if (url.includes('info/refs')) return new Response(refs(commit))
    const file = /whos-on-my-ballot\/([^/]+)\/(.+)$/.exec(url)!
    return file[2] in files ? new Response(files[file[2]]) : new Response('404', { status: 404 })
  })
  const ask = (path: string, get: typeof fetch) => resultsFeed(new Request(`https://whosonmyballot.ng${path}`), get)
  const asked = (get: ReturnType<typeof github>) => get.mock.calls.map(c => String(c[0]))

  it('reads the file as of the branch’s newest commit, and that commit only once', async () => {
    const get = github({ 'president.json': '{"updated":"x"}', 'governor/akwa-ibom.json': '{"updated":"y"}' })
    const r = await ask('/api/results?race=president', get)
    expect([r.status, await r.text(), r.headers.get('content-type')]).toEqual([200, '{"updated":"x"}', 'application/json; charset=utf-8'])
    expect(asked(get)).toEqual(['https://github.com/teesmile/whos-on-my-ballot.git/info/refs?service=git-upload-pack', `https://raw.githubusercontent.com/teesmile/whos-on-my-ballot/${COMMIT}/president.json`])
    expect(await (await ask('/api/results/president/', get)).text()).toBe('{"updated":"x"}') // by its address too
    expect(asked(get)).toHaveLength(3) // which commit, again; not the file
    expect(await (await ask('/api/results/governor/akwa-ibom/', get)).text()).toBe('{"updated":"y"}')
  })
  it('is kept for seconds, and for a day in place of an error', async () => {
    const r = await ask('/api/results?race=governor', github({}, 'd'.repeat(40)))
    expect([r.status, await r.text()]).toEqual([200, '{}']) // no figures yet
    expect(r.headers.get('cache-control')).toBe('public, max-age=0, s-maxage=15, stale-while-revalidate=30, stale-if-error=86400')
  })
  it('hands out nothing but results files', async () => {
    const get = github({})
    for (const bad of ['../secrets', 'governor/../../main', 'README', 'governor/Kano', 'https://example.com/x', '']) expect((await ask(`/api/results?race=${encodeURIComponent(bad)}`, get)).status, bad).toBe(404)
    expect(get).not.toHaveBeenCalled()
  })
  it('falls back to the branch by name, and fails openly when GitHub is gone or a file is cut short', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    const slow = vi.fn<typeof fetch>(async u => String(u).includes('info/refs') ? new Response('busy', { status: 503 }) : new Response('{"updated":"z"}'))
    expect(await (await ask('/api/results?race=president', slow)).text()).toBe('{"updated":"z"}')
    expect(asked(slow as ReturnType<typeof github>).at(-1)).toBe('https://raw.githubusercontent.com/teesmile/whos-on-my-ballot/results/president.json')
    const gone = await ask('/api/results?race=president', vi.fn<typeof fetch>(async () => { throw new Error('down') }))
    expect([gone.status, gone.headers.get('cache-control')]).toEqual([502, 'no-store'])
    expect((await ask('/api/results?race=president', github({ 'president.json': '{"upda' }, 'e'.repeat(40)))).status).toBe(502)
    quiet.mockRestore()
  })
  it('has its addresses in vercel.json, the governorship one first', () => {
    const { rewrites } = JSON.parse(fs.readFileSync('vercel.json', 'utf8')) as { rewrites: { source: string, destination: string }[] }
    expect(rewrites.filter(r => r.destination.startsWith('/api/results'))).toEqual([
      { source: '/api/results/governor/:state/', destination: '/api/results?race=governor/:state' },
      { source: '/api/results/:race/', destination: '/api/results?race=:race' },
    ])
  })
})

describe('the form on GitHub that puts a result up (.github/workflows/results.yml)', () => {
  const form = fs.readFileSync('.github/workflows/results.yml', 'utf8')
  it('offers every state and the FCT as the site names them, and passes what is typed as data, never as a command', () => {
    const [jobs, races, places] = [...form.matchAll(/options: \[([^\]]+)\]/g)].map(m => m[1].split(', '))
    expect(jobs).toEqual(['Put figures up', 'Take figures down', 'INEC declared the winner'])
    expect(races).toEqual(['President', 'Governor'])
    expect(places).toEqual([...states().map(s => s.name), 'All of Nigeria'])
    expect(form.slice(form.indexOf('run: |'))).not.toContain('${{')
    for (const name of ['what', 'race', 'state', 'figures', 'announced', 'station', 'time', 'link', 'lga']) expect(form, name).toContain(`${name.toUpperCase()}: \${{ inputs.${name} }}`)
  })
  it('gives the tool the right command for each of its three jobs, whatever is typed', () => {
    const steps = form.slice(form.lastIndexOf('run: |') + 7).split('\n').map(l => l.slice(10)).join('\n')
    // node and the message to Telegram are stand-ins that only say what they were given
    const run = (env: Record<string, string>) => execFileSync('bash', ['-e', '-c', `node() { cat > /dev/null; shift 2; printf '[%s]' "$@"; }; bash() { :; }; cd "$(mktemp -d)"; ${steps}`], { encoding: 'utf8', env: { PATH: process.env.PATH ?? '', GITHUB_STEP_SUMMARY: '/dev/null', FIGURES: '', STATION: '', TIME: '', LINK: '', LGA: '', NODE_ENV: 'test', ...env } })
    expect(run({ WHAT: 'Put figures up', RACE: 'President', STATE: 'Akwa Ibom', FIGURES: 'AA 1', ANNOUNCED: 'true', STATION: 'A "station"; $(id)', TIME: '9:42 PM' })).toBe('[put][president][Akwa Ibom][--file][-][--official][--from=A "station"; $(id)][--at=9:42 PM][--publish]')
    expect(run({ WHAT: 'Put figures up', RACE: 'President', STATE: 'Akwa Ibom', FIGURES: 'AA 1', ANNOUNCED: 'false', STATION: 'x' })).toBe('[put][president][Akwa Ibom][--file][-][--from=x][--publish]') // and the tool refuses it
    expect(run({ WHAT: 'Take figures down', RACE: 'Governor', STATE: 'Kano', LGA: 'Gaya' })).toBe('[drop][governor][Kano][--lga=Gaya][--publish]')
    expect(run({ WHAT: 'INEC declared the winner', RACE: 'President', STATE: 'Abia', FIGURES: 'NRM' })).toBe('[winner][president][NRM][--from=INEC][--publish]')
    expect(run({ WHAT: 'INEC declared the winner', RACE: 'Governor', STATE: 'Kano', FIGURES: 'NRM', LINK: 'https://x.y' })).toBe('[winner][governor][Kano][NRM][--from=INEC][--link=https://x.y][--publish]')
  })
})

describe('the tool that puts figures up (scripts/count.mjs), on a folder', () => {
  let dir = ''
  beforeAll(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'count-')) })
  afterAll(() => fs.rmSync(dir, { recursive: true }))
  const run = (...args: string[]) => {
    try {
      return { ok: true, out: execFileSync(process.execPath, ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', 'scripts/count.mjs', ...args, '--dir', dir], { encoding: 'utf8' }) }
    }
    catch (e) {
      return { ok: false, out: String((e as { stdout: string }).stdout) }
    }
  }
  const file = (name: string) => JSON.parse(fs.readFileSync(path.join(dir, `${name}.json`), 'utf8')) as RaceCount & { states: Record<string, unknown> }
  const typed = (votes: Record<string, number>) => `${Object.entries(votes).map(([p, v]) => `${p} ${v.toLocaleString('en-GB')}`).join(' ')} total valid ${validVotes({ votes })}`
  const at = ['--official', '--now', '2027-01-17 22:00']

  it('keeps figures that add up, by state, in ballot order, with the station and the time', () => {
    const r = run('put', 'president', 'kano', typed(made()), '--from', 'A station', '--at', '9:42 pm', ...at)
    expect(r).toEqual({ ok: true, out: 'President, Kano: 1,710 valid votes for 18 parties, from A station. They add up.\n1 in so far.\n' })
    expect(file('president')).toEqual({ updated: '2027-01-17T21:00:00.000Z', places: { 19: { votes: made(), source: 'A station', at: '2027-01-17T21:42:00+01:00' } } })
    expect(run('put', 'president', 'Abuja', typed(made(20)), '--from', 'A station', '--at', '23:10', ...at).ok).toBe(true)
    expect(file('president').places['37'].at).toBe('2027-01-16T23:10:00+01:00') // 23:10 is still to come today, so it was last night
  })
  it('says what a correction changes, and refuses what does not add up without touching the file', () => {
    const fixed = { ...made(), APC: 61, ADC: 29 }
    expect(run('put', 'president', 'Kano', typed(fixed), '--from', 'A station', ...at).out).toContain('It replaces the earlier figures: ADC 30 -> 29, APC 50 -> 61.')
    const before = file('president')
    const bad = run('put', 'president', 'Kano', `${typed(made())}0`, '--from', 'A station', ...at)
    expect(bad.ok).toBe(false)
    expect(bad.out).toMatch(/^Not kept: President, Kano\.\n- The votes add up to 1,710 and the total read out is 17,100: 15,390 short\.\n$/)
    // the same figures, when INEC itself read out a total that doesn't match
    const odd = run('put', 'president', 'Kano', `${typed(fixed)}0`, '--from', 'A station', '--as-announced', ...at)
    expect(odd.out).toMatch(/^President, Kano: 1,720 valid votes for 18 parties, from A station\. Kept as announced \(the total read out was 17,200, and the votes add up to 1,720\)\./)
    expect(run('put', 'president', 'Kanno', typed(made()), '--from', 'x', ...at)).toEqual({ ok: false, out: 'No state called Kanno. There is Kaduna, Kano, Katsina.\n' })
    expect(file('president').places).toEqual(before.places)
  })
  it('takes only what was officially announced, and only on someone’s word that it was', () => {
    const before = file('president')
    const r = run('put', 'president', 'Kano', typed(made()), '--from', 'A station', ...at.slice(1))
    expect(r.ok).toBe(false)
    expect(r.out).toMatch(/^Not kept: President, Kano\.\n- Nobody has said that these figures were officially announced\. .*own count can't go up\.\n$/)
    expect(file('president')).toEqual(before)
  })
  it('keeps the final figures for the whole country beside the states, and says where the two differ once every state is in', () => {
    const whole = fs.mkdtempSync(path.join(os.tmpdir(), 'whole-'))
    const put = (...args: string[]) => execFileSync(process.execPath, ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', 'scripts/count.mjs', 'put', 'president', ...args, '--from', 'A station', ...at, '--dir', whole], { encoding: 'utf8' })
    const read = () => JSON.parse(fs.readFileSync(path.join(whole, 'president.json'), 'utf8')) as RaceCount
    expect(put('Nigeria', typed(made(370)))).toBe(`President, all of Nigeria: ${(37 * total).toLocaleString('en-GB')} valid votes for 18 parties, from A station. They add up.\n`)
    const every = states().map(s => [s.code, figures()])
    fs.writeFileSync(path.join(whole, 'president.json'), JSON.stringify({ ...read(), places: Object.fromEntries(every) }))
    expect(put('All of Nigeria', typed(made(370)))).toContain('The votes are the same as before.\nThe 37 states on the site add up to the same.\n')
    expect(put('nigeria', typed({ ...made(370), APC: 1 }))).toContain('The 37 states on the site add up to something else than the final figures for the whole: APC 1,850 against 1. The page shows the final ones.\n')
    expect(standing(read()).rows.at(-1)).toMatchObject({ party: 'APC', votes: 1 })
    fs.rmSync(whole, { recursive: true })
  })
  it('records INEC’s declaration, takes a state down again, and shows where things stand', () => {
    expect(run('winner', 'president', 'YP', '--from', 'INEC', ...at)).toEqual({ ok: false, out: 'YP is not a party with a candidate for President\n' })
    expect(run('winner', 'president', ' nrm ', '--from', 'INEC', '--at', '2027-01-17 21:00', ...at)).toEqual({ ok: true, out: 'President: shown as declared by INEC for NRM.\nINEC\'s final figures for all of Nigeria aren\'t up yet. Put them up too, so the page shows exactly what was declared.\n' })
    expect(file('president').winner).toEqual({ party: 'NRM', source: 'INEC', at: '2027-01-17T21:00:00+01:00' })
    expect(run('drop', 'president', 'FCT', ...at).ok).toBe(true)
    expect(Object.keys(file('president').places)).toEqual(['19'])
    expect(run('show', 'president').out).toMatch(/^President: 1 in, 1,720 valid votes, INEC declared NRM\.\nZLP +180 +10\.5% +a quarter in 0\n[\s\S]*\nStill to come: Abia, Adamawa, [\s\S]*Kaduna, Katsina, [\s\S]*Zamfara, FCT\.\n$/)
  })
  it('does the same for a governorship, whole or by LGA, and keeps the Governor tab’s list in step', () => {
    const night = ['--official', '--now', '2027-02-07 02:00']
    const kano = JSON.parse(fs.readFileSync('data/generated/races/feb-2027.json', 'utf8')) as { id: string, candidates: { party: string, candidate: { name: string } }[] }[]
    const parties = kano.find(r => r.id === 'feb-2027-governor-kano')!.candidates.filter(c => c.candidate.name).map(c => c.party)
    const votes = Object.fromEntries(parties.map((p, i) => [p, (i + 1) * 10]))
    expect(run('put', 'governor', 'Kano', typed(votes), '--from', 'A station', '--lga', 'nassarawa', ...night).ok).toBe(true)
    expect(Object.keys(file('governor/kano').places)[0]).toMatch(/^19\/\d\d$/)
    expect(run('put', 'governor', 'Lagos', typed(votes), '--from', 'x', ...night).ok).toBe(false) // another state, another ballot
    expect(file('governor').states).toEqual({ 19: {} })
    expect(run('winner', 'governor', 'Kano', parties[0], '--from', 'INEC', ...night).ok).toBe(true)
    expect(file('governor').states).toEqual({ 19: { winner: parties[0] } })
    expect(run('put', 'governor', 'Edo', 'APC 1', ...night)).toEqual({ ok: false, out: 'Edo has no governorship election on 6 February\n' })
  })
})
