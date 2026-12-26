/**
 * The Updates pages as HTML (owner, 26 Dec 2026). They are made when somebody asks for them, not when the site is built, so
 * an update shows seconds after it is written: the page's frame (header, menu, email box, footer) is one page of the site
 * (src/app/updates/page.tsx) with marks in it, and this file fills the marks. Every word from an update goes through esc().
 */
import { SITE_NAME, SITE_URL } from './site'
import { dayOf, dayText, fromText, newestFirst, timeText, type Topic, type Update, type Updates } from './updates'

export const PER_PAGE = 30
export const FEED_PATH = '/updates/feed.xml'
export const updatePath = (slug: string) => `/updates/${slug}/`
/** The picture apps show beside a shared link (updates-picture.ts). A corrected headline gets a new address, because apps keep
 *  a copy of what they fetched for days. */
export const picturePath = (u: Update) => `/updates/${u.slug}/picture.png?v=${[...`${u.topic}${u.title}`].reduce((n, c) => (n * 31 + c.codePointAt(0)!) >>> 0, 7).toString(36)}`

/** The marks in the frame. Plain words, so they come through the build untouched. */
export const MARK = { title: 'zz-title-zz', description: 'zz-description-zz', path: '/updates/zz-path-zz/', graph: '"zz-graph-zz"', top: 'zz-top-zz', rest: 'zz-rest-zz' }

export const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** One small drawing for each topic, the same size and colour for all of them. */
export const DRAWN: Record<Topic, string> = {
  'Voting': 'M4 11h16v9H4zM8 11V4h8v7M10.5 7.5h3M9 15.5h6',
  'Candidates': 'M12 11.5a3.75 3.75 0 1 0 0-7.5 3.75 3.75 0 0 0 0 7.5zM4.5 20c.4-3.6 3.6-5.5 7.500-5.500s7.100 1.900 7.500 5.500',
  'Campaign': 'M4 9.500v5h3.500l7.500 4v-13l-7.500 4zM18 9.500a3.600 3.600 0 0 1 0 5M8 14.500l1.200 5h2.300',
  'Parties': 'M6 21V4M6 5h12l-2.700 4 2.700 4H6',
  'Courts': 'M12 4v16M7.500 20h9M5 7h14M5 7l-2.700 6.500h5.400zM19 7l-2.700 6.500h5.400z',
  'Security': 'M12 3.500l7 2.700v5c0 4.500-2.900 7.700-7 9.300-4.100-1.600-7-4.800-7-9.300v-5z',
  'Results': 'M5 20v-6M12 20V5M19 20V10M3 20h18',
  'This site': 'M6 4h8.500L19 8.500V20H6zM9.500 11.500h6M9.500 15.500h6',
}
const icon = (t: Topic) => `<span class="up-icon" aria-hidden="true"><svg viewBox="0 0 24 24" focusable="false"><path d="${DRAWN[t]}"/></svg></span>`

const paragraphs = (list: string[]) => list.map(t => `<p>${esc(t)}</p>`).join('')
const time = (iso: string, words: string) => `<time datetime="${iso}">${words}</time>`

const dayName = (d: string, today: string) => d === today ? 'Today' : dayText(d)

/** One update in a list: the whole card opens its page. Every card is the same, whatever or whoever it is about. */
const card = (u: Update) => `<li class="up-card">${icon(u.topic)}<div class="up-body"><p class="up-meta"><span class="up-topic">${esc(u.topic)}</span>${time(u.at, timeText(u.at))}</p>`
  + `<h3><a href="${updatePath(u.slug)}">${esc(u.title)}</a></h3><p class="up-text">${esc(u.text[0])}</p><p class="up-from">${esc(fromText(u))}</p></div></li>`

