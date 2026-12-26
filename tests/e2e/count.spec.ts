import fs from 'node:fs'

import AxeBuilder from '@axe-core/playwright'
import { expect, type Page, test } from '@playwright/test'

// The live count (owner, 26 Dec 2026), with the results file made up here and handed to the page in place of the real one.
// Every figure follows a rule (a party's place in the ballot times something), so none can pass for a real one.
interface Race { id: string, office: string, candidates: { party: string, ballot_position: number, candidate: { name: string } }[] }
const races = (f: string) => JSON.parse(fs.readFileSync(`data/generated/races/${f}.json`, 'utf8')) as Race[]
const parties = (r: Race) => r.candidates.filter(c => c.candidate.name).sort((a, b) => a.ballot_position - b.ballot_position).map(c => c.party)
const PRES = parties(races('jan-2027').find(r => r.office === 'president')!)
const KANO = parties(races('feb-2027').find(r => r.id === 'feb-2027-governor-kano')!)
const made = (list: string[], times: number, over: Record<string, number> = {}) => ({ ...Object.fromEntries(list.map((p, i) => [p, (i + 1) * times])), ...over })
const NIGHT = '2027-01-17T22:00:00+01:00'
const [first, last] = [PRES[0], PRES.at(-1)!]
/** Kano, where everyone has their usual tens, and Lagos, where the first party on the ballot has nearly everything. */
const TWO = {
  updated: '2027-01-17T20:45:00.000Z',
  places: {
    19: { votes: made(PRES, 10), source: 'A station', link: 'https://example.com/kano', at: '2027-01-17T21:42:00+01:00' },
    24: { votes: made(PRES, 10, { [first]: 1_000_000 }), source: 'Another station', link: 'javascript:alert(1)', at: '2027-01-17T19:05:00+01:00' },
  },
}
const kano = PRES.reduce((s, _, i) => s + (i + 1) * 10, 0)
const n = (x: number) => x.toLocaleString('en-GB')

/** Hands the page these files, and keeps a list of what it asked for. A function is asked again every time. */
async function serve(page: Page, files: Record<string, object | (() => object | number)>) {
  const asked: string[] = []
  await page.route('**/api/results/**', async (route) => {
    const name = new URL(route.request().url()).pathname.replace('/api/results/', '').replace(/\/$/, '')
    asked.push(name)
    const f = files[name] ?? {}
    const body = typeof f === 'function' ? f() : f
    if (typeof body === 'number') return route.fulfill({ status: body, body: '' })
    return route.fulfill({ json: body })
  })
  return asked
}
const order = (page: Page, root: string) => page.locator(`${root} .lv > li:not([hidden])`).evaluateAll(l => l.map(x => (x as HTMLElement).dataset.party))
const row = (page: Page, party: string) => page.locator(`#president .lv > li[data-party="${party}"]`)

test.beforeEach(({ page }) => page.emulateMedia({ reducedMotion: 'reduce' }))

test('nothing is asked for until voting has ended, and what is asked says nothing about the visitor', async ({ page }) => {
  const asked = await serve(page, { president: TWO })
  for (const t of ['2026-12-26T12:00:00+01:00', '2027-01-16T14:29:00+01:00']) {
    await page.clock.setFixedTime(new Date(t))
    await page.goto('/results/')
    await page.getByLabel('Your state').selectOption({ label: 'Kano' })
    await page.waitForTimeout(150)
  }
  expect(asked).toEqual([])
  await page.clock.setFixedTime(new Date('2027-01-16T14:30:00+01:00'))
  const request = page.waitForRequest('**/api/results/**')
  await page.goto('/results/')
  await page.getByLabel('Your state').selectOption({ label: 'Lagos' })
  const r = await request
  expect([r.method(), new URL(r.url()).pathname, new URL(r.url()).search, r.postData(), r.headers()['referer']]).toEqual(['GET', '/api/results/president/', '', null, undefined])
  await expect(page.locator('#president [data-where]')).toHaveText('Lagos')
  expect(asked).toEqual(['president']) // the Governor tab has nothing to ask before 6 February, and a pick asks for nothing
})

