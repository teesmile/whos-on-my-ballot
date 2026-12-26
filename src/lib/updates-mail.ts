/**
 * The evening email (owner, 26 Dec 2026): the day's updates, to everyone who asked for them. Vercel calls it once each evening
 * (vercel.json, crons). It decides for itself whether there is something to send: only in the evening in Nigeria, only when
 * the day has updates, and only once a day, so a second call, or a stranger's, does nothing. Resend sends it and puts each
 * reader's own "Unsubscribe" link in. api/updates-email.ts runs it; no platform import here, so the tests can call it.
 */
import { resend, segmentId } from './resend'
import { CORRECTIONS_EMAIL, SITE_URL } from './site'
import { UPDATES_FROM } from './subscribe'
import { dayOf, daysTo, dayText, type Evening, fromText, todays, type Update } from './updates'
import { readUpdates, updatesFile } from './updates-feed'
import { esc, updatePath } from './updates-html'

const PRESIDENT = '2027-01-16'
const GOVERNOR = '2027-02-06'

/** "21 days to the presidential election". */
export function toGo(date: string): string {
  const say = (to: string, what: string) => { const n = daysTo(date, to); return n === 0 ? 'Election day' : `${n} ${n === 1 ? 'day' : 'days'} to the ${what}` }
  return date <= PRESIDENT ? say(PRESIDENT, 'presidential election') : date <= GOVERNOR ? say(GOVERNOR, 'governorship elections') : ''
}

/** On a busy day this many come with their first lines, and the rest as headlines, so the email stays a short read. */
const IN_FULL = 5

export function eveningMail(today: Update[], date: string, words: Partial<Evening> = {}) {
  const top = (words.top ?? []).flatMap(slug => today.filter(u => u.slug === slug))
  const list = [...top, ...today.filter(u => !top.includes(u))]
  const full = list.length > IN_FULL + 2 ? list.slice(0, IN_FULL) : list
  const rest = list.slice(full.length)
  const more = list.length - 1
  const subject = words.subject ?? (more ? `${list[0].title}, and ${more} more` : list[0].title)
  const intro = words.intro ?? ''
  const preview = intro || (full[0].text[0].length > 140 ? `${full[0].text[0].slice(0, 137).replace(/\s+\S*$/, '')}...` : full[0].text[0])
  const left = toGo(date)
  const link = (u: Update) => `${SITE_URL}${updatePath(u.slug)}`
  const item = (u: Update) => `<tr><td style="padding:20px 0;border-top:1px solid #e3e3e3"><a href="${link(u)}" style="color:#00552f;text-decoration:none;font-size:19px;line-height:1.35;font-weight:800">${esc(u.title)}</a>`
    + `<p style="margin:8px 0 0">${esc(u.text[0])}</p>${u.means ? `<p style="margin:8px 0 0">${esc(u.means)}</p>` : ''}<p style="margin:8px 0 0;color:#4d4d4d;font-size:14px">${esc(fromText(u))}</p></td></tr>`
  const line = (u: Update) => `<tr><td style="padding:12px 0;border-top:1px solid #e3e3e3"><a href="${link(u)}" style="color:#00552f;text-decoration:none;font-weight:700">${esc(u.title)}</a></td></tr>`
  const also = rest.length ? `<p style="margin:12px 0 10px;font-size:19px;font-weight:800">More updates</p><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rest.map(line).join('')}</table>` : ''
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(subject)}</title></head>`
    + `<body style="margin:0;background:#f4f4f4;color:#161616;font:16px/1.6 system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif"><div style="display:none;max-height:0;overflow:hidden">${esc(preview)}</div>`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:16px 8px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:16px;overflow:hidden">`
    + `<tr><td style="background:#003d22;color:#ffffff;padding:24px"><a href="${SITE_URL}/" style="color:#ffffff;text-decoration:none;font-weight:800;font-size:17px">Who’s on my ballot?</a><p style="margin:14px 0 0;font-size:26px;line-height:1.15;font-weight:850">${dayText(date)}</p>${left ? `<p style="margin:6px 0 0;color:#f0d49e;font-weight:700">${left}</p>` : ''}</td></tr>`
    + `<tr><td style="padding:20px 24px 4px">${intro ? `<p style="margin:0 0 20px">${esc(intro)}</p>` : ''}<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${full.map(item).join('')}</table>${also}</td></tr>`
    + `<tr><td style="padding:8px 24px 28px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f4;border-radius:12px"><tr><td style="padding:20px"><p style="margin:0 0 14px;font-weight:700">See every candidate on your ballot.</p><a href="${SITE_URL}/" style="display:inline-block;background:#008751;color:#ffffff;text-decoration:none;font-weight:700;padding:13px 22px;border-radius:12px">Find my ballot</a></td></tr></table></td></tr>`
    + `<tr><td style="padding:20px 24px 28px;border-top:1px solid #e3e3e3;color:#4d4d4d;font-size:14px"><p style="margin:0">You’re getting this because you subscribed on whosonmyballot.ng. If you see a mistake, reply to this email.</p><p style="margin:10px 0 0"><a href="{{{RESEND_UNSUBSCRIBE_URL}}}" style="color:#006b40;font-weight:700;text-decoration:none">Unsubscribe</a></p><p style="margin:10px 0 0">Not affiliated with INEC.</p></td></tr>`
    + '</table></td></tr></table></body></html>'
  const text = [
    `Who's on my ballot? ${dayText(date)}`, ...(left ? [left] : []), '', ...(intro ? [intro, ''] : []),
    ...full.flatMap(u => [u.title, u.text[0], ...(u.means ? [u.means] : []), `${fromText(u)}. ${link(u)}`, '']),
    ...(rest.length ? ['More updates', '', ...rest.flatMap(u => [u.title, link(u), ''])] : []),
    `See every candidate on your ballot: ${SITE_URL}/`, '', 'You\'re getting this because you subscribed on whosonmyballot.ng. If you see a mistake, reply to this email.',
    'Unsubscribe: {{{RESEND_UNSUBSCRIBE_URL}}}', 'Not affiliated with INEC.',
  ].join('\n')
  return { subject, preview, html, text }
}

