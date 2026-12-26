// Serve out/ locally the way Vercel does for this site: trailing-slash directories, gzip, and the vercel.json headers.
// RESULTS_DIR=<folder> puts that folder's files in place of the `results` branch, to practise a count (scripts/count.mjs
// --dir <folder> writes them) without a single made-up figure going online. UPDATES_DIR=<folder> does the same for the Updates
// pages (scripts/updates.mjs --dir <folder>); without it they show tests/fixtures/updates, whose updates are made up.
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import zlib from 'node:zlib'

import { build } from 'esbuild'

const OUT = path.resolve('out')
const PORT = Number(process.env.PORT ?? 4321)
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.txt': 'text/plain' }
const headers = JSON.parse(fs.readFileSync('vercel.json', 'utf8')).headers.find(h => h.source === '/(.*)').headers

// The function behind /updates/ runs here as it does on Vercel, on files in a folder in place of the branch on GitHub.
const UPDATES = process.env.UPDATES_DIR ?? 'tests/fixtures/updates'
const made = await build({ entryPoints: ['src/lib/updates-feed.ts', 'src/lib/updates-picture.ts'], outdir: 'node_modules/.cache/serve-out', bundle: true, format: 'esm', platform: 'node', outExtension: { '.js': '.mjs' }, external: ['next/*'], write: false, logLevel: 'error' })
for (const f of made.outputFiles) { fs.mkdirSync(path.dirname(f.path), { recursive: true }); fs.writeFileSync(f.path, f.contents) }
const [{ updatesPage }, { updatePicture }] = await Promise.all(made.outputFiles.map(f => import(f.path)))
const COMMIT = '0'.repeat(40)
const github = async (u) => {
  if (String(u).includes('info/refs')) return new Response(`${COMMIT} refs/heads/updates\n`)
  const f = path.join(UPDATES, path.basename(String(u)))
  return fs.existsSync(f) ? new Response(fs.readFileSync(f)) : new Response('', { status: 404 })
}
const REWRITES = [[/^\/api\/updates\/latest\/$/, () => 'latest'], [/^\/updates\/$/, () => 'list'], [/^\/updates\/(feed|sitemap)\.xml$/, m => m[1]], [/^\/updates\/([^/]+)\/$/, m => m[1]]]

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x')
  if (/^\/updates\/[^/]+\/picture\.png$/.test(url.pathname)) {
    const r = await updatePicture(new Request(url), github)
    res.writeHead(r.status, Object.fromEntries(r.headers)).end(Buffer.from(await r.arrayBuffer()))
    return
  }
  const update = REWRITES.map(([re, to]) => { const m = re.exec(url.pathname); return m && to(m) }).find(Boolean)
  if (update) {
    const r = await updatesPage(new Request(`http://x/api/updates?page=${update}`), fs.readFileSync('frames/updates.html', 'utf8'), github)
    res.writeHead(r.status, { ...Object.fromEntries(headers.map(h => [h.key, h.value])), ...Object.fromEntries(r.headers) }).end(await r.text())
    return
  }
  const feed = /^\/api\/results\/([a-z/-]+)\/$/.exec(url.pathname)?.[1]
  if (feed) {
    const f = path.join(process.env.RESULTS_DIR ?? '', `${feed}.json`)
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(process.env.RESULTS_DIR && fs.existsSync(f) ? fs.readFileSync(f) : '{}')
    return
  }
  let file = path.join(OUT, decodeURIComponent(url.pathname))
  if (!file.startsWith(OUT)) { res.writeHead(400).end(); return }
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html')
  let status = 200
  if (!fs.existsSync(file)) { file = path.join(OUT, '404.html'); status = 404 }
  const body = fs.readFileSync(file)
  const h = { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream' }
  for (const { key, value } of headers) h[key] = value
  if (/\bgzip\b/.test(req.headers['accept-encoding'] ?? '')) {
    h['Content-Encoding'] = 'gzip'
    res.writeHead(status, h).end(zlib.gzipSync(body))
  }
  else res.writeHead(status, h).end(body)
}).listen(PORT, () => console.log(`serving out/ on http://localhost:${PORT}`))
