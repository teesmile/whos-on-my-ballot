/** Phase 3 checks over the built site: candidate pages, links, headings, corrections, share cards and Open Graph tags. */
import fs from 'node:fs'
import path from 'node:path'

import { PNG } from 'pngjs'
import { describe, expect, it } from 'vitest'

import { allCandidates, allRaces } from '@/lib/data'
import { candidatePath, CORRECTIONS_EMAIL, SITE_URL } from '@/lib/site'

const OUT = path.resolve('out')
const page = (p: string) => fs.readFileSync(path.join(OUT, p, 'index.html'), 'utf8')

function* walk(dir: string): Generator<string> {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) yield* walk(p)
    else yield p
  }
}

describe('candidate pages', () => {
  const all = allCandidates()

  it('every candidate has exactly one page, and nothing else is under /c/', () => {
    for (const { c } of all) expect(fs.existsSync(path.join(OUT, candidatePath(c.id), 'index.html')), c.id).toBe(true)
    expect(fs.readdirSync(path.join(OUT, 'c')).length).toBe(all.length)
  })

  it('pages for the same office have the identical list of headings (names aside)', () => {
    const shape = (html: string) => [...html.matchAll(/<(h[1-4])[^>]*>([\s\S]*?)<\/\1>/g)]
      .map(([, tag, text]) => `${tag}:${text.replace(/<[^>]+>/g, '').split(':')[0].trim()}`)
      .filter(h => !h.startsWith('h1:')) // the h1 is the candidate's own name
    for (const office of ['president', 'senate', 'house', 'governor', 'state_assembly']) {
      const shapes = new Set(all.filter(({ race }) => race.office === office).map(({ c }) => shape(page(candidatePath(c.id))).join('|')))
      expect(shapes.size, office).toBe(1)
    }
  })

  it('every candidate page has a pre-filled correction link and the corrections log link', () => {
    for (const { c } of all) {
      const html = page(candidatePath(c.id))
      const m = /href="(mailto:[^"]+subject=Correction[^"]*)"/.exec(html)
      expect(m, c.id).not.toBeNull()
      const mail = new URL(m![1].replaceAll('&amp;', '&'))
      expect(mail.pathname).toBe(CORRECTIONS_EMAIL)
      expect(mail.searchParams.get('subject')).toBe(`Correction: ${c.id}`)
      expect(mail.searchParams.get('body')).toContain(`${SITE_URL}${candidatePath(c.id)}`)
      expect(html).toContain('href="/corrections/"')
    }
  })

  it('candidate pages carry Open Graph tags pointing at their race card', () => {
    for (const { race, c } of all.filter((_, i) => i % 50 === 0)) {
      const html = page(candidatePath(c.id))
      expect(html).toContain(`<meta property="og:image" content="${SITE_URL}/cards/${race.id}.png"/>`)
      expect(html).toContain('<meta property="og:image:width" content="1200"/>')
      expect(html).toContain(`<meta property="og:url" content="${SITE_URL}${candidatePath(c.id)}"/>`)
      expect(html).toContain('<meta name="twitter:card" content="summary_large_image"/>')
    }
  })
})

describe('presidential background (D-013)', () => {
  const pres = allCandidates().filter(({ race }) => race.office === 'president')

  it('every presidential page shows the same two background sections, each with candidate and running mate', () => {
    for (const { c } of pres) {
      const html = page(candidatePath(c.id))
      expect(html, c.id).toContain('<h2 id="career">Career and offices held</h2>')
      expect(html, c.id).toContain('<h2 id="party-history">Party history</h2>')
      // the candidate's heading in "From INEC's list", then candidate and running mate in each of the two sections
      expect((html.match(/<h3>(Candidate|Running mate): [^<]*<\/h3>/g) ?? []).length, c.id).toBe(5)
      expect(html, c.id).toContain('<h2 id="sources">Sources</h2>')
    }
  })

  it('no other race shows background, and Wikipedia is never linked anywhere', () => {
    for (const { c } of allCandidates().filter(({ race }) => race.office !== 'president').slice(0, 300)) {
      expect(page(candidatePath(c.id))).not.toContain('id="career"')
    }
    for (const f of [...walk(OUT)].filter(x => x.endsWith('.html'))) expect(fs.readFileSync(f, 'utf8')).not.toMatch(/wikipedia\.org/i)
  })
})