interface Sent { id: string, name: string, status: string, created_at: string }

export async function sendEvening(key: string | undefined, get: typeof fetch = fetch, send: typeof fetch = fetch, now = new Date()): Promise<Response> {
  const say = (what: string, status = 200) => Response.json({ what }, { status, headers: { 'Cache-Control': 'no-store' } })
  if (!key) return say('no mail key', 503)
  const minute = new Date(now.getTime() + 3_600_000)
  if (minute.getUTCHours() < 20) return say('it goes out in the evening')
  const date = dayOf(now)
  try {
    const list = todays(await readUpdates(get), date)
    if (!list.length) return say('nothing today')
    const words = JSON.parse(await updatesFile(get, 'email')) as Partial<Evening>
    const mail = eveningMail(list, date, words.date === date ? words : {})
    const name = `Evening updates ${date}`
    const before = async () => {
      const r = await resend<{ data?: Sent[] }>(key, 'GET', '/broadcasts?limit=100', undefined, send)
      if (!r.ok) throw new Error(`broadcasts: ${r.status} ${r.name}`)
      return (r.data.data ?? []).filter(b => b.name === name).sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))
    }
    if ((await before()).length) return say('already sent')
    const made = await resend<{ id?: string }>(key, 'POST', '/broadcasts', { name, segment_id: await segmentId(key, send), from: UPDATES_FROM, reply_to: CORRECTIONS_EMAIL, subject: mail.subject, preview_text: mail.preview, html: mail.html, text: mail.text }, send)
    if (!made.ok || !made.data.id) throw new Error(`broadcast: ${made.status} ${made.name}`)
    // Two calls at the same moment both get this far; the one whose email was made first sends, and the other takes its own away.
    if ((await before())[0]?.id !== made.data.id) {
      await resend(key, 'DELETE', `/broadcasts/${made.data.id}`, undefined, send)
      return say('already being sent')
    }
    const out = await resend(key, 'POST', `/broadcasts/${made.data.id}/send`, {}, send)
    if (!out.ok) {
      await resend(key, 'DELETE', `/broadcasts/${made.data.id}`, undefined, send)
      throw new Error(`send: ${out.status} ${out.name}`)
    }
    return say(`sent: ${list.length} updates`)
  }
  catch (e) {
    console.error('evening email:', e instanceof Error ? e.message : e)
    return say('it did not go out', 502)
  }
}
