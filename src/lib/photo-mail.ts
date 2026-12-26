/**
 * The other end of the photo page (owner, 25 Dec 2026): checks what the page sent and emails it to the corrections address
 * with the photo attached. Nothing is stored and nothing is published; the photo waits in the inbox for the owner's review.
 * api/send-photo.ts runs it as a Vercel Function. No platform import here, so the tests can call it directly.
 */
import { createHash } from 'node:crypto'

import { CORRECTIONS_EMAIL, SITE_HOST, SITE_NAME, SITE_URL } from './site'

/** Vercel refuses a request over 4.5 MB before it gets here; the page's own copies are well under 1 MB. */
const MAX_BYTES = 4 * 1024 * 1024
const MIN_BYTES = 1024
/** Phones on one mobile network often share an address, so this is loose: it stops a program, not a busy evening. */
const WINDOW_MS = 10 * 60_000
const PER_WINDOW = 20
const FROM = `${SITE_NAME.replace('’', '\'')} <photos@${SITE_HOST}>`

const recent = new Map<string, number[]>()

function tooMany(from: string, now: number): boolean {
  const mine = (recent.get(from) ?? []).filter(t => now - t < WINDOW_MS)
  if (mine.length >= PER_WINDOW) return true
  recent.set(from, [...mine, now])
  if (recent.size > 5000) for (const [k, v] of recent) if (now - v[v.length - 1] >= WINDOW_MS) recent.delete(k)
  return false
}

const answer = (status: number, error = '') => Response.json(error ? { ok: false, error } : { ok: true }, { status, headers: { 'Cache-Control': 'no-store' } })

/** One line of plain text, cut to a sensible length: no line breaks, no control characters. */
const line = (form: FormData, key: string, max: number): string => {
  const v = form.get(key)
  return typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : ''
}

/** Only our own page may post here. A browser puts the page's own address on every such request and no page can change it. */
export function fromOurPage(req: Request): boolean {
  if (req.headers.get('sec-fetch-site') === 'same-origin') return true
  try {
    return new URL(req.headers.get('origin') ?? '').host === (req.headers.get('x-forwarded-host') ?? req.headers.get('host'))
  }
  catch {
    return false
  }
}

/** The page always sends a JPEG it has drawn itself, so anything else didn't come from it. */
const isJpeg = (b: Uint8Array) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff && b[b.length - 2] === 0xff && b[b.length - 1] === 0xd9

export interface PhotoMail { from: string, to: string[], reply_to?: string, subject: string, text: string, attachments: { filename: string, content: string }[] }

export async function receivePhoto(req: Request, key: string | undefined, send: typeof fetch = fetch, now = Date.now()): Promise<Response> {
  if (!fromOurPage(req)) return answer(403, 'origin')
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BYTES + 64 * 1024) return answer(413, 'size')
  let form: FormData
  try {
    form = await req.formData()
  }
  catch {
    return answer(400, 'form')
  }
  if (line(form, 'website', 100)) return answer(200) // only a program fills in the hidden box: say thank you and drop it
  const name = line(form, 'name', 160)
  const photo = form.get('photo')
  if (!name) return answer(400, 'candidate')
  if (!(photo instanceof Blob) || photo.size < MIN_BYTES) return answer(400, 'photo')
  if (photo.size > MAX_BYTES) return answer(413, 'size')
  const bytes = new Uint8Array(await photo.arrayBuffer())
  if (!isJpeg(bytes)) return answer(415, 'type')
  if (tooMany((req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'unknown', now)) return answer(429, 'busy')
  if (!key) {
    console.error('photo form: RESEND_API_KEY is not set, so nothing can be emailed')
    return answer(503, 'mail')
  }

  const id = /^(?:jan|feb)-2027-[a-z0-9-]{3,110}$/.exec(line(form, 'id', 130))?.[0] ?? ''
  const party = line(form, 'party', 20)
  const race = line(form, 'race', 200)
  const link = line(form, 'link', 500)
  const email = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.exec(line(form, 'email', 200))?.[0] ?? ''
  const who = `${name}${party ? ` (${party})` : ''}`
  const mail: PhotoMail = {
    from: FROM,
    to: [CORRECTIONS_EMAIL],
    ...(email ? { reply_to: email } : {}),
    subject: `Photo: ${who}${race ? `, ${race}` : ''}`,
    text: [
      `Candidate: ${who}`,
      `Race: ${race || 'not given'}`,
      id ? `Page: ${SITE_URL}/c/${id}/` : 'Page: none. The sender typed this name; it was not picked from INEC’s list.',
      ...(line(form, 'has', 1) === '1' ? ['The site already has a photo of this candidate, so this one is meant to replace it.'] : []),
      '',
      `Link that shows it’s them: ${link || 'none given'}`,
      `Sender’s email: ${email ? `${email} (press reply to write back)` : 'none given'}`,
      '',
      'The photo is attached. It is not on the site; nothing goes up until you say so.',
    ].join('\n'),
    attachments: [{ filename: `${id || 'candidate'}.jpg`, content: Buffer.from(bytes).toString('base64') }],
  }
  const body = JSON.stringify(mail)
  // The same photo sent twice, as when a phone loses its signal after sending, makes one email: Resend drops the repeat.
  const once = createHash('sha256').update(body).digest('hex')
  let r: Response
  try {
    r = await send('https://api.resend.com/emails', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${key}`, 'Content-Type': 'application/json', 'Idempotency-Key': once },
      body,
    })
  }
  catch (e) {
    console.error('photo form: could not reach the email service', e instanceof Error ? e.message : '')
    return answer(502, 'mail')
  }
  if (!r.ok) {
    console.error(`photo form: the email service answered ${r.status}`, (await r.text()).slice(0, 300))
    return answer(502, 'mail')
  }
  return answer(200)
}
