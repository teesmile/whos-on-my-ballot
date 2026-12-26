/** The mail service's own API, called directly: no library for the handful of calls the site makes. */
export const RESEND = 'https://api.resend.com'

/** One call. `name` is the service's own word for what went wrong, such as daily_quota_exceeded. */
export async function resend<T>(key: string, method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, body?: object, send: typeof fetch = fetch, once?: string): Promise<{ ok: boolean, status: number, name: string, data: T }> {
  const r = await send(`${RESEND}${path}`, {
    method,
    headers: { Authorization: `Bearer ${key}`, ...(body ? { 'Content-Type': 'application/json' } : {}), ...(once ? { 'Idempotency-Key': once } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(8000),
  })
  const data = await r.json().catch(() => ({})) as T & { name?: string }
  return { ok: r.ok, status: r.status, name: r.ok ? '' : String(data.name ?? ''), data }
}

/** Everyone who asked for the evening email is in one segment, which is made the first time it is needed. */
const SEGMENT = 'Evening updates'
let segment = ''
export async function segmentId(key: string, send: typeof fetch = fetch): Promise<string> {
  if (segment) return segment
  const list = await resend<{ data?: { id: string, name: string }[] }>(key, 'GET', '/segments?limit=100', undefined, send)
  const found = list.data.data?.find(s => s.name === SEGMENT)
  if (!found && !list.ok) throw new Error(`segments: ${list.status} ${list.name}`)
  segment = found?.id ?? (await resend<{ id?: string }>(key, 'POST', '/segments', { name: SEGMENT }, send)).data.id ?? ''
  if (!segment) throw new Error('segments: none could be made')
  return segment
}
/** For the tests, which play the service from its first day. */
export const forgetSegment = () => { segment = '' }

/** Puts an address on the list, or back on it when it left before. */
export async function addContact(key: string, email: string, send: typeof fetch = fetch): Promise<boolean> {
  const id = await segmentId(key, send)
  const made = await resend(key, 'POST', '/contacts', { email, unsubscribed: false, segments: [{ id }] }, send)
  const who = encodeURIComponent(email)
  const back = await resend(key, 'PATCH', `/contacts/${who}`, { unsubscribed: false }, send)
  const inside = await resend(key, 'POST', `/contacts/${who}/segments/${id}`, undefined, send)
  if (made.ok || (back.ok && inside.ok)) return true
  console.error('contacts:', made.status, made.name, back.status, back.name, inside.status, inside.name)
  return false
}
