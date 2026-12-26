import AxeBuilder from '@axe-core/playwright'
import { expect, type Page, test } from '@playwright/test'
import sharp from 'sharp'

import { settled } from './settled'

// The photo page (owner, 25 Dec 2026). The email end is tested on its own (tests/unit/photo-form.test.ts); here it is stood in for.
const GWALE = '/c/feb-2027-sha-kano-gwale-ndc/'
const API = '**/api/send-photo/'

/** A phone's photo: large, held sideways, with the place it was taken inside the file. */
const phonePhoto = () => sharp({ create: { width: 2400, height: 1800, channels: 3, background: '#4a7a5c' } })
  .withExif({ IFD0: { Make: 'TestPhone' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '9/1 4/1 0/1' } }).withMetadata({ orientation: 6 }).jpeg().toBuffer()

/** Stand in for the email end; every part of each request is kept. */
async function inbox(page: Page, status = 200) {
  const got: Record<string, string | Buffer>[] = []
  await page.route(API, async (route) => {
    const req = route.request()
    expect(req.method()).toBe('POST')
    const type = await req.headerValue('content-type')
    const form = await new Response(req.postDataBuffer() as Uint8Array<ArrayBuffer>, { headers: { 'content-type': type! } }).formData()
    const one: Record<string, string | Buffer> = {}
    for (const [k, v] of form) one[k] = typeof v === 'string' ? v : Buffer.from(await v.arrayBuffer())
    got.push(one)
    await route.fulfill({ status, json: { ok: status === 200 } })
  })
  return got
}

const pickPhoto = async (page: Page, buffer: Buffer) => page.locator('input[type="file"]').setInputFiles({ name: 'IMG_2041.jpg', mimeType: 'image/jpeg', buffer })