test('after voting and before the first result, the board waits and everyone on the ballot is still shown', async ({ page }) => {
  await serve(page, {})
  await page.clock.setFixedTime(new Date('2027-01-16T20:00:00+01:00'))
  await page.goto('/results/')
  const p = page.locator('#president')
  await expect(p.locator('.board-left')).toHaveText('0of 37 states in')
  await expect(p.locator('[data-waiting]')).toHaveText('Voting is over and the count is on. The first results will show here.')
  await page.getByLabel('Your state').selectOption({ label: 'Kano' })
  await expect(p.locator('[data-said]')).toHaveText('Kano’s result isn’t in yet.')
  await expect(p.locator('.on-ballot')).toBeVisible()
  await expect(p.locator('.count')).toBeHidden()
})

test('the count: the board, the map, everyone by votes, and one state at a time', async ({ page }) => {
  await serve(page, { president: TWO })
  await page.clock.setFixedTime(new Date(NIGHT))
  await page.goto('/results/')
  const p = page.locator('#president')
  await expect(p.locator('.board-day')).toHaveText('Counting')
  await expect(p.locator('.board-hours')).toHaveText('Updated 9:45 PM, Sunday 17 January')
  await expect(p.locator('.board-left')).toHaveText('2of 37 states in')
  await expect(p.locator('[data-chips] span')).toHaveText(['From A station and Another station', 'INEC hasn’t declared a winner yet'])
  await expect(p.locator('[data-waiting]')).toBeHidden()
  await expect(p.locator('.on-ballot')).toBeHidden()
  await expect(page.locator('.lead')).toHaveText('The count for President, state by state, as the results are announced. Results for Governor will appear here from 6 February 2027.')
  expect((await p.locator('.map path[data-in]').evaluateAll(l => l.map(x => (x as SVGElement).dataset.state))).sort()).toEqual(['19', '24'])

  await expect(p.locator('[data-where]')).toHaveText('All of Nigeria so far')
  const all = 2 * kano - 10 + 1_000_000
  await expect(p.locator('[data-total]')).toHaveText(`${n(all)} votes counted`)
  await expect(p.locator('[data-note]')).toHaveText('Added up from the states, as announced on official pages and handles. Not final until INEC declares the result.')
  expect(await order(page, '#president')).toEqual([first, ...PRES.slice(1).reverse()])
  await expect(row(page, first).locator('[data-votes]')).toHaveText(n(1_000_010))
  await expect(row(page, first).locator('[data-percent]')).toHaveText(`${(100 * 1_000_010 / all).toFixed(1)}%`)
  await expect(row(page, first).locator('[data-quarter]')).toHaveText('A quarter of the votes in 1 state')
  await expect(row(page, last).locator('[data-quarter]')).toHaveText('A quarter of the votes in 0 states')
  await expect(p.locator('.lv > li[data-party="A"]')).toBeHidden() // no candidate and no figure

  await page.getByLabel('Your state').selectOption({ label: 'Kano' })
  await expect(p.locator('[data-said]')).toHaveText('Kano’s result is in. It is shown below.')
  await expect(p.locator('[data-where]')).toHaveText('Kano')
  await expect(p.locator('[data-total]')).toHaveText(`${n(kano)} votes counted`)
  await expect(p.locator('[data-note]')).toHaveText('As announced on an official page or handle. Not final until INEC declares the result.')
  await expect(p.locator('[data-chips] span')).toHaveText(['From A station', 'Announced 9:42 PM, 17 January', 'INEC hasn’t declared a winner yet'])
  expect(await order(page, '#president')).toEqual([...PRES].reverse())
  await expect(row(page, last).locator('[data-quarter]')).toBeHidden()
  await expect(p.locator('.board-go')).toBeHidden()
  // a state with no result yet, tapped on the map: the whole country again, and the page says why
  await p.locator('path[data-state="12"]').click()
  await expect(page.getByLabel('Your state')).toHaveValue('12')
  await expect(p.locator('[data-said]')).toHaveText('Edo’s result isn’t in yet.')
  await expect(p.locator('[data-where]')).toHaveText('All of Nigeria so far')
  await page.getByLabel('Your state').selectOption({ label: 'All of Nigeria' })
  await expect(p.locator('[data-said]')).toHaveText('')
  await expect(p.locator('path.picked')).toHaveCount(0)

  await p.getByText('Where each state’s figures come from').click()
  const from = p.locator('.lv-from li:not([hidden])')
  await expect(from).toHaveText([`Kano${n(kano)} votesA station9:42 PM, 17 January`, `Lagos${n(kano - 10 + 1_000_000)} votesAnother station7:05 PM, 17 January`])
  await expect(from.first().getByRole('link')).toHaveAttribute('href', 'https://example.com/kano')
  await expect(from.last().getByRole('link')).toHaveCount(0) // not a plain web address, so not a link
})

