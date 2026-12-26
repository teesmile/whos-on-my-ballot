import fs from 'node:fs'
import path from 'node:path'

// The picture maker the race cards are drawn with at build time (src/app/cards), as Next packs it, so it needs no package more.
import { ImageResponse } from 'next/dist/compiled/@vercel/og/index.node.js'

import { ICON_SVG } from '../assets/mark.mjs'
import { OUTLINE } from './nigeria'
import { SITE_HOST, SITE_NAME } from './site'
import { dayOf, dayText, type Update } from './updates'
import { readUpdates } from './updates-feed'
import { DRAWN } from './updates-html'

/**
 * The picture an app shows beside a shared update (owner, 26 Dec 2026): its headline, topic and day in the countdown's deep
 * green, 1200x630. The same for every update, whatever or whoever it is about: no photo, no party's mark, no colour of its own.
 */
const NIGHT = '#003d22'
const GREEN = '#008751'
const GOLD = '#f0d49e'
const font = (name: string) => fs.readFileSync(path.join(process.cwd(), 'src/assets/fonts', `Inter-${name}.ttf`))
let fonts: { name: string, data: Buffer, weight: 600 | 800, style: 'normal' }[] = []

type Child = string | object | (string | object)[]
const el = (type: string, style: object, children?: Child, more: object = {}) => ({ type, key: null, props: { style: { display: 'flex', ...style }, children, ...more } })
const svg = (body: string) => `data:image/svg+xml;base64,${Buffer.from(body).toString('base64')}`
const drawing = (src: string, width: number, height: number, style: object = {}) => el('img', style, undefined, { src, width, height })

export function pictureOf(u: Update): Response {
  fonts = fonts.length ? fonts : [{ name: 'Inter', data: font('SemiBold'), weight: 600, style: 'normal' }, { name: 'Inter', data: font('ExtraBold'), weight: 800, style: 'normal' }]
  const n = u.title.length
  const size = n <= 45 ? 88 : n <= 70 ? 76 : 64
  const icon = svg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="${DRAWN[u.topic]}" fill="none" stroke="${GOLD}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`)
  const map = svg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="-2 -2 204 167"><path d="${OUTLINE}" fill="none" stroke="#ffffff" stroke-width="0.8" stroke-linejoin="round"/></svg>`)
  const picture = el('div', { width: '100%', height: '100%', flexDirection: 'column', background: NIGHT, color: '#fff', fontFamily: 'Inter', position: 'relative' }, [
    drawing(map, 640, 524, { position: 'absolute', right: -150, top: 0, opacity: 0.14 }),
    el('div', { alignItems: 'center', padding: '56px 72px 0' }, [
      el('div', { width: 76, height: 76, borderRadius: 20, alignItems: 'center', justifyContent: 'center', background: '#0f5133' }, [drawing(icon, 44, 44)]),
      el('div', { marginLeft: 24, fontSize: 34, fontWeight: 800, color: GOLD }, u.topic),
      el('div', { marginLeft: 24, fontSize: 32, fontWeight: 600, color: '#d6e4dc' }, dayText(dayOf(u.at))),
    ]),
    el('div', { flex: 1, alignItems: 'center', padding: '0 72px' }, [el('div', { fontSize: size, fontWeight: 800, lineHeight: 1.12, letterSpacing: -1.5, textWrap: 'balance' }, u.title)]),
    el('div', { alignItems: 'center', height: 104, padding: '0 72px', background: GREEN }, [
      drawing(svg(ICON_SVG), 60, 60, { borderRadius: 30, border: '3px solid #fff' }),
      el('div', { marginLeft: 20, fontSize: 34, fontWeight: 800 }, SITE_NAME),
      el('div', { marginLeft: 'auto', fontSize: 32, fontWeight: 600 }, SITE_HOST),
    ]),
  ])
  return new ImageResponse(picture as never, { width: 1200, height: 630, fonts })
}

/** GET /updates/<slug>/picture.png. For an update that isn't there, the site's own card. */
export async function updatePicture(req: Request, get: typeof fetch = fetch): Promise<Response> {
  const site = () => new Response(null, { status: 302, headers: { 'Location': '/cards/site.png', 'Cache-Control': 'public, max-age=0, s-maxage=60' } })
  try {
    const slug = new URL(req.url).searchParams.get('slug') ?? /\/updates\/([^/]+)\/picture\.png$/.exec(new URL(req.url).pathname)?.[1]
    const u = (await readUpdates(get)).list.find(x => x.slug === slug)
    if (!u) return site()
    const png = await pictureOf(u).arrayBuffer()
    return new Response(png, { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=2592000' } })
  }
  catch (e) {
    console.error('picture:', e instanceof Error ? e.message : e)
    return site()
  }
}