test('from a candidate without a photo: two taps and a photo, and it is with us', async ({ page }) => {
  const got = await inbox(page)
  await page.goto(GWALE)
  await expect(page.getByText('No photo yet')).toBeVisible()
  await page.getByRole('link', { name: 'Send a photo' }).click()
  await expect(page).toHaveURL(/\/send-photo\/#19\/feb-2027-sha-kano-gwale-ndc$/)
  await expect(page.getByText('ABDULHADI DALHATU AYUBA')).toBeVisible()
  await expect(page.getByText('NDC, State House of Assembly: Gwale')).toBeVisible()
  await expect(page.getByLabel('Candidate’s name')).toBeHidden()
  await pickPhoto(page, await phonePhoto())
  await expect(page.getByRole('img', { name: 'The photo you chose' })).toBeVisible()
  await page.getByRole('button', { name: 'Send the photo' }).click()
  await expect(page.getByRole('heading', { name: 'We’ve got it. Thank you.' })).toBeFocused()
  await expect(page.getByText('Your photo of ABDULHADI DALHATU AYUBA is with us.')).toBeVisible()
  expect(got).toHaveLength(1)
  expect(got[0]).toMatchObject({ id: 'feb-2027-sha-kano-gwale-ndc', name: 'ABDULHADI DALHATU AYUBA', party: 'NDC', has: '', link: '', email: '', website: '' })
  // what left the phone: a smaller copy, the right way up, without the phone's hidden notes
  const sent = await sharp(got[0].photo as Buffer).metadata()
  expect([sent.format, sent.width, sent.height]).toEqual(['jpeg', 1200, 1600])
  expect(sent.exif).toBeUndefined()
  await page.getByRole('link', { name: 'Back to their page' }).click()
  await expect(page).toHaveURL(new RegExp(`${GWALE}$`))
})

test('from the address alone: choose the state, type part of the name, tap it, send', async ({ page }) => {
  const got = await inbox(page)
  await page.goto('/send-photo/')
  await page.getByLabel('State', { exact: true }).selectOption({ label: 'Kano' })
  await page.getByLabel('Candidate’s name').fill('dalhatu ayuba')
  await page.getByRole('button', { name: /ABDULHADI DALHATU AYUBA/ }).click()
  await pickPhoto(page, await phonePhoto())
  await page.getByLabel(/A link that shows it’s them/).fill('https://example.org/news')
  await page.getByLabel(/Your email/).fill('sender@example.org')
  await page.getByRole('button', { name: 'Send the photo' }).click()
  await expect(page.getByRole('heading', { name: 'We’ve got it. Thank you.' })).toBeVisible()
  expect(got[0]).toMatchObject({ id: 'feb-2027-sha-kano-gwale-ndc', link: 'https://example.org/news', email: 'sender@example.org' })
  // the two buttons that follow are the same size, stacked on a phone and side by side on a wide screen
  for (const width of [360, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    const [again, back] = await Promise.all([page.getByRole('button', { name: 'Send another photo' }), page.getByRole('link', { name: 'Back to their page' })].map(async x => (await x.boundingBox())!))
    expect([back.width, back.height], String(width)).toEqual([again.width, again.height])
  }
  // and again, from an empty form
  await page.getByRole('button', { name: 'Send another photo' }).click()
  await expect(page.getByLabel('State', { exact: true })).toBeFocused()
  await expect(page.getByRole('img', { name: 'The photo you chose' })).toBeHidden()
  await expect(page.getByLabel(/Your email/)).toHaveValue('')
})

test('from a race: its own names are there to tap', async ({ page }) => {
  await page.goto('/race/feb-2027-sha-kano-gwale/')
  await page.getByRole('link', { name: 'Send a photo' }).click()
  const names = page.locator('.photo-hits li button')
  await expect(names.first()).toBeVisible()
  const all = await names.count()
  expect(all).toBeGreaterThan(3)
  await page.getByLabel('Candidate’s name').fill('dalhatu ayuba')
  await expect(names).toHaveCount(1)
  await names.first().click()
  await page.getByRole('button', { name: 'Change' }).click()
  await expect(page.getByLabel('Candidate’s name')).toBeFocused()
})

test('a blank form can’t be sent, and each message says what is missing', async ({ page }) => {
  const got = await inbox(page)
  await page.goto('/send-photo/')
  const send = page.getByRole('button', { name: 'Send the photo' })
  const says = page.getByRole('alert')
  await send.click()
  await expect(says).toHaveText('Pick the candidate first: choose the state, then type the name.')
  await expect(page.getByLabel('State', { exact: true })).toBeFocused()
  await page.getByLabel('State', { exact: true }).selectOption({ label: 'Kano' })
  await page.getByLabel('Candidate’s name').fill('dalhatu ayuba')
  await expect(page.getByRole('button', { name: /ABDULHADI DALHATU AYUBA/ })).toBeVisible()
  await send.click()
  await expect(says).toHaveText('Pick the candidate first: type the name and tap it.')
  await page.getByRole('button', { name: /ABDULHADI DALHATU AYUBA/ }).click()
  await send.click()
  await expect(says).toHaveText('Add the photo first.')
  await page.locator('input[type="file"]').setInputFiles({ name: 'cv.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 not a photo') })
  await expect(page.getByText('can’t open that file as a picture')).toBeVisible()
  await send.click()
  await expect(says).toHaveText('Add the photo first.')
  await pickPhoto(page, await phonePhoto())
  await page.getByLabel(/Your email/).fill('not an address')
  await send.click()
  await expect(says).toHaveText('Check your email address, or leave it empty.')
  expect(got).toHaveLength(0)
})

test('send pressed while the photo is still opening: it goes as soon as it’s ready, and the last photo chosen is the one sent', async ({ page }) => {
  // A slow phone: the first photo takes two seconds to open, the second half a second.
  await page.addInitScript(() => {
    const decode = HTMLImageElement.prototype.decode
    let slow = 2000
    HTMLImageElement.prototype.decode = async function () {
      const ms = slow
      slow = 500
      await new Promise(r => setTimeout(r, ms))
      return decode.call(this)
    }
  })
  const got = await inbox(page)
  await page.goto('/send-photo/#19/feb-2027-sha-kano-gwale-ndc')
  await expect(page.getByText('ABDULHADI DALHATU AYUBA')).toBeVisible()
  await pickPhoto(page, await phonePhoto())
  await expect(page.getByText('Opening the photo...')).toBeVisible()
  await pickPhoto(page, await sharp({ create: { width: 900, height: 900, channels: 3, background: '#aa3311' } }).jpeg().toBuffer())
  await page.getByRole('button', { name: 'Send the photo' }).click()
  await expect(page.getByRole('button', { name: 'Sending...' })).toBeDisabled()
  // nothing can put another candidate's name or another photo on the screen in the meantime
  await expect(page.getByRole('button', { name: 'Change' })).toBeDisabled()
  await expect(page.locator('input[type="file"]')).toBeDisabled()
  await expect(page.getByRole('heading', { name: 'We’ve got it. Thank you.' })).toBeVisible()
  expect(got).toHaveLength(1)
  const { width, height } = await sharp(got[0].photo as Buffer).metadata()
  expect([width, height]).toEqual([900, 900])
})

test('a name INEC doesn’t list can still be sent as typed', async ({ page }) => {
  const got = await inbox(page)
  await page.goto('/send-photo/#19')
  await page.getByLabel('Candidate’s name').fill('Zzyzx Qwerty')
  await expect(page.getByText('INEC’s list has no candidate by that name in Kano.')).toBeVisible()
  await page.getByRole('button', { name: 'Send it with the name I typed' }).click()
  await pickPhoto(page, await phonePhoto())
  await page.getByRole('button', { name: 'Send the photo' }).click()
  await expect(page.getByRole('heading', { name: 'We’ve got it. Thank you.' })).toBeVisible()
  expect(got[0]).toMatchObject({ id: '', name: 'Zzyzx Qwerty', race: 'Kano' })
})

test('when it doesn’t go through, nothing is lost and the page says what to do', async ({ page }) => {
  await inbox(page, 502)
  await page.goto('/send-photo/#19/feb-2027-sha-kano-gwale-ndc')
  await pickPhoto(page, await phonePhoto())
  const send = page.getByRole('button', { name: 'Send the photo' })
  await send.click()
  await expect(page.getByRole('alert')).toHaveText('It didn’t send. Press send again, or email the photo to the address below.')
  await expect(page.getByRole('img', { name: 'The photo you chose' })).toBeVisible()
  await expect(page.getByText('ABDULHADI DALHATU AYUBA')).toBeVisible()
  await page.unroute(API)
  await inbox(page)
  await send.click()
  await expect(page.getByRole('heading', { name: 'We’ve got it. Thank you.' })).toBeVisible()
})

test('nothing leaves the page before "Send the photo", and it stores nothing', async ({ page }) => {
  const seen: { method: string, url: string }[] = []
  page.on('request', r => seen.push({ method: r.method(), url: r.url() }))
  await page.goto('/send-photo/#19')
  await page.getByLabel('Candidate’s name').fill('dalhatu ayuba')
  await page.getByRole('button', { name: /ABDULHADI DALHATU AYUBA/ }).click()
  await pickPhoto(page, await phonePhoto())
  await expect(page.getByRole('img', { name: 'The photo you chose' })).toBeVisible()
  await page.getByLabel(/Your email/).fill('sender@example.org')
  const real = seen.filter(r => !r.url.startsWith('data:'))
  expect(real.every(r => r.method === 'GET' && new URL(r.url).origin === 'http://localhost:4322' && !new URL(r.url).search)).toBe(true)
  expect(real.map(r => new URL(r.url).pathname)).toContain('/data/candidates/19.json')
  for (const typed of ['dalhatu', 'sender']) expect(real.some(r => r.url.includes(typed)), typed).toBe(false)
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie])).toEqual([0, 0, ''])
})