test('new figures come in by themselves within a minute, a missed one is made up for, and the declaration ends it', async ({ page }) => {
  const winner = { party: 'NRM', source: 'INEC', at: '2027-01-17T22:01:00+01:00' }
  const third = { ...TWO, updated: '2027-01-17T21:02:00.000Z', places: { ...TWO.places, 37: { votes: made(PRES, 10, { [last]: 5_000_000 }), source: 'A station', at: '2027-01-17T22:01:00+01:00' } } }
  let step = 0
  const asked = await serve(page, { president: () => [TWO, 503, third, { ...third, updated: '2027-01-17T21:05:00.000Z', winner }][Math.min(step++, 3)] })
  await page.clock.install({ time: new Date(NIGHT) })
  await page.goto('/results/')
  const p = page.locator('#president')
  await expect(p.locator('.board-left')).toHaveText('2of 37 states in')
  await p.getByRole('link', { name: races('jan-2027').find(r => r.office === 'president')!.candidates.find(c => c.party === last)!.candidate.name }).focus()

  await page.clock.runFor(60_000)
  await expect.poll(() => asked.length).toBe(2) // the server was busy: nothing changes
  await expect(p.locator('.board-left')).toHaveText('2of 37 states in')
  await page.clock.runFor(60_000)
  await expect(p.locator('.board-left')).toHaveText('3of 37 states in')
  expect((await order(page, '#president'))[0]).toBe(last)
  await expect(row(page, last).getByRole('link')).toBeFocused() // its row moved to the top, and the keyboard is still on it
  await page.clock.runFor(60_000)
  await expect(p.locator('.board-day')).toHaveText('Declared')
  await expect(p.locator('.board-hours')).toHaveText('By INEC at 10:01 PM, Sunday 17 January')
  await expect(p.locator('.lv-won:visible')).toHaveCount(1)
  await expect(p.locator('[data-note]')).toHaveText('Added up from the states, as announced on official pages and handles.')
  await expect(row(page, 'NRM').locator('.lv-won')).toHaveText('Declared the winner by INEC')
  await page.clock.runFor(10 * 60_000)
  expect(asked).toHaveLength(4)
})

test('a page in the background asks for nothing, and asks at once when it is looked at again', async ({ page }) => {
  await page.addInitScript(() => { Object.defineProperty(document, 'hidden', { get: () => (globalThis as { away?: boolean }).away === true }) })
  const asked = await serve(page, { president: TWO })
  await page.clock.install({ time: new Date(NIGHT) })
  await page.goto('/results/')
  await expect(page.locator('#president .board-day')).toHaveText('Counting')
  const look = (away: boolean) => page.evaluate((a) => { (globalThis as { away?: boolean }).away = a; document.dispatchEvent(new Event('visibilitychange')) }, away)
  await look(true)
  await page.clock.runFor(10 * 60_000)
  expect(asked).toHaveLength(1)
  await look(false)
  await expect.poll(() => asked.length).toBe(2)
  await look(false) // straight away again: once is enough
  await page.clock.runFor(60 * 60_000) // an hour in a moment: the first quarter of it every minute, then every three
  await expect.poll(() => asked.length).toBeGreaterThan(28) // the last of them are still on their way when the hour is over
  await page.waitForTimeout(300)
  expect(asked.length).toBeLessThan(35)
})

