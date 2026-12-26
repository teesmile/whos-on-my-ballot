import AxeBuilder from '@axe-core/playwright'
import { expect, type Page, type Route, test } from '@playwright/test'

import { settled } from './settled'

// The Updates pages (owner, 26 Dec 2026), made on the spot by the same code as the live ones, from made-up updates
// (tests/fixtures/updates). The email end is tested on its own (tests/unit/updates.test.ts); here it is stood in for.
const ONE = '/updates/a-made-up-update-about-voting/'
const API = '**/api/subscribe/'

const answers = (page: Page, status: number, said: string) => page.route(API, (r: Route) => r.fulfill({ status, json: { said } }))
const box = (page: Page) => page.getByRole('region', { name: 'One email every evening' })

test('the list has the newest first, by day; a card opens its page wherever it is tapped, and the page says where it is from', async ({ page }) => {
  await page.goto('/updates/')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Updates')
  await expect(page.locator('.up-first h2')).toHaveText('A made-up update about where and when to vote')
  await expect(page.locator('.up-day h2').nth(1)).toContainText('Friday 25 December')
  await expect(page.locator('.up-list .up-card').first()).toContainText('A made-up court sits on a made-up Saturday & adjourns <again>')
  await page.locator('.up-first .up-text').click({ force: true }) // the headline's link lies over the whole card
  await expect(page).toHaveURL(new RegExp(`${ONE}$`))
  await expect(page.getByText('10:42 AM, Saturday 26 December')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'What it means for you' })).toBeVisible()
  await expect(page.getByRole('link', { name: /^INEC\s*inecnigeria\.org$/ })).toHaveAttribute('href', 'https://inecnigeria.org/made-up/')
  const here = page.getByRole('link', { name: 'Election day', exact: true })
  await here.scrollIntoViewIfNeeded()
  await expect(here).toHaveCSS('opacity', '1')
  await expect(page.getByRole('link', { name: 'Share on WhatsApp' })).toHaveAttribute('href', /^https:\/\/wa\.me\/\?text=A%20made-up%20update/)
  await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'All updates' }).click()
  await page.getByRole('link', { name: 'Older updates' }).click()
  await expect(page).toHaveURL(/\/updates\/page-2\/$/)
  await expect(page.getByRole('link', { name: 'Newer updates' })).toBeVisible()
})

test('a shared update brings its own picture, with its headline on it', async ({ page }) => {
  await page.goto(ONE)
  const picture = await page.locator('meta[property="og:image"]').getAttribute('content')
  expect(picture).toMatch(/^https:\/\/whosonmyballot\.ng\/updates\/a-made-up-update-about-voting\/picture\.png\?v=/)
  const r = await page.request.get(new URL(picture!).pathname)
  expect([r.status(), r.headers()['content-type']]).toEqual([200, 'image/png'])
  expect((await r.body()).byteLength).toBeGreaterThan(20_000)
})

test('an address with nothing at it says so, and is a 404', async ({ page }) => {
  const r = await page.goto('/updates/nobody-wrote-this/')
  expect(r!.status()).toBe(404)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('This update isn’t here')
  await page.getByRole('main').getByRole('link', { name: 'All updates' }).click()
  await expect(page).toHaveURL(/\/updates\/$/)
})

