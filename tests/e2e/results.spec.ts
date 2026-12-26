import { expect, test } from '@playwright/test'

// The results pages before there are results (owner, 25 Dec 2026): a board with the map, the people on the ballot, and the
// Constitution's two tests. The clock is fixed, so the days left never depend on the day the tests run.
const NOW = new Date('2026-12-26T04:30:00+01:00')

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.clock.setFixedTime(NOW)
})

test('President comes first with the days left; Governor is one tap away and the address keeps the choice', async ({ page }) => {
  await page.goto('/results/')
  const [president, governor] = [page.locator('#president'), page.locator('#governor')]
  await expect(president.locator('.board-left')).toHaveText('21days to go')
  await expect(governor).toBeHidden()
  await page.getByRole('tab', { name: 'Governor' }).click()
  await expect(governor.locator('.board-left')).toHaveText('42days to go')
  await expect(president).toBeHidden()
  await expect(page).toHaveURL(/#governor$/)
  await governor.getByRole('link', { name: 'Kano', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Kano governorship results')
  await expect(page.locator('.board-left')).toHaveText('42days to go')
  await page.getByRole('link', { name: 'All results' }).click()
  await expect(governor).toBeVisible() // back on the tab it came from, with the tabs in view under the header
  const [tabs, header] = await Promise.all([page.locator('.board-tabs').boundingBox(), page.locator('.site-header').boundingBox()])
  expect(tabs!.y).toBeGreaterThanOrEqual(header!.y + header!.height - 1)
})

test('a state is picked from the list or on the map, and only a state that chooses a governor gets the button', async ({ page }) => {
  await page.goto('/results/')
  const board = page.locator('#president .board')
  await page.getByLabel('Your state').selectOption({ label: 'Kano' })
  await expect(board.locator('[data-said]')).toHaveText('Kano votes for President on 16 January and for Governor on 6 February.')
  await expect(board.getByRole('link', { name: 'Kano governorship page' })).toHaveAttribute('href', '/results/governor/kano/')
  await expect(board.locator('path.picked')).toHaveAttribute('data-state', '19')
  // on the map: Edo, which votes for no governor in 2027
  await board.locator('path[data-state="12"]').click()
  await expect(page.getByLabel('Your state')).toHaveValue('12')
  await expect(board.locator('[data-said]')).toHaveText('Edo votes for President on 16 January. It has no governorship election on 6 February.')
  await expect(board.locator('.board-go')).toBeHidden()
  await expect(board.locator('path.picked')).toHaveCount(1)
})

test('on election day the board says so, and after it that the count is on', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2027-01-16T10:00:00+01:00'))
  await page.goto('/results/')
  const board = page.locator('#president .board')
  await expect(board.locator('.board-left')).toHaveText('Todaypolls are open')
  await expect(board.locator('[data-waiting]')).toHaveText('Voting ends at 2:30 PM. The count starts after that.')
  await page.clock.setFixedTime(new Date('2027-01-16T16:00:00+01:00'))
  await page.reload()
  await expect(board.locator('.board-left')).toHaveText('0of 37 states in')
  await expect(board.locator('[data-waiting]')).toHaveText('Voting is over and the count is on. The first results will show here.')
})

// Measured with Liberation Sans (Arial's widths), and with a wider font as some phones have.
test('on phones nothing runs past the page or the board, and no name is split in the middle of a word', async ({ browser }) => {
  for (const width of [320, 360, 375, 393, 412, 540]) {
    const context = await browser.newContext({ bypassCSP: true, viewport: { width, height: 800 } })
    const page = await context.newPage()
    await page.clock.setFixedTime(NOW)
    for (const path of ['/results/', '/results/governor/adamawa/', '/results/governor/enugu/', '/results/governor/kano/', '/results/governor/lagos/']) {
      for (const font of ['"Liberation Sans", Arial, sans-serif', '"DejaVu Sans", Verdana, sans-serif']) {
        await page.goto(path)
        await page.addStyleTag({ content: `body { font-family: ${font} !important }` })
        const m = await page.evaluate(() => {
          const board = document.querySelector('.board')!.getBoundingClientRect()
          const out = [...document.querySelectorAll('.tab-panel:not([hidden]) .board *, .crumbs ~ .board *')].filter(e => !e.closest('.visually-hidden, .board-title')).filter((e) => {
            const r = e.getBoundingClientRect()
            return r.width > 0 && (r.right > board.right + 0.5 || r.left < board.left - 0.5)
          }).map(e => e.className.toString() || e.tagName)
          const split: string[] = []
          for (const n of [...document.querySelectorAll('.lu-name')].flatMap(e => [...e.childNodes]).filter(c => c instanceof Text)) {
            for (const w of n.data.matchAll(/[^\s-]+/g)) {
              const range = document.createRange()
              range.setStart(n, w.index)
              range.setEnd(n, w.index + w[0].length)
              if (new Set([...range.getClientRects()].map(r => Math.round(r.top))).size > 1) split.push(w[0])
            }
          }
          // two names side by side never run into each other
          const lines = [...document.querySelectorAll('.tab-panel:not([hidden]) .lu-name, .crumbs ~ .on-ballot .lu-name')].map((e) => {
            const range = document.createRange()
            range.selectNodeContents(e)
            return { name: e.textContent!, rects: [...range.getClientRects()] }
          })
          const touch = lines.slice(1).flatMap((b, i) => lines[i].rects.flatMap(p => b.rects.filter(q => Math.abs(p.top - q.top) < 4 && q.left > p.left && q.left - p.right < 3).map(() => `${lines[i].name} | ${b.name}`)))
          return { out, sideways: document.documentElement.scrollWidth - innerWidth, split, touch }
        })
        const why = `${width} ${path} ${font.split(',')[0]} ${JSON.stringify(m)}`
        expect(m.out, why).toEqual([])
        expect(m.sideways, why).toBeLessThanOrEqual(0)
        if (font.startsWith('"Lib')) expect(m.touch, why).toEqual([])
        if (width >= 360 && font.startsWith('"Lib')) expect(m.split, why).toEqual([])
      }
    }
    await context.close()
  }
})

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false })
  test('both boards show, each with its name and date, and every governorship page is one link away', async ({ page }) => {
    await page.goto('/results/')
    for (const [id, name, day] of [['president', 'President', '16 January 2027'], ['governor', 'Governor', '6 February 2027']]) {
      const panel = page.locator(`#${id}`)
      await expect(panel.getByRole('heading', { name, exact: true })).toBeVisible()
      await expect(panel.locator('.board-day')).toContainText(day)
      await expect(panel.locator('.board-left')).toBeHidden()
    }
    await expect(page.locator('[data-board-pick]')).toBeHidden()
    await expect(page.locator('#governor .link-list a')).toHaveCount(28)
  })
})