/** The newest one, larger, at the top of the first page. */
const newest = (u: Update, today: string) => `<article class="up-card up-first">${icon(u.topic)}<div class="up-body"><p class="up-meta"><span class="up-topic">${esc(u.topic)}</span>${time(u.at, `${dayName(dayOf(u.at), today)}, ${timeText(u.at)}`)}</p>`
  + `<h2 class="board-title"><a href="${updatePath(u.slug)}">${esc(u.title)}</a></h2><p class="up-text">${esc(u.text[0])}</p><p class="up-from">${esc(fromText(u))}</p></div></article>`

/** Updates under the day they went up, the newest day first. */
function days(list: Update[], today: string): string {
  const by = new Map<string, Update[]>()
  for (const u of list) by.set(dayOf(u.at), [...(by.get(dayOf(u.at)) ?? []), u])
  return [...by].map(([d, us]) => `<section class="up-day" aria-labelledby="day-${d}"><h2 id="day-${d}">${dayName(d, today)}${d === today ? ` <span class="up-date">${dayText(d)}</span>` : ''}</h2><ol class="up-list">${us.map(card).join('')}</ol></section>`).join('')
}

const share = (u: Update) => {
  const url = `${SITE_URL}${updatePath(u.slug)}`
  const e = encodeURIComponent
  const app = (name: string, href: string, glyph: string) => `<a class="share-app" href="${esc(href)}" target="_blank" rel="noopener" aria-label="Share on ${name}"><span class="${glyph}" aria-hidden="true"></span></a>`
  return `<div class="share-on up-share"><span class="share-on-label" aria-hidden="true">Share</span><span class="share-on-apps">`
    + app('WhatsApp', `https://wa.me/?text=${e(`${u.title}\n${url}`)}`, 'wa-glyph glyph-icon glyph-whatsapp')
    + app('X', `https://x.com/intent/post?text=${e(u.title)}&url=${e(url)}`, 'glyph-icon glyph-x')
    + app('Facebook', `https://www.facebook.com/sharer/sharer.php?u=${e(url)}`, 'glyph-icon glyph-facebook')
    + '</span></div>'
}

export interface Filled { title: string, description: string, path: string, graph: object, top: string, rest: string, kind: 'list' | 'one' | 'none', at?: string, picture?: string }

const ORG = { '@id': `${SITE_URL}/#organization` }
function graph(path: string, name: string, crumbs: [string, string][], more: object[] = []): object {
  const url = `${SITE_URL}${path}`
  return {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'WebPage', '@id': `${url}#webpage`, url, name, 'inLanguage': 'en-NG', 'isPartOf': { '@id': `${SITE_URL}/#website` }, 'breadcrumb': { '@id': `${url}#breadcrumb` } },
      { '@type': 'BreadcrumbList', '@id': `${url}#breadcrumb`, 'itemListElement': crumbs.map(([n, p], i) => ({ '@type': 'ListItem', 'position': i + 1, 'name': n, 'item': `${SITE_URL}${p}` })) },
      ...more,
    ],
  }
}

/** The list, 30 to a page: /updates/, then /updates/page-2/ and so on. Null when there is no such page. */
export function listPage(data: Updates, now: Date, page = 1): Filled | null {
  const list = newestFirst(data.list)
  const last = Math.max(1, Math.ceil(list.length / PER_PAGE))
  if (page > last) return null
  const path = page === 1 ? '/updates/' : `/updates/page-${page}/`
  const title = page === 1 ? 'Nigeria 2027 election news and updates' : `Nigeria 2027 election updates, page ${page}`
  const go = (n: number, words: string) => `<a class="btn btn-secondary" href="${n === 1 ? '/updates/' : `/updates/page-${n}/`}">${words}</a>`
  const more = [page > 1 ? go(page - 1, 'Newer updates') : '', page < last ? go(page + 1, 'Older updates') : ''].filter(Boolean)
  const today = dayOf(now)
  const first = page === 1 ? list[0] : undefined
  const here = list.slice((page - 1) * PER_PAGE, page * PER_PAGE).filter(u => u !== first)
  return {
    kind: 'list', title, path,
    description: 'What’s happening in Nigeria’s 2027 elections, through the day: voting, candidates, courts, campaigns and security, from official pages, TV stations and newspapers.',
    graph: graph(path, 'Updates', [['Home', '/'], ['Updates', '/updates/']]),
    top: '<h1>Updates</h1><p class="lead">What’s happening in the 2027 elections, from official pages, TV stations and newspapers. New ones go up through the day.</p>' + (first ? newest(first, today) : ''),
    rest: (list.length ? days(here, today) : '<p class="lead">The first updates are on their way.</p>') + (more.length ? `<p class="up-pages">${more.join('')}</p>` : ''),
  }
}