test('the pages fit every screen, and the email field is large enough that a phone doesn’t zoom in on it', async ({ page }) => {
  for (const width of [320, 360, 390, 768, 960, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    for (const path of ['/updates/', ONE, '/updates/email/sent/']) {
      await page.goto(path)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${width} ${path}`).toBeLessThanOrEqual(0)
    }
  }
  await page.goto('/updates/')
  const field = box(page).getByLabel('Your email address')
  expect(await field.evaluate(e => Number.parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(16)
  expect((await box(page).getByRole('button', { name: 'Email me' }).boundingBox())!.height).toBeGreaterThanOrEqual(44)
})

test('the email box sends the address once, says what happens next and empties the field', async ({ page }) => {
  const got: { body: string, type: string | null }[] = []
  await page.route(API, async (r) => {
    got.push({ body: r.request().postData()!, type: await r.request().headerValue('content-type') })
    await new Promise(done => setTimeout(done, 300))
    await r.fulfill({ json: { said: 'sent' } })
  })
  await page.goto('/updates/')
  const field = box(page).getByLabel('Your email address')
  await field.fill('ada@example.com')
  await box(page).getByRole('button', { name: 'Email me' }).click()
  await expect(box(page).getByRole('button')).toBeDisabled()
  await page.keyboard.press('Enter') // pressed again while it is on its way
  await expect(box(page).getByRole('status')).toContainText('Check your email')
  await expect(field).toHaveValue('')
  await expect(box(page).getByRole('button', { name: 'Email me' })).toBeEnabled()
  expect(got).toHaveLength(1)
  expect(Object.fromEntries(new URLSearchParams(got[0].body))).toEqual({ email: 'ada@example.com', website: '' })
  await expect(page).toHaveURL(/\/updates\/$/)
  expect(await page.evaluate(() => ({ local: localStorage.length, session: sessionStorage.length, cookie: document.cookie }))).toEqual({ local: 0, session: 0, cookie: '' })
})

test('when it doesn’t go through, the address stays and the words say what to do', async ({ page }) => {
  await answers(page, 502, 'failed')
  await page.goto(ONE)
  const field = box(page).getByLabel('Your email address')
  await field.fill('ada@example.com')
  await field.press('Enter')
  await expect(box(page).getByRole('status')).not.toBeEmpty()
  await expect(field).toHaveValue('ada@example.com')
  await page.unroute(API)
  await page.route(API, r => r.abort())
  await field.press('Enter')
  await expect(box(page).getByRole('button', { name: 'Email me' })).toBeEnabled()
  await expect(field).toHaveValue('ada@example.com')
})

test('the home page shows the newest four headlines on its first screen without moving anything, and does without them', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  let go = () => {}
  const wait = new Promise<void>((done) => { go = done })
  await page.route('**/api/updates/latest/', async (r) => { await wait; await r.continue() })
  await page.goto('/')
  const card = page.getByRole('region', { name: 'Latest updates' })
  const button = card.getByRole('link', { name: 'All updates' })
  await settled(page)
  const before = (await button.boundingBox())!.y
  go()
  await expect(card.getByRole('listitem')).toHaveCount(4)
  expect(Math.abs((await button.boundingBox())!.y - before)).toBeLessThanOrEqual(12)
  await expect(card.getByRole('link', { name: 'A made-up update about where and when to vote' })).toHaveAttribute('href', ONE)
  await page.unroute('**/api/updates/latest/')
  await page.route('**/api/updates/latest/', r => r.abort())
  await page.goto('/')
  await expect(card.getByRole('listitem')).toHaveCount(0)
  await expect(button).toBeVisible()
  await expect.poll(async () => (await card.locator('ul').boundingBox())?.height ?? 0).toBeLessThan(5)
})

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false })
  test('the updates are all there, and the email box is a plain form', async ({ page }) => {
    await page.goto('/updates/')
    await expect(page.locator('.up-card')).toHaveCount(30)
    await page.route(API, r => r.fulfill({ status: 303, headers: { location: '/updates/email/sent/' } }))
    await box(page).getByLabel('Your email address').fill('ada@example.com')
    await box(page).getByRole('button', { name: 'Email me' }).click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Check your email')
  })
})

for (const url of ['/updates/', ONE, '/updates/a-made-up-update-about-a-court/', '/updates/nobody-wrote-this/', '/updates/email/sent/', '/updates/email/on/', '/updates/email/again/']) {
  test(`axe finds no violations: ${url}`, async ({ page }) => {
    await page.goto(url)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await settled(page)
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()
    expect(violations.map(v => `${v.id}: ${v.nodes.length} nodes`)).toEqual([])
  })
}
