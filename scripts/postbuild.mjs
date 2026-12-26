// After `next build`: turn the export into plain HTML plus one small module (decision D-022).
// 1. Bundle src/client/lookup.ts to out/lookup-<hash>.js, the photo page's script to out/send-photo-<hash>.js, the Updates
//    pages' to out/updates-<hash>.js, and the scroll-in motion alone to out/motion-<hash>.js (D-066). The name changes with
//    what is in the file, so a phone keeps its copy for good (vercel.json) and does not ask for it again on every page.
// 2. Remove every framework <script> and script preload from the HTML; add the lookup script only where a page has [data-lookup],
//    [data-copy] or [data-countdown], the photo and Updates pages' own to them, and motion to every other page (the others
//    include it).
// 3. Delete the framework's JS files and RSC payloads (.txt), which nothing references any more. CSS stays.
// 4. Fail if any HTML still loads any other script (structured-data blocks are data and stay).
// 5. Move the frame of the Updates pages out of the site's files to frames/updates.html, where the function that fills it
//    (api/updates.ts) finds it. Vercel builds the site first and packs the functions after, so it is always this build's own.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import { build } from 'esbuild'

const OUT = path.resolve('out')

/** The address of each script, by its plain name. */
const script = {}
for (const [entry, name] of [['src/client/lookup.ts', 'lookup'], ['src/client/send-photo.ts', 'send-photo'], ['src/client/updates-page.ts', 'updates'], ['src/client/motion-page.ts', 'motion']]) {
  const made = await build({
    entryPoints: [entry],
    bundle: true,
    minify: true,
    format: 'esm',
    target: 'es2020',
    write: false,
    legalComments: 'none',
  })
  const code = made.outputFiles[0].contents
  script[name] = `/${name}-${createHash('sha256').update(code).digest('hex').slice(0, 10)}.js`
  fs.writeFileSync(path.join(OUT, script[name]), code)
}
const tag = name => `<script type="module" src="${script[name]}"></script>`

function* walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) yield* walk(p)
    else yield p
  }
}

const SCRIPT = /<script\b[^>]*>[\s\S]*?<\/script>/g
const PRELOAD = /<link\b[^>]*\b(?:rel="(?:modulepreload|preload)"[^>]*\bas="script"|rel="modulepreload")[^>]*\/?>/g

// With no approved photos (D-048) the photo route still needs one path to export; that placeholder is not served.
fs.rmSync(path.join(OUT, 'photos', 'none'), { force: true })

let pages = 0
let removedTxt = 0
for (const file of walk(OUT)) {
  if (file.endsWith('.txt') && !file.endsWith('robots.txt')) {
    fs.unlinkSync(file)
    removedTxt++
    continue
  }
  if (!file.endsWith('.html')) continue
  let html = fs.readFileSync(file, 'utf8')
  // React's empty separator comments between adjacent text nodes carry no content.
  // Structured data (application/ld+json) is data, never executed: it stays (D-032). Every other script goes.
  html = html.replace(SCRIPT, s => (s.startsWith('<script type="application/ld+json">') ? s : '')).replace(PRELOAD, '').replaceAll('<!-- -->', '')
  // The header marks where the visitor is: the page itself, or a page inside that section (no script needed).
  const rel = `/${path.relative(OUT, path.dirname(file)).split(path.sep).join('/')}/`.replace('//', '/')
  for (const section of ['/updates/', '/election-day/', '/results/', '/about/']) {
    if (!rel.startsWith(section)) continue
    const current = rel === section ? 'page' : 'true'
    html = html.replace(`<a href="${section}" class="site-nav">`, `<a href="${section}" class="site-nav" aria-current="${current}">`)
  }
  if (file === path.join(OUT, 'index.html')) html = html.replace('<a href="/" class="site-nav site-nav-home">', '<a href="/" class="site-nav site-nav-home" aria-current="page">')
  if (html.includes('data-photo-form')) html = html.replace('</body>', `${tag('send-photo')}</body>`)
  else if (html.includes('data-clock=') || html.includes('data-share=') || html.includes('data-tabs') || html.includes('data-board=') || html.includes('data-lookup=') || html.includes('data-copy=')) html = html.replace('</body>', `${tag('lookup')}</body>`)
  else if (html.includes('data-subscribe')) html = html.replace('</body>', `${tag('updates')}</body>`)
  else html = html.replace('</body>', `${tag('motion')}</body>`)
  const ours = Object.values(script)
  const left = [...html.matchAll(/<script\b[^>]*>/g)].map(m => m[0]).filter(s => !ours.some(src => s.includes(`src="${src}"`)) && s !== '<script type="application/ld+json">')
  if (left.length) throw new Error(`${file} still has scripts: ${left.join(' ')}`)
  if (/\/_next\/static\/[^"']+\.js/.test(html)) throw new Error(`${file} still references framework JS`)
  fs.writeFileSync(file, html)
  pages++
}
fs.rmSync('frames', { recursive: true, force: true })
fs.mkdirSync('frames')
fs.renameSync(path.join(OUT, 'updates', 'index.html'), path.join('frames', 'updates.html'))
let removedJs = 0
for (const file of walk(path.join(OUT, '_next'))) {
  if (file.endsWith('.js') || file.endsWith('.js.map')) {
    fs.unlinkSync(file)
    removedJs++
  }
}
console.log(`postbuild: ${pages} pages stripped of framework JS, ${removedJs} framework JS files and ${removedTxt} RSC payloads removed, ${Object.values(script).map(src => `${src.slice(1)} ${fs.statSync(path.join(OUT, src)).size} bytes`).join(', ')}`)
