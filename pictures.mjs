// Fetches the pictures that pictures.json asks for and doesn't have yet. They come from Wikimedia Commons, where everyone may
// use them as long as the author and the licence are named, so this keeps both, and refuses a file without a free licence.
import fs from 'node:fs'

const HEADERS = { 'User-Agent': 'whosonmyballot.ng (https://whosonmyballot.ng; corrections@anthonyugwuja.dev)' }
const FREE = /^(?:CC0|CC BY(?:-SA)? \d|Public domain)/i
const wait = s => new Promise(done => setTimeout(done, s * 1000))
const words = html => (html ?? '').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&#0?39;|&quot;/g, '\'').replace(/\s+/g, ' ').trim()

async function get(url) {
  for (let tries = 1; ; tries++) {
    const r = await fetch(url, { headers: HEADERS })
    if (r.ok) return r
    if (tries === 6) throw new Error(`${r.status} for ${url}`)
    await wait(Math.min(60, Number(r.headers.get('retry-after')) || 5 * tries))
  }
}

const list = JSON.parse(fs.readFileSync('pictures.json', 'utf8'))
let failed = 0
for (const [name, p] of Object.entries(list)) {
  if (p.file || !p.commons) continue
  try {
    const ask = new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', titles: p.commons, prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata', iiurlwidth: '1280', iiextmetadatafilter: 'LicenseShortName|LicenseUrl|Artist' })
    const page = (await (await get(`https://commons.wikimedia.org/w/api.php?${ask}`)).json()).query.pages[0]
    const i = page.imageinfo?.[0]
    if (!i) throw new Error(`Commons has no ${p.commons}`)
    const about = k => i.extmetadata[k]?.value
    const licence = words(about('LicenseShortName'))
    if (!FREE.test(licence)) throw new Error(`${p.commons} isn't free to use: ${licence || 'no licence'}`)
    if (i.mime !== 'image/jpeg') throw new Error(`${p.commons} isn't a photo (${i.mime})`)
    const small = i.width > 1280 && i.thumburl
    const bytes = Buffer.from(await (await get(small ? i.thumburl : i.url)).arrayBuffer())
    if (bytes.readUInt16BE(0) !== 0xFFD8) throw new Error(`${p.commons} didn't come as a JPEG`)
    fs.mkdirSync('pictures', { recursive: true })
    fs.writeFileSync(`pictures/${name}.jpg`, bytes)
    Object.assign(p, { file: `${name}.jpg`, width: small ? i.thumbwidth : i.width, height: small ? i.thumbheight : i.height, by: words(about('Artist')) || 'Unknown', licence, ...about('LicenseUrl') ? { licenceUrl: about('LicenseUrl') } : {}, page: i.descriptionurl })
    console.log(`${name}: ${p.by}, ${licence}, ${bytes.length} bytes`)
    await wait(1)
  }
  catch (e) {
    failed++
    console.log(`::error::${name}: ${e.message}`)
  }
}
fs.writeFileSync('pictures.json', `${JSON.stringify(list, null, 1)}\n`)
process.exitCode = failed ? 1 : 0