test('no accessibility violations with the names open, a photo chosen, and after sending', async ({ page }) => {
  await inbox(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const check = async (when: string) => {
    await settled(page)
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()
    expect(violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(', ')}`), when).toEqual([])
  }
  await page.goto('/send-photo/#19/feb-2027-sha-kano-gwale')
  await expect(page.locator('.photo-hits li button').first()).toBeVisible()
  await check('names open')
  await page.getByRole('button', { name: /ABDULHADI DALHATU AYUBA/ }).click()
  await pickPhoto(page, await phonePhoto())
  await expect(page.getByRole('img', { name: 'The photo you chose' })).toBeVisible()
  await check('ready to send')
  await page.getByRole('button', { name: 'Send the photo' }).click()
  await expect(page.getByRole('heading', { name: 'We’ve got it. Thank you.' })).toBeVisible()
  await check('sent')
})

test('fits every phone from 320 px up, with the button beside the empty face', async ({ page }) => {
  for (const width of [320, 360, 393, 768, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    for (const url of ['/send-photo/#19/feb-2027-sha-kano-gwale', GWALE, '/race/feb-2027-sha-kano-gwale/', '/']) {
      await page.goto(url)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${url} at ${width}`).toBeLessThanOrEqual(0)
    }
    await page.goto(GWALE)
    const face = (await page.locator('.profile-photo').boundingBox())!
    const button = (await page.locator('.photo-ask .btn').boundingBox())!
    if (width < 640) expect(button.x, String(width)).toBeGreaterThanOrEqual(face.x + face.width)
    else expect(button.y, String(width)).toBeGreaterThanOrEqual(face.y + face.height)
    expect(button.y, String(width)).toBeLessThan(700) // on the first screen
  }
})

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false })
  test('the page gives the address to email instead', async ({ page }) => {
    await page.goto('/send-photo/')
    await expect(page.locator('noscript p')).toBeVisible()
    await expect(page.locator('noscript p')).toContainText('This page needs JavaScript to send a photo. You can email it instead')
    await expect(page.getByRole('button', { name: 'Send the photo' })).toBeHidden()
    await expect(page.locator('noscript a')).toHaveAttribute('href', /^mailto:corrections@anthonyugwuja\.dev\?subject=Candidate%20photo/)
  })
})
