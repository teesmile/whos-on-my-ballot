import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { build } from 'esbuild'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { forgetSegment } from '../../src/lib/resend'
import { makeToken, plainAddress, readToken, subscribe } from '../../src/lib/subscribe'
import { dayText, daysTo, isNewsroom, isOfficial, problemsOf, timeText, todays, type Update, type Updates } from '../../src/lib/updates'
import { updatesFile, updatesPage } from '../../src/lib/updates-feed'
import { feedXml, fill, latestJson, listPage, MARK, onePage, picturePath, sitemapXml } from '../../src/lib/updates-html'
import { eveningMail, sendEvening, toGo } from '../../src/lib/updates-mail'
import { updatePicture } from '../../src/lib/updates-picture'

// Every update here is made up, and says so.
const DATA = JSON.parse(fs.readFileSync('tests/fixtures/updates/updates.json', 'utf8')) as Updates
const NOW = new Date('2026-12-26T12:00:00+01:00')
const good = (over: Partial<Update> = {}): Update => ({
  slug: 'a-made-up-headline', at: '2026-12-26T11:55:00+01:00', topic: 'Voting', title: 'A made-up office opens a made-up counter',
  text: ['This update is made up for the tests. It says that a made-up office opened a made-up counter, and that the counter closes at four o\'clock every day until the end of the made-up week, so nobody has to hurry to it.'],
  sources: [{ name: 'INEC', url: 'https://inecnigeria.org/a' }], ...over,
})
const wrong = (over: Partial<Update>, others: Update[] = [], now = NOW) => problemsOf(good(over), others, now)

describe('an update goes up only when it keeps the rules', () => {
  it('passes with an official page, or with two newsrooms', () => {
    expect(wrong({})).toEqual([])
    expect(wrong({ sources: [{ name: 'Channels TV', url: 'https://www.channelstv.com/a' }, { name: 'Punch', url: 'https://punchng.com/b' }] })).toEqual([])
    expect(wrong({ sources: [{ name: 'INEC on X', url: 'https://x.com/inecnigeria/status/1' }] })).toEqual([])
  })
  it('refuses one newsroom alone, the same one twice, a blog, and a party or a stranger on X', () => {
    const need = ['It needs an official page, or two newsrooms that report the same thing']
    expect(wrong({ sources: [{ name: 'Punch', url: 'https://punchng.com/b' }] })).toEqual(need)
    expect(wrong({ sources: [{ name: 'Punch', url: 'https://punchng.com/b' }, { name: 'Punch', url: 'https://www.punchng.com/c' }] })).toEqual(need)
    expect(wrong({ sources: [{ name: 'Punch', url: 'https://punchng.com/b' }, { name: 'A blog', url: 'https://some-blog.com/c' }] })).toEqual(need)
    expect(wrong({ sources: [{ name: 'Someone', url: 'https://x.com/someone/status/1' }] })).toEqual(need)
    expect(wrong({ sources: [{ name: '', url: 'http://inecnigeria.org/a' }] })[0]).toMatch(/^A source needs a name and a full https address/)
    expect([isOfficial('https://www.police.gov.ng/x'), isOfficial('https://von.gov.ng/x'), isNewsroom('https://von.gov.ng/x'), isOfficial('https://inecnigeria.org.example.com/x')]).toEqual([true, false, true, false])
  })
  it('refuses forecasts, polls, long quotations, long dashes, tags and addresses in the text', () => {
    const text = (t: string) => wrong({ text: [good().text[0], t] })
    expect(text('One of them is likely to win, somebody said.')).toEqual(['No forecasts and no polls ("likely to win")'])
    expect(text('An opinion poll was published.')).toEqual(['No forecasts and no polls ("opinion poll")'])
    expect(text('He spoke ahead of the election, and a leading lawyer answered.')).toEqual([]) // ordinary words
    expect(text('He said “one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen”.')[0]).toMatch(/^A quotation is longer than 14 words/)
    expect(text('He left \u2014 and came back.')).toEqual(['Plain hyphens only, no long dashes'])
    expect(text('See <b>this</b> page.')).toEqual(['Plain words only: no tags, addresses or asterisks in the text'])
  })
  it('refuses a weekday that isn\'t that date\'s, and words that go stale by the evening', () => {
    const text = (s: string) => wrong({ text: [good().text[0], s] })
    expect(text('It meets on Wednesday 30 December, then on Friday, 8 January 2027.')).toEqual([])
    expect(text('It meets on Tuesday 30 December.')).toEqual(['Tuesday 30 December is a Wednesday'])
    expect(text('It meets on Friday 16 January.')).toEqual(['Friday 16 January is a Saturday']) // the coming January, not the last one
    expect(text('He spoke yesterday.')).toEqual(['Name the day: "yesterday" is wrong by the time somebody reads it later'])
  })
  it('refuses a headline or an address that is taken, a wrong length, a time to come and a link that leaves the site', () => {
    expect(wrong({}, [good({ title: 'Another headline altogether here' })])).toEqual(['Another update has this address'])
    expect(wrong({ slug: 'another-address' }, [good()])).toEqual(['Another update has this headline'])
    expect(wrong({ title: 'Too short' })[0]).toContain('20 to 100 is right')
    expect(wrong({ title: 'Is this a headline that asks something?' })).toEqual(['The headline ends without a full stop, a question or a shout'])
    expect(wrong({ text: ['Far too short.'] })[0]).toContain('35 to 230 is right')
    expect(wrong({ at: '2026-12-26T13:00:00+01:00' })).toEqual(['The time is still to come'])
    expect(wrong({ links: [{ text: 'Out', href: '//example.com/' }] })).toEqual(['A link goes to one of this site\'s own pages: //example.com/'])
    expect(wrong({ links: [{ text: 'Photos', href: '/about/#photos' }] })).toEqual([])
  })
  it('has nothing about campaigns or parties from the day before the polls until the end of polling day', () => {
    const at = (iso: string, topic: Update['topic']) => wrong({ at: iso, topic }, [], new Date(iso))
    expect(at('2027-01-14T23:59:00+01:00', 'Campaign')).toEqual([])
    expect(at('2027-01-15T00:00:00+01:00', 'Campaign')[0]).toContain('Electoral Act 2026, section 100')
    expect(at('2027-01-16T20:00:00+01:00', 'Parties')).toHaveLength(1)
    expect(at('2027-01-16T20:00:00+01:00', 'Voting')).toEqual([])
    expect(at('2027-02-05T09:00:00+01:00', 'Campaign')).toHaveLength(1)
  })
})