/** One update on its own page, with where it's from, and the newest others under it. */
export function onePage(data: Updates, slug: string): Filled | null {
  const list = newestFirst(data.list)
  const u = list.find(x => x.slug === slug)
  if (!u) return null
  const path = updatePath(u.slug)
  const whole = u.text.join(' ')
  const description = whole.length <= 155 ? whole : `${whole.slice(0, 152).replace(/\s+\S*$/, '')}...`
  const others = list.filter(x => x !== u).slice(0, 4)
  const links = u.links ?? []
  return {
    kind: 'one', title: u.title, description, path, at: u.at, picture: picturePath(u),
    graph: graph(path, u.title, [['Home', '/'], ['Updates', '/updates/'], [u.title, path]], [{
      '@type': 'NewsArticle', '@id': `${SITE_URL}${path}#article`, 'headline': u.title, 'datePublished': u.at, 'dateModified': u.changed ?? u.at,
      'mainEntityOfPage': { '@id': `${SITE_URL}${path}#webpage` }, 'author': ORG, 'publisher': ORG, 'image': `${SITE_URL}${picturePath(u)}`,
      'isAccessibleForFree': true, 'inLanguage': 'en-NG', 'citation': u.sources.map(s => s.url),
    }]),
    top: `<nav aria-label="Breadcrumb" class="crumbs"><a href="/updates/">All updates</a></nav><article class="update"><div class="up-head">${icon(u.topic)}<p class="up-meta"><span class="up-topic">${esc(u.topic)}</span>${time(u.at, `${timeText(u.at)}, ${dayText(dayOf(u.at))}`)}</p></div>`
      + `<h1>${esc(u.title)}</h1>${u.changed ? `<p class="up-changed">Put right at ${timeText(u.changed)}, ${dayText(dayOf(u.changed))}</p>` : ''}<div class="up-words">${paragraphs(u.text)}</div>`
      + (u.means ? `<section class="panel up-means" aria-labelledby="means"><h2 id="means">What it means for you</h2><p>${esc(u.means)}</p></section>` : '')
      + `<section aria-labelledby="from"><h2 id="from">Where this is from</h2><ul class="up-sources">${u.sources.map(s => `<li><a href="${esc(s.url)}"${s.url.startsWith(SITE_URL) ? '' : ' target="_blank" rel="noopener noreferrer"'}><strong>${esc(s.name)}</strong><span>${esc(new URL(s.url).hostname.replace(/^www\./, ''))}</span></a></li>`).join('')}</ul></section>`
      + (links.length ? `<section aria-labelledby="touches"><h2 id="touches">On this site</h2><ul class="link-list">${links.map(l => `<li><a href="${esc(l.href)}">${esc(l.text)}</a></li>`).join('')}</ul></section>` : '')
      + `${share(u)}</article>`,
    rest: others.length ? `<section aria-labelledby="more"><h2 id="more">More updates</h2><ol class="up-list">${others.map(card).join('')}</ol><p class="up-pages"><a class="btn btn-secondary" href="/updates/">All updates</a></p></section>` : '',
  }
}

export const nonePage = (): Filled => ({
  kind: 'none', title: 'This update isn’t here', description: 'There’s no update at this address.', path: '/updates/', graph: graph('/updates/', 'Updates', [['Home', '/'], ['Updates', '/updates/']]),
  top: '<h1>This update isn’t here</h1><p class="lead">The address may be cut short, or the update was taken down.</p><p><a class="btn" href="/updates/">All updates</a></p>', rest: '',
})

