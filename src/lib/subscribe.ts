/**
 * The other end of the email box (owner, 26 Dec 2026). An address goes on the list only after its owner presses the button in
 * the email we send them, so nobody can sign somebody else up. The link carries the address and a day it runs out, signed with
 * a key made from the mail service's own, and nothing is stored here: the list is with Resend, which also takes people off it
 * when they press "Stop these emails". api/subscribe.ts runs it as a Vercel Function; no platform import here, so the tests can
 * call it directly.
 */
import { createHash, createHmac, timingSafeEqual } from 'node:crypto'

import { fromOurPage } from './photo-mail'
import { addContact, resend } from './resend'
import { CORRECTIONS_EMAIL, SITE_HOST, SITE_NAME, SITE_URL } from './site'
import { AGAIN_PATH, EVENING, ON_PATH, type Said, SENT_PATH, SUBSCRIBE_API } from './subscribe-form'

/** Phones on one mobile network often share an address, so this is loose: it stops a program, not a busy evening. */
const WINDOW_MS = 10 * 60_000
const PER_WINDOW = 30
const LASTS_MS = 7 * 86_400_000
export const UPDATES_FROM = `${SITE_NAME.replace('’', '\'')} <updates@${SITE_HOST}>`

const recent = new Map<string, number[]>()
function tooMany(from: string, now: number): boolean {
  const mine = (recent.get(from) ?? []).filter(t => now - t < WINDOW_MS)
  if (mine.length >= PER_WINDOW) return true
  recent.set(from, [...mine, now])
  if (recent.size > 5000) for (const [k, v] of recent) if (now - v[v.length - 1] >= WINDOW_MS) recent.delete(k)
  return false
}

/** One plain address, or '' when it isn't one. */
export function plainAddress(text: string): string {
  const m = /^([a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64})@((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24})$/i.exec(text.trim())
  return m && text.trim().length <= 200 ? `${m[1]}@${m[2].toLowerCase()}` : ''
}

const sign = (key: string, text: string) => createHmac('sha256', createHash('sha256').update(`evening updates ${key}`).digest()).update(text).digest('base64url')
export function makeToken(key: string, email: string, now: number): string {
  const text = `${Buffer.from(email).toString('base64url')}.${(now + LASTS_MS).toString(36)}`
  return `${text}.${sign(key, text)}`
}
/** The address in a link of ours that hasn't run out, or ''. */
export function readToken(key: string, token: string, now: number): string {
  const [who, until, mark, ...more] = token.split('.')
  if (!who || !until || !mark || more.length) return ''
  const want = Buffer.from(sign(key, `${who}.${until}`))
  const got = Buffer.from(mark)
  if (want.length !== got.length || !timingSafeEqual(want, got) || parseInt(until, 36) < now) return ''
  return plainAddress(Buffer.from(who, 'base64url').toString())
}

/** The email with the button. */
export function askMail(email: string, link: string) {
  return {
    from: UPDATES_FROM, to: [email], reply_to: CORRECTIONS_EMAIL,
    subject: 'Press the button to get the evening updates',
    text: `Hello,\n\nYou asked for the evening updates from Who's on my ballot. Open this link and you're in:\n${link}\n\nIt's one email at about ${EVENING}, on the days there's something to say, and you can stop it any time.\n\nIf you didn't ask for this, ignore it and you won't hear from us again.\n\n${SITE_URL}`,
    html: `<div style="font:16px/1.6 system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif;color:#161616;max-width:34rem;margin:0 auto;padding:16px">`
      + `<p>Hello,</p><p>You asked for the evening updates from Who’s on my ballot. Press the button and you’re in.</p>`
      + `<p style="margin:24px 0"><a href="${link}" style="display:inline-block;background:#008751;color:#ffffff;text-decoration:none;font-weight:700;padding:14px 24px;border-radius:12px">Yes, email me</a></p>`
      + `<p>It’s one email at about ${EVENING}, on the days there’s something to say, and you can stop it any time.</p>`
      + `<p style="color:#4d4d4d">If you didn’t ask for this, ignore it and you won’t hear from us again.</p></div>`,
  }
}

const go = (path: string) => new Response(null, { status: 303, headers: { 'Location': path, 'Cache-Control': 'no-store' } })

export async function subscribe(req: Request, key: string | undefined, send: typeof fetch = fetch, now = Date.now()): Promise<Response> {
  if (req.method === 'GET') {
    const email = key ? readToken(key, new URL(req.url).searchParams.get('c') ?? '', now) : ''
    if (!email) return go(AGAIN_PATH)
    try {
      return go(await addContact(key!, email, send) ? ON_PATH : AGAIN_PATH)
    }
    catch (e) {
      console.error('subscribe:', e instanceof Error ? e.message : e)
      return go(AGAIN_PATH)
    }
  }
  const script = (req.headers.get('accept') ?? '').includes('application/json')
  const answer = (said: Said, status = 200) => script
    ? Response.json({ said }, { status, headers: { 'Cache-Control': 'no-store' } })
    : go(said === 'sent' ? SENT_PATH : said === 'on' ? ON_PATH : '/updates/#email')
  if (!fromOurPage(req)) return answer('failed', 403)
  let form: FormData
  try {
    form = await req.formData()
  }
  catch {
    return answer('failed', 400)
  }
  if (form.get('website')) return answer('sent') // only a program fills in the hidden box: say thank you and drop it
  const email = plainAddress(String(form.get('email') ?? ''))
  if (!email) return answer('address', 400)
  if (tooMany((req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'unknown', now)) return answer('busy', 429)
  if (!key) {
    console.error('subscribe: RESEND_API_KEY is not set')
    return answer('failed', 503)
  }
  try {
    const link = `${SITE_URL}${SUBSCRIBE_API}?c=${makeToken(key, email, now)}`
    // Pressed twice on one day it is still one email: the service drops the repeat.
    const once = createHash('sha256').update(`${email} ${new Date(now).toISOString().slice(0, 10)}`).digest('hex')
    const r = await resend(key, 'POST', '/emails', askMail(email, link), send, once)
    if (r.ok || r.name === 'invalid_idempotent_request') return answer('sent')
    // The service's free plan sends 100 such emails a day. Past that, people go straight on the list rather than be turned away.
    if (/quota_exceeded$/.test(r.name) && await addContact(key, email, send)) return answer('on')
    console.error('subscribe:', r.status, r.name)
  }
  catch (e) {
    console.error('subscribe:', e instanceof Error ? e.message : e)
  }
  return answer('failed', 502)
}