test('governors: the tab lights the states that are in, and a state’s page counts by LGA or all at once', async ({ page }) => {
  const votes = made(KANO, 10)
  const at = '2027-02-07T01:10:00+01:00'
  await serve(page, {
    'president': { ...TWO, winner: { party: 'NRM', source: 'INEC', at: NIGHT } },
    'governor': { updated: at, states: { 19: {}, 24: { winner: 'NRM' } } },
    'governor/kano': { updated: at, places: { '19/01': { votes, source: 'A station', at } } },
    'governor/lagos': { updated: at, places: {}, whole: { votes: made(parties(races('feb-2027').find(r => r.id === 'feb-2027-governor-lagos')!), 10), source: 'A station', at } },
  })
  await page.clock.setFixedTime(new Date('2027-02-07T02:00:00+01:00'))
  await page.goto('/results/#governor')
  const g = page.locator('#governor')
  await expect(g.locator('.board-left')).toHaveText('2of 28 states in')
  await expect(g.locator('[data-chips]')).toHaveText('1 declared by INEC so far')
  expect((await g.locator('.map path[data-in]').evaluateAll(l => l.map(x => (x as SVGElement).dataset.state))).sort()).toEqual(['19', '24'])
  await expect(g.getByText('Result in', { exact: true }).locator('visible=true')).toHaveCount(2)
  await expect(page.locator('.lead')).toHaveText('The result for President, as INEC declared it. The count for Governor is on in the states that voted.')

  await g.getByRole('link', { name: /^Kano/ }).click()
  await expect(page.locator('.board-left')).toHaveText('1of 44 LGAs in')
  await expect(page.locator('[data-where]')).toHaveText('Kano so far')
  await page.getByLabel('Local government area').selectOption({ label: 'Ajingi' })
  await expect(page.locator('[data-where]')).toHaveText('Ajingi')
  await expect(page.locator('[data-said]')).toHaveText('Ajingi’s result is in. It is shown below.')
  await page.getByLabel('Local government area').selectOption({ label: 'Albasu' })
  await expect(page.locator('[data-said]')).toHaveText('Albasu’s result isn’t in yet.')

  await page.goto('/results/governor/lagos/')
  await expect(page.locator('.board-left')).toHaveText('All inthe whole state at once')
  await expect(page.locator('[data-where]')).toHaveText('Lagos')
  await expect(page.locator('[data-board-pick]')).toBeHidden()
  await expect(page.locator('.lv-q:visible, .lv-from:visible')).toHaveCount(0) // no LGA by LGA figures to speak of
})

test('on phones the biggest figures and the longest names fit, with the count on', async ({ browser }) => {
  const big = { ...TWO, places: { ...TWO.places, 37: { votes: made(PRES, 987_654), source: 'A television station with a very long name', at: '2027-01-17T21:42:00+01:00' } } }
  for (const width of [320, 360, 393, 768, 1280]) {
    const context = await browser.newContext({ bypassCSP: true, viewport: { width, height: 800 } })
    const page = await context.newPage()
    await serve(page, { president: big })
    await page.clock.setFixedTime(new Date(NIGHT))
    for (const font of ['"Liberation Sans", Arial, sans-serif', '"DejaVu Sans", Verdana, sans-serif']) {
      await page.goto('/results/')
      await page.addStyleTag({ content: `body { font-family: ${font} !important }` })
      await page.getByText('Where each state’s figures come from').click()
      const m = await page.evaluate(() => {
        const box = (e: Element) => e.getBoundingClientRect()
        const out: string[] = []
        for (const card of document.querySelectorAll('#president .lv > li:not([hidden])')) {
          for (const e of card.querySelectorAll('*:not(svg *)')) if (box(e).width > 0 && (box(e).right > box(card).right + 0.5 || box(e).left < box(card).left - 0.5)) out.push(`${(card as HTMLElement).dataset.party} ${e.className}`)
          const range = document.createRange()
          range.selectNodeContents(card.querySelector('.lv-name')!)
          const names = [...range.getClientRects()]
          const num = box(card.querySelector('.lv-n')!)
          if (names.some(r => r.right > num.left && r.bottom > num.top + 1 && r.top < num.bottom - 1)) out.push(`${(card as HTMLElement).dataset.party} runs into its figure`)
        }
        const board = box(document.querySelector('#president .board')!)
        for (const e of document.querySelectorAll('#president .board *')) if (!e.closest('.board-title') && box(e).width > 0 && box(e).right > board.right + 0.5) out.push(e.className.toString() || e.tagName)
        return { out, sideways: document.documentElement.scrollWidth - innerWidth }
      })
      expect(m, `${width} ${font}`).toEqual({ out: [], sideways: 0 })
    }
    await context.close()
  }
})

test('the count has no accessibility problems', async ({ page }) => {
  await serve(page, { president: { ...TWO, winner: { party: first, source: 'INEC', at: NIGHT } } })
  await page.clock.setFixedTime(new Date(NIGHT))
  await page.goto('/results/')
  await expect(page.locator('#president .board-day')).toHaveText('Declared')
  await page.getByText('Where each state’s figures come from').click()
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()
  expect(violations.map(v => `${v.id}: ${v.nodes.map(x => x.target).join(' ')}`)).toEqual([])
})