const frame = `<title>${MARK.title}</title><meta name="description" content="${MARK.description}"/><link rel="canonical" href="https://whosonmyballot.ng${MARK.path}"/><meta property="og:type" content="website"/><script type="application/ld+json">${MARK.graph}</script><a href="/updates/" class="site-nav" aria-current="page">Updates</a><div>${MARK.top}</div><div>${MARK.rest}</div>`
const github = (files: Record<string, unknown>) => vi.fn<typeof fetch>(async (u) => {
  if (String(u).includes('info/refs')) return new Response(`${Math.random().toString(16).slice(2).padEnd(40, 'a').slice(0, 40)} refs/heads/updates\n`)
  const name = path.basename(String(u))
  return name in files ? new Response(JSON.stringify(files[name])) : new Response('', { status: 404 })
})
/** A fresh start each time: the reader keeps what it read for a while. */
const ask = (what: string, files: Record<string, unknown> = { 'updates.json': DATA }) => {
  updatesFile.forget()
  return updatesPage(new Request(`https://x/api/updates?page=${what}`), frame, github(files), NOW)
}

describe('the Updates pages', () => {
  it('list the newest first, by day, 30 to a page, and only the newest is larger', async () => {
    const one = await (await ask('list')).text()
    expect(one.match(/up-first/g)).toHaveLength(1)
    expect(one).toMatch(/up-first[\s\S]*Today, 10:42 AM[\s\S]*A made-up update about where and when to vote/)
    expect([...one.matchAll(/<h2 id="day-[^"]+">([^<]+)/g)].map(m => m[1].trim()).slice(0, 3)).toEqual(['Today', 'Friday 25 December', 'Thursday 24 December'])
    expect(one.match(/class="up-card/g)).toHaveLength(30)
    expect(one).toContain('href="/updates/page-2/">Older updates')
    const two = await ask('page-2')
    expect((await two.text()).match(/class="up-card/g)).toHaveLength(DATA.list.length - 30)
    expect((await ask('page-3')).status).toBe(404)
    expect((await ask('page-1')).status).toBe(404) // one address for each page
  })
  it('an update has its own page with its sources, and nothing from it can become a tag', async () => {
    const r = await ask('a-made-up-update-about-a-court')
    const page = await r.text()
    expect([r.status, r.headers.get('content-type'), r.headers.get('cache-control')]).toEqual([200, 'text/html; charset=utf-8', 'public, max-age=0, s-maxage=60, stale-while-revalidate=600, stale-if-error=86400'])
    expect(page).toContain('<h1>A made-up court sits on a made-up Saturday &amp; adjourns &lt;again&gt;</h1>')
    expect(page).not.toContain('<again>')
    expect(page).toContain('Updated 9:30 AM, Saturday 26 December')
    expect(page).toContain('<a href="https://punchng.com/made-up/" target="_blank" rel="noopener noreferrer">')
    expect(page).toContain('<meta property="og:type" content="article"/>')
    expect(page).toContain('aria-current="true"')
    expect(page).toContain('https://wa.me/?text=')
    expect(await (await ask('a-made-up-update-about-voting')).text()).toContain('https://www.channelstv.com/made-up/?a=1&amp;b=2')
  })
  it('a missing one is a 404 that search engines leave out, and every list still opens with nothing in it', async () => {
    const none = await ask('nobody-wrote-this')
    expect(none.status).toBe(404)
    expect(await none.text()).toContain('<meta name="robots" content="noindex"/>')
    const empty = await ask('list', {})
    expect([empty.status, (await empty.text()).includes('No updates yet.')]).toEqual([200, true])
    expect(await (await ask('latest', {})).text()).toBe('{"list":[]}')
  })
  it('says it didn’t load when GitHub is gone, and that answer is not kept', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    updatesFile.forget()
    const r = await updatesPage(new Request('https://x/api/updates?page=list'), frame, vi.fn<typeof fetch>(async () => { throw new Error('down') }), NOW)
    expect([r.status, r.headers.get('cache-control'), (await r.text()).includes('The updates didn’t load.')]).toEqual([503, 'no-store', true])
    quiet.mockRestore()
  })
  it('goes on with the last copy it had when GitHub stops answering, and asks for the newest at most every 15 seconds', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.useFakeTimers()
    updatesFile.forget()
    try {
      const get = github({ 'updates.json': DATA })
      const page = (from: typeof fetch) => updatesPage(new Request('https://x/api/updates?page=latest'), frame, from, NOW)
      await page(get)
      await page(get)
      expect(get).toHaveBeenCalledTimes(2) // the commit and the file, once
      vi.advanceTimersByTime(15_000)
      await page(get)
      expect(get.mock.calls.length).toBeGreaterThan(2)
      vi.advanceTimersByTime(60_000)
      const r = await page(vi.fn<typeof fetch>(async () => new Response('', { status: 429 })))
      expect([r.status, (await r.json() as { list: object[] }).list.length]).toEqual([200, 4])
    }
    finally {
      vi.useRealTimers()
      quiet.mockRestore()
    }
  })
  it('the home page gets the newest four, the feed fifty, and the sitemap every one with news tags on the last two days', () => {
    expect((JSON.parse(latestJson(DATA)) as { list: { href: string }[] }).list.map(u => u.href)[0]).toBe('/updates/a-made-up-update-about-voting/')
    expect((JSON.parse(latestJson(DATA)) as { list: object[] }).list).toHaveLength(4)
    expect(feedXml(DATA).match(/<item>/g)).toHaveLength(DATA.list.length)
    expect(feedXml(DATA)).toContain('&amp; adjourns &lt;again&gt;')
    const map = sitemapXml(DATA, NOW)
    expect(map.match(/<url>/g)).toHaveLength(DATA.list.length + 1)
    expect(map.match(/<news:news>/g)!.length).toBe(DATA.list.filter(u => NOW.getTime() - new Date(u.at).getTime() < 172_800_000).length)
  })
  it('a "$" in an update stays a "$", and structured data can’t close its own block', () => {
    const data = { updated: '', list: [good({ title: 'A made-up fee of $& and $1 for everyone', text: ['</script> ' + good().text[0]] })] }
    const page = fill(frame, onePage(data, 'a-made-up-headline')!)
    expect(page).toContain('<h1>A made-up fee of $&amp; and $1 for everyone</h1>')
    expect(page.match(/<\/script>/g)).toHaveLength(1)
  })
  it('never says who is ahead, and has the same card for every topic', () => {
    const list = listPage(DATA, NOW)!.rest
    const shape = (h: string) => h.replace(/>[^<]+</g, '><').replace(/href="[^"]*"|datetime="[^"]*"|\bd="[^"]*"/g, '')
    expect(new Set([...list.matchAll(/<li class="up-card">[\s\S]*?<\/li>/g)].map(m => shape(m[0]))).size).toBe(1)
  })
})

describe('the picture beside a shared update', () => {
  const picture = (slug: string, files: Record<string, unknown> = { 'updates.json': DATA }) => {
    updatesFile.forget()
    return updatePicture(new Request(`https://x/api/updates-picture?slug=${slug}`), github(files))
  }
  it('is a 1200 by 630 PNG of the headline, the same for every topic, and the site\'s own card for an update that isn\'t there', async () => {
    const r = await picture('a-made-up-update-about-voting')
    const png = Buffer.from(await r.arrayBuffer())
    expect([r.status, r.headers.get('content-type'), png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([200, 'image/png', 1200, 630])
    const none = await picture('nobody-wrote-this')
    expect([none.status, none.headers.get('location')]).toEqual([302, '/cards/site.png'])
  })
  it('is what the page names, at an address that changes when the headline is put right', async () => {
    const head = `${frame}<meta property="og:image" content="https://whosonmyballot.ng/cards/site.png"/><meta property="og:image:alt" content="The site"/><meta name="twitter:image" content="https://whosonmyballot.ng/cards/site.png"/><meta name="twitter:image:alt" content="The site"/>`
    const page = fill(head, onePage(DATA, 'a-made-up-update-about-a-court')!)
    const [, address] = /property="og:image" content="([^"]+)"/.exec(page)!
    expect(address).toMatch(/^https:\/\/whosonmyballot\.ng\/updates\/a-made-up-update-about-a-court\/picture\.png\?v=[0-9a-z]+$/)
    expect(page).toContain(`name="twitter:image" content="${address}"`)
    expect(page).toContain('property="og:image:alt" content="A made-up court sits on a made-up Saturday &amp; adjourns &lt;again&gt;"')
    expect(page).not.toContain('content="The site"')
    expect(page).not.toContain('/cards/site.png')
    const u = DATA.list[0]
    expect(picturePath({ ...u, title: `${u.title} again` })).not.toBe(picturePath(u))
    expect(fill(head, listPage(DATA, NOW)!)).toContain('/cards/site.png')
  })
})

// ---------------------------------------------------------------- the email

const KEY = 're_test'
/** Plays the mail service: what was asked of it, and what it keeps. */
function service(over: Partial<Record<string, () => Response>> = {}) {
  const asked: { method: string, path: string, body?: Record<string, unknown> }[] = []
  const casts: { id: string, name: string, status: string, created_at: string }[] = []
  const send = vi.fn<typeof fetch>(async (u, init) => {
    const at = String(u).replace('https://api.resend.com', '')
    const method = init?.method ?? 'GET'
    asked.push({ method, path: at, ...(init?.body ? { body: JSON.parse(String(init.body)) as Record<string, unknown> } : {}) })
    const own = over[`${method} ${at.replace(/\?.*$/, '')}`]
    if (own) return own()
    if (at.startsWith('/segments?')) return Response.json({ data: [{ id: 'seg', name: 'Evening updates' }] })
    if (method === 'POST' && at === '/broadcasts') {
      casts.push({ id: `b${casts.length + 1}`, name: String(asked.at(-1)!.body!.name), status: 'draft', created_at: `2026-12-26T19:00:0${casts.length}Z` })
      return Response.json({ id: casts.at(-1)!.id })
    }
    if (at.startsWith('/broadcasts?')) return Response.json({ data: casts })
    if (method === 'DELETE') casts.splice(casts.findIndex(c => at.endsWith(c.id)), 1)
    return Response.json({ id: 'x' })
  })
  return { asked, casts, send }
}
const post = (email: string, more: Record<string, string> = {}, headers: Record<string, string> = {}) => new Request('https://whosonmyballot.ng/api/subscribe', { method: 'POST', body: new URLSearchParams({ email, website: '', ...more }), headers: { 'sec-fetch-site': 'same-origin', 'accept': 'application/json', 'x-forwarded-for': Math.random().toString(), ...headers } })
const said = async (r: Response) => [r.status, (await r.json() as { said: string }).said]

describe('the email box', () => {
  beforeEach(() => forgetSegment())
  it('sends a button to the address and puts nobody on the list before it is pressed', async () => {
    const s = service()
    expect(await said(await subscribe(post(' Ada@Example.com '), KEY, s.send))).toEqual([200, 'sent'])
    expect(s.asked.map(a => `${a.method} ${a.path}`)).toEqual(['POST /emails'])
    const mail = s.asked[0].body as { to: string[], html: string, text: string }
    expect(mail.to).toEqual(['Ada@example.com'])
    const token = /\/api\/subscribe\/\?c=([^"\s]+)/.exec(mail.html)![1]
    expect(mail.text).toContain(token)
    const r = await subscribe(new Request(`https://whosonmyballot.ng/api/subscribe?c=${token}`), KEY, s.send)
    expect([r.status, r.headers.get('location')]).toEqual([303, '/updates/email/on/'])
    expect(s.asked.find(a => a.path === '/contacts')!.body).toEqual({ email: 'Ada@example.com', unsubscribed: false, segments: [{ id: 'seg' }] })
  })
  it('a link that was changed, made with another key or has run out puts nobody on the list', async () => {
    const now = Date.now()
    const token = makeToken(KEY, 'ada@example.com', now)
    expect(readToken(KEY, token, now)).toBe('ada@example.com')
    expect(readToken(KEY, token, now + 8 * 86_400_000)).toBe('')
    expect(readToken('another', token, now)).toBe('')
    expect(readToken(KEY, `${Buffer.from('eve@example.com').toString('base64url')}${token.slice(token.indexOf('.'))}`, now)).toBe('')
    const s = service()
    for (const c of ['', 'x', 'a.b.c', `${token}x`]) expect((await subscribe(new Request(`https://whosonmyballot.ng/api/subscribe?c=${c}`), KEY, s.send)).headers.get('location')).toBe('/updates/email/again/')
    expect(s.send).not.toHaveBeenCalled()
  })
  it('checks the address, drops programs, and takes posts from our own pages only', async () => {
    for (const bad of ['', 'ada', 'ada@', 'ada@example', 'a b@example.com', 'ada@example.com, eve@example.com', 'ada@example.com\nBcc: x@example.com']) expect(plainAddress(bad), bad).toBe('')
    const s = service()
    expect(await said(await subscribe(post('ada@'), KEY, s.send))).toEqual([400, 'address'])
    expect(await said(await subscribe(post('ada@example.com', { website: 'spam' }), KEY, s.send))).toEqual([200, 'sent'])
    expect((await subscribe(post('ada@example.com', {}, { 'sec-fetch-site': 'cross-site' }), KEY, s.send)).status).toBe(403)
    expect(s.send).not.toHaveBeenCalled()
  })
  it('once the day’s free emails are used up, people go straight on the list instead of being turned away', async () => {
    const s = service({ 'POST /emails': () => Response.json({ name: 'daily_quota_exceeded' }, { status: 429 }) })
    expect(await said(await subscribe(post('ada@example.com'), KEY, s.send))).toEqual([200, 'on'])
    expect(s.asked.some(a => a.path === '/contacts')).toBe(true)
  })
  it('without the page script it leads to a page that says what happens next', async () => {
    const plain = (email: string) => subscribe(post(email, {}, { accept: 'text/html' }), KEY, service().send)
    expect((await plain('ada@example.com')).headers.get('location')).toBe('/updates/email/sent/')
    expect((await plain('ada')).headers.get('location')).toBe('/updates/#email')
  })
})

describe('the evening email', () => {
  beforeEach(() => forgetSegment())
  const EVENING = new Date('2026-12-26T20:12:00+01:00')
  const run = (s: ReturnType<typeof service>, now = EVENING, files: Record<string, unknown> = { 'updates.json': DATA }) => {
    updatesFile.forget()
    return sendEvening(KEY, github(files), s.send, now).then(async r => (await r.json() as { what: string }).what)
  }
  it('has what went up since the evening before, in the site’s own words, with each reader’s way out', () => {
    const list = todays(DATA, '2026-12-26')
    expect(list.map(u => u.slug)).toEqual(['a-made-up-update-about-voting', 'a-made-up-update-about-a-court'])
    const mail = eveningMail(list, '2026-12-26')
    expect(mail.subject).toBe('A made-up update about where and when to vote, and 1 more')
    expect(mail.html).toContain('21 days to the presidential election')
    expect(mail.html.match(/\{\{\{RESEND_UNSUBSCRIBE_URL\}\}\}/g)).toHaveLength(1)
    expect(mail.text).toContain('Unsubscribe: {{{RESEND_UNSUBSCRIBE_URL}}}')
    expect(mail.preview.length).toBeLessThanOrEqual(140) // its own opening, or the start of the first update
    expect(mail.html + mail.text).not.toMatch(/[\u2013\u2014]/)
    expect(mail.html).not.toContain('<again>')
    expect(eveningMail(list, '2026-12-26', { subject: 'Own words', intro: 'Good evening.' })).toMatchObject({ subject: 'Own words', preview: 'Good evening.' })
    expect([toGo('2027-01-15'), toGo('2027-01-16'), toGo('2027-01-17'), toGo('2027-02-07')]).toEqual(['1 day to the presidential election', 'Election day', '20 days to the governorship elections', ''])
    expect([dayText('2027-01-16'), timeText('2027-01-16T23:05:00Z'), daysTo('2026-12-26', '2027-01-16')]).toEqual(['Saturday 16 January', '12:05 AM', 21])
  })
  it('on a busy day gives five with their first lines, the chosen ones first, and the rest as headlines', () => {
    const many = Array.from({ length: 9 }, (_, i) => good({ slug: `made-up-update-${i + 1}`, title: `Made-up update number ${i + 1} of the day`, text: [`First lines of made-up update ${i + 1}.`], at: `2026-12-26T1${i}:00:00+01:00`, topic: 'Courts' }))
    const list = todays({ updated: '', list: many }, '2026-12-26')
    const mail = eveningMail(list, '2026-12-26', { top: ['made-up-update-2', 'made-up-update-7', 'made-up-update-99'] })
    expect(mail.subject).toBe('Made-up update number 2 of the day, and 8 more')
    expect([...mail.text.matchAll(/First lines of made-up update (\d)/g)].map(m => m[1])).toEqual(['2', '7', '9', '8', '6'])
    expect([...mail.html.split('More updates')[1].matchAll(/number (\d)/g)].map(m => m[1])).toEqual(['5', '4', '3', '1'])
    expect(mail.text.split('More updates')[1]).toContain('Made-up update number 5 of the day\nhttps://whosonmyballot.ng/updates/made-up-update-5/')
    expect(eveningMail(list.slice(0, 7), '2026-12-26').html).not.toContain('More updates')
  })
  it('leaves campaign news out of the emails of the quiet days', () => {
    const at = '2027-01-14T21:00:00+01:00'
    const list = [good({ slug: 'campaign-news', topic: 'Campaign', at }), good({ slug: 'voting-news', at })]
    expect(todays({ updated: '', list }, '2027-01-15').map(u => u.slug)).toEqual(['voting-news'])
    expect(todays({ updated: '', list: list.map(u => ({ ...u, at: '2027-01-13T21:00:00+01:00' })) }, '2027-01-14')).toHaveLength(2)
  })
  it('goes out once a day, in the evening, and only when there is something to send', async () => {
    const s = service()
    expect(await run(s, new Date('2026-12-26T19:30:00+01:00'))).toBe('it goes out in the evening')
    expect(await run(s, EVENING, {})).toBe('nothing today')
    expect(s.send).not.toHaveBeenCalled()
    expect(await run(s, EVENING, { 'updates.json': DATA, 'email.json': { date: '2026-12-26', subject: 'Own words' } })).toBe('sent: 2 updates')
    const made = s.asked.find(a => a.method === 'POST' && a.path === '/broadcasts')!.body!
    expect(made).toMatchObject({ name: 'Evening updates 2026-12-26', segment_id: 'seg', subject: 'Own words', from: 'Who\'s on my ballot? <updates@whosonmyballot.ng>' })
    expect(s.asked.at(-1)).toMatchObject({ method: 'POST', path: '/broadcasts/b1/send' })
    expect(await run(s)).toBe('already sent')
    expect(s.asked.filter(a => a.path.endsWith('/send'))).toHaveLength(1)
    expect(await run(service(), EVENING, { 'updates.json': DATA, 'email.json': { date: '2026-12-25', subject: 'Yesterday' } })).toBe('sent: 2 updates') // yesterday's words are not used
  })
  it('two calls at the same moment send one email', async () => {
    const s = service()
    const both = await Promise.all([run(s), run(s)])
    expect(both.filter(w => w.startsWith('sent'))).toHaveLength(1)
    expect(s.asked.filter(a => a.path.endsWith('/send'))).toHaveLength(1)
  })
  it('an email that can’t be sent is taken away again, so the next call can try', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    const s = service({ 'POST /broadcasts/b1/send': () => Response.json({ name: 'validation_error' }, { status: 422 }) })
    expect(await run(s)).toBe('it did not go out')
    expect(s.casts).toEqual([])
    quiet.mockRestore()
  })
})

// ---------------------------------------------------------------- the tool

describe('the tool that puts updates up (scripts/updates.mjs), on a folder', () => {
  let dir = ''
  beforeAll(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'updates-')) })
  afterAll(() => fs.rmSync(dir, { recursive: true }))
  const run = (...args: string[]) => {
    try {
      return { ok: true, out: execFileSync(process.execPath, ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', 'scripts/updates.mjs', ...args, '--dir', dir, '--now', '2026-12-26 12:00'], { encoding: 'utf8' }) }
    }
    catch (e) {
      return { ok: false, out: String((e as { stdout: string }).stdout) }
    }
  }
  const file = (name: string, body: unknown) => { const f = path.join(dir, name); fs.writeFileSync(f, JSON.stringify(body)); return f }
  const kept = () => (JSON.parse(fs.readFileSync(path.join(dir, 'updates.json'), 'utf8')) as Updates).list
  const { slug: _slug, at: _at, ...typed } = good()

  it('fills in the address and the time, keeps the good ones and says what is wrong with the others', () => {
    const r = run('add', file('new.json', [typed, { ...typed, title: 'A second made-up headline for the list', sources: [] }]))
    expect(r.ok).toBe(true)
    expect(r.out).toContain('Good to go up: A made-up office opens a made-up counter\n  https://whosonmyballot.ng/updates/a-made-up-office-opens-a-made-up-counter/')
    expect(r.out).toContain('Not put up: A second made-up headline for the list\n- It needs an official page')
    expect(kept().map(u => [u.slug, u.at])).toEqual([['a-made-up-office-opens-a-made-up-counter', '2026-12-26T11:00:00.000Z']])
  })
  it('does not say the same news twice, links only to pages the site has, and finds them by name', () => {
    expect(run('add', file('again.json', { ...typed, title: 'Made-up office opens new made-up counter today' })).out).toContain('This looks like an update that is already up')
    expect(run('add', file('link.json', { ...typed, title: 'Something else that is made up entirely', links: [{ text: 'Nowhere', href: '/race/nowhere/' }] })).out).toContain('This site has no page at /race/nowhere/')
    expect(run('pages', 'governor', 'kano').out).toMatch(/^\/race\/feb-2027-governor-kano\/ /m)
  })
  it('puts one right with the time, takes one down with a reason, and keeps the evening’s words', () => {
    expect(run('fix', 'a-made-up-office-opens-a-made-up-counter', file('fix.json', { means: 'Go before four in the afternoon.' })).ok).toBe(true)
    expect(kept()[0]).toMatchObject({ means: 'Go before four in the afternoon.', changed: '2026-12-26T11:00:00.000Z' })
    expect(run('email', '--subject', 'A made-up subject', '--intro', 'Good evening.').ok).toBe(true)
    const words = () => JSON.parse(fs.readFileSync(path.join(dir, 'email.json'), 'utf8')) as unknown
    expect(words()).toEqual({ date: '2026-12-26', subject: 'A made-up subject', intro: 'Good evening.' })
    expect(run('email', '--intro', 'It\'s here.', '--top', 'https://whosonmyballot.ng/updates/a-made-up-office-opens-a-made-up-counter/').ok).toBe(true)
    expect(words()).toEqual({ date: '2026-12-26', intro: 'It’s here.', top: ['a-made-up-office-opens-a-made-up-counter'] })
    expect(run('email', '--top', 'some-other-update')).toEqual({ ok: false, out: 'Not kept.\n- No update of today has the address some-other-update.\n' })
    expect(run('drop', 'a-made-up-office-opens-a-made-up-counter')).toEqual({ ok: false, out: 'Say why, with --why "..."\n' })
    expect(run('drop', 'a-made-up-office-opens-a-made-up-counter', '--why', 'made up').ok).toBe(true)
    expect(kept()).toEqual([])
  })
})

it('every address the functions answer is in vercel.json, with the evening email at 8 PM in Nigeria', () => {
  const v = JSON.parse(fs.readFileSync('vercel.json', 'utf8')) as { rewrites: { source: string, destination: string }[], crons: { path: string, schedule: string }[], functions: Record<string, { includeFiles: string }> }
  const to = (s: string) => v.rewrites.find(r => r.source === s)?.destination
  expect([to('/updates/'), to('/updates/feed.xml'), to('/updates/sitemap.xml'), to('/updates/:slug/picture.png'), to('/updates/:slug/'), to('/api/updates/latest/'), to('/api/subscribe/'), to('/api/updates-email/')])
    .toEqual(['/api/updates?page=list', '/api/updates?page=feed', '/api/updates?page=sitemap', '/api/updates-picture?slug=:slug', '/api/updates?page=:slug', '/api/updates?page=latest', '/api/subscribe', '/api/updates-email'])
  expect(v.crons).toEqual([{ path: '/api/updates-email/', schedule: '0 19 * * *' }])
  expect([v.functions['api/updates.ts'].includeFiles, v.functions['api/updates-picture.ts'].includeFiles]).toEqual(['frames/**', 'src/assets/fonts/*.ttf'])
})

// Vercel compiles our functions to CommonJS, import() included, and its Node refuses to require an ES module (26 Dec 2026: the
// pictures worked everywhere but there).
it('every function loads the way Vercel runs it, and the picture is drawn there', async () => {
  const dir = path.resolve('node_modules/.cache/functions-test')
  fs.rmSync(dir, { recursive: true, force: true })
  const ts = (folder: string) => fs.readdirSync(folder).filter(f => f.endsWith('.ts')).map(f => `${folder}/${f}`)
  const api = ts('api')
  await build({ entryPoints: [...api, ...ts('src/lib')], outdir: dir, outbase: '.', format: 'cjs', platform: 'node', supported: { 'dynamic-import': false }, logLevel: 'silent' })
  for (const f of ['src/lib/picture-parts.cjs', 'src/assets/mark.mjs']) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true })
    fs.copyFileSync(f, path.join(dir, f))
  }
  const script = `
    const at = ${JSON.stringify(dir)}
    const has = ${JSON.stringify(api)}.map(f => Object.keys(require(at + '/' + f.replace(/ts$/, 'js'))).some(k => k === 'GET' || k === 'POST'))
    const list = require('node:fs').readFileSync('tests/fixtures/updates/updates.json')
    const github = async u => new Response(String(u).includes('info/refs') ? 'a'.repeat(40) + ' refs/heads/updates\\n' : list)
    require(at + '/src/lib/updates-picture.js').updatePicture(new Request('https://x/api/updates-picture?slug=a-made-up-update-about-voting'), github)
      .then(r => console.log(JSON.stringify([has, r.status, r.headers.get('content-type')])))`
  const out = execFileSync(process.execPath, ['--no-experimental-require-module', '-e', script], { encoding: 'utf8' })
  expect(JSON.parse(out)).toEqual([api.map(() => true), 200, 'image/png'])
})