/** Puts a page's words into the frame. Functions as replacements, so a "$" in an update stays a "$". */
export function fill(frame: string, f: Filled): string {
  let html = frame
    .replaceAll(MARK.title, () => esc(f.title)).replaceAll(MARK.description, () => esc(f.description)).replaceAll(MARK.path, () => f.path)
    .replace(MARK.graph, () => JSON.stringify(f.graph).replace(/</g, '\\u003c')).replace(MARK.top, () => f.top).replace(MARK.rest, () => f.rest)
  if (f.kind === 'one') html = html.replace('<meta property="og:type" content="website"/>', () => `<meta property="og:type" content="article"/><meta property="article:published_time" content="${f.at}"/>`)
  if (f.picture) {
    html = html.replaceAll(`content="${SITE_URL}/cards/site.png"`, () => `content="${SITE_URL}${esc(f.picture!)}"`)
      .replace(/(<meta (?:property="og|name="twitter):image:alt" content=")[^"]*"/g, (_, start: string) => `${start}${esc(f.title)}"`)
  }
  if (f.kind === 'none') html = html.replace(/<link rel="canonical"[^>]*>/, '<meta name="robots" content="noindex"/>')
  if (f.kind !== 'list') html = html.replace('<a href="/updates/" class="site-nav" aria-current="page">', '<a href="/updates/" class="site-nav" aria-current="true">')
  return html
}

const rfc822 = (iso: string) => new Date(iso).toUTCString()

/** The same updates for feed readers. */
export function feedXml(data: Updates): string {
  const list = newestFirst(data.list).slice(0, 50)
  const items = list.map((u) => {
    const link = `${SITE_URL}${updatePath(u.slug)}`
    return `<item><title>${esc(u.title)}</title><link>${link}</link><guid isPermaLink="true">${link}</guid><pubDate>${rfc822(u.at)}</pubDate><category>${esc(u.topic)}</category><description>${esc(`${u.text.join(' ')} ${fromText(u)}.`)}</description></item>`
  }).join('')
  return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel><title>${esc(SITE_NAME)} updates</title><link>${SITE_URL}/updates/</link><atom:link href="${SITE_URL}${FEED_PATH}" rel="self" type="application/rss+xml"/><description>What’s happening in Nigeria’s 2027 elections, from official pages, TV stations and newspapers.</description><language>en-NG</language>${list[0] ? `<lastBuildDate>${rfc822(list[0].at)}</lastBuildDate>` : ''}${items}</channel></rss>`
}

/** For search engines: every update, and for the newest two days the tags Google News reads. */
export function sitemapXml(data: Updates, now: Date): string {
  const list = newestFirst(data.list)
  const urls = list.map((u) => {
    const fresh = now.getTime() - new Date(u.at).getTime() < 2 * 86_400_000
    return `<url><loc>${SITE_URL}${updatePath(u.slug)}</loc><lastmod>${u.changed ?? u.at}</lastmod>${fresh ? `<news:news><news:publication><news:name>${esc(SITE_NAME)}</news:name><news:language>en</news:language></news:publication><news:publication_date>${u.at}</news:publication_date><news:title>${esc(u.title)}</news:title></news:news>` : ''}</url>`
  }).join('')
  return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9"><url><loc>${SITE_URL}/updates/</loc>${list[0] ? `<lastmod>${list[0].changed ?? list[0].at}</lastmod>` : ''}</url>${urls}</urlset>`
}

/** The newest four, for the card on the home page: a headline, its topic and when it went up. */
export const latestJson = (data: Updates): string => JSON.stringify({ list: newestFirst(data.list).slice(0, 4).map(u => ({ href: updatePath(u.slug), title: u.title, topic: u.topic, at: u.at })) })