describe('links', () => {
  it('every internal link on every page resolves to a built file (no broken links)', () => {
    const broken: string[] = []
    // the Updates pages are made when somebody asks for them (api/updates.ts), so there is no file to find
    const { rewrites } = JSON.parse(fs.readFileSync('vercel.json', 'utf8')) as { rewrites: { source: string }[] }
    const exists = new Map<string, boolean>(['/updates/', '/updates/feed.xml'].map(p => [p, rewrites.some(r => r.source === p)]))
    for (const f of [...walk(OUT)].filter(x => x.endsWith('.html'))) {
      for (const [, href] of fs.readFileSync(f, 'utf8').matchAll(/href="(\/[^"#]*)/g)) {
        if (!exists.has(href)) {
          const target = path.join(OUT, href.split('?')[0]) // a cache-busting query names the same file
          exists.set(href, fs.existsSync(target) && (fs.statSync(target).isFile() || fs.existsSync(path.join(target, 'index.html'))))
        }
        if (!exists.get(href)) broken.push(`${path.relative(OUT, f)} -> ${href}`)
      }
    }
    expect(broken.slice(0, 10)).toEqual([])
  })
})

describe('ballot previews', () => {
  it('unresolved ballots preview the presidential card; others their House race', () => {
    const surulere = page('ballot/lagos/surulere-i-or-surulere-ii--lagos-central')
    expect(surulere).toContain(`<meta property="og:image" content="${SITE_URL}/cards/jan-2027-president.png"/>`)
    const aba = page('ballot/abia/aba-north-aba-south--abia-south')
    expect(aba).toContain(`<meta property="og:image" content="${SITE_URL}/cards/jan-2027-house-abia-aba-north-aba-south.png"/>`)
  })
})

describe('share cards', () => {
  const decode = (id: string) => PNG.sync.read(fs.readFileSync(path.join(OUT, 'cards', `${id}.png`)))

  it('one 1200x630 card per race', () => {
    for (const id of ['site', ...allRaces().map(r => r.id)]) {
      const png = decode(id)
      expect([png.width, png.height], id).toEqual([1200, 630])
    }
    expect(fs.readdirSync(path.join(OUT, 'cards')).length).toBe(allRaces().length + 1) // plus the site card
  })

  // D-043/D-044: the card itself is white, greys and the national green; other colours appear only inside party logos.
  const hue = ([r, g, b]: number[]) => {
    const max = Math.max(r, g, b)
    const min = Math.min(r, g, b)
    if (max - min <= 12) return null // grey (antialiasing included)
    return 60 * (max === g ? 2 + (b - r) / (max - min) : max === r ? ((g - b) / (max - min) + 6) % 6 : 4 + (r - g) / (max - min))
  }
  it('the site card (no logos) uses only greys and the national green, pixel by pixel', () => {
    const { data } = decode('site')
    for (let i = 0; i < data.length; i += 4) {
      const h = hue([data[i], data[i + 1], data[i + 2]])
      if (h !== null && (h < 135 || h > 175)) throw new Error(`site card: off-palette pixel rgb(${data[i]},${data[i + 1]},${data[i + 2]})`)
    }
  })

  it('the race-card template names only greys and the national green; colour comes only from INEC’s logos', () => {
    const src = fs.readFileSync('src/app/cards/[file]/route.tsx', 'utf8')
    const hexes = [...src.matchAll(/#([0-9a-f]{6})\b/gi)].map(m => [0, 2, 4].map(i => Number.parseInt(m[1].slice(i, i + 2), 16)))
    expect(hexes.length).toBeGreaterThan(4)
    for (const c of hexes) {
      const h = hue(c)
      expect(h === null || (h >= 140 && h <= 170), `rgb(${c})`).toBe(true)
    }
    expect(src).toContain('logoPngDataUrl(party)')
    // photos only through the share picture's own choice, which already applies the race's photo rule (D-081)
    expect(src).toContain('picture(r, sharePhoto)')
    expect(src).not.toMatch(/data-party|candidate\.image|photo_url/)
  })

  // Visual regression: the largest race, the longest name, the longest race name and the presidential card.
  // Update deliberately with UPDATE_CARD_SNAPSHOTS=1 after looking at the new images.
  const SNAPSHOTS = ['jan-2027-president', 'jan-2027-house-fct-municipal-bwari', 'jan-2027-house-lagos-eti-osa',
    'jan-2027-house-osun-atakunmosa-east-atakunmosa-west-ilesha-east-ilesha-west', 'jan-2027-house-kwara-ilorin-east-ilorin-south',
    'jan-2027-house-niger-chanchaga', 'feb-2027-governor-taraba', 'feb-2027-sha-kwara-kaiama-wajibe-kemanji-kaiama-ii',
    'feb-2027-sha-lagos-lagos-island-i', 'site']
  for (const id of SNAPSHOTS) {
    it(`card matches its reviewed snapshot: ${id}`, () => {
      const fixture = path.resolve('tests/fixtures/cards', `${id}.png`)
      const built = path.join(OUT, 'cards', `${id}.png`)
      if (process.env.UPDATE_CARD_SNAPSHOTS || !fs.existsSync(fixture)) fs.copyFileSync(built, fixture)
      const a = PNG.sync.read(fs.readFileSync(fixture)).data
      const b = PNG.sync.read(fs.readFileSync(built)).data
      let differing = 0
      for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) > 8) differing++
      expect(differing / (a.length / 4)).toBeLessThan(0.001)
    })
  }
})

describe('background citations (review 7; numbered sources, 11 Nov 2026)', () => {
  it('every entry is numbered to its source; the list shows publisher and dates only, never a headline', async () => {
    const { allCandidates } = await import('@/lib/data')
    let n = 0
    const unescape = (s: string) => s.replace(/<[^>]+>/g, '').replaceAll('&amp;', '&').replaceAll('&#x27;', '\'').replaceAll('&quot;', '"')
    for (const { race, c } of allCandidates().filter(({ race }) => race.office === 'president')) {
      const html = page(candidatePath(c.id))
      // The numbers in the list, by address.
      const listed = new Map([...html.matchAll(/<li id="src-(\d+)"[^>]*><a class="src-link" href="([^"]+)">([\s\S]*?)<\/a><\/li>/g)].map(m => [m[2].replaceAll('&amp;', '&'), { n: m[1], text: unescape(m[3]) }]))
      const markers = new Set([...html.matchAll(/<a class="ref" href="#src-(\d+)" aria-label="Source \1"><span aria-hidden="true">\1<\/span><\/a>/g)].map(m => m[1]))
      for (const p of [c.candidate, c.running_mate]) {
        const bg = p?.background
        if (!bg) continue
        for (const cite of [...bg.public_offices, ...bg.party_history].flatMap(e => e.citations)) {
          const entry = listed.get(cite.url)
          expect(entry, `${race.id} ${c.id} ${cite.url}`).toBeDefined()
          expect(markers.has(entry!.n), `${c.id}: no marker for source ${entry!.n}`).toBe(true)
          expect(entry!.text.replace(/^\d+/, '').startsWith(cite.publisher), `${c.id}: ${entry!.text}`).toBe(true)
          expect(entry!.text.includes(cite.title), `${c.id} shows a headline: ${cite.title}`).toBe(false)
          expect(entry!.text, c.id).toMatch(/\. Retrieved \d{1,2} [A-Z][a-z]+ \d{4}\.$/)
          n++
        }
      }
      // every marker leads to an entry
      for (const m of markers) expect(html, c.id).toContain(`<li id="src-${m}"`)
    }
    expect(n).toBeGreaterThan(100)
  })
})
