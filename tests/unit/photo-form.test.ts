import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'

import { describe, expect, it, vi } from 'vitest'

import { allCandidates, photo, photoData, raceStateCode, states } from '@/lib/data'
import { findPeople, fromFragment, NATIONAL, people, PHOTO_API, photoHref } from '@/lib/photo-form'
import { receivePhoto } from '@/lib/photo-mail'

describe('the photo page: its address and its lists of names (owner, 25 Dec 2026)', () => {
  it('a link picks a state, a race or a candidate, and anything else is ignored', () => {
    expect(photoHref('20', 'feb-2027-sha-kano-gwale-ndc')).toBe('/send-photo/#20/feb-2027-sha-kano-gwale-ndc')
    expect(fromFragment('#20/feb-2027-sha-kano-gwale-ndc')).toEqual({ state: '20', id: 'feb-2027-sha-kano-gwale-ndc' })
    expect(fromFragment('#00/jan-2027-president')).toEqual({ state: '00', id: 'jan-2027-president' })
    expect(fromFragment('#20')).toEqual({ state: '20', id: '' })
    for (const bad of ['', '#', '#main', '#99', '#20/<b>', '#20/../../x', `#20/${'a'.repeat(200)}`]) expect(fromFragment(bad), bad).toBeNull()
  })

  it('every named candidate is in exactly one list, with the id their own page uses and whether they have a photo', () => {
    const inLists = new Map([NATIONAL, ...states().map(s => s.code)].flatMap(code => people(photoData(code)).map(p => [p.id, { ...p, code }] as const)))
    const named = allCandidates().filter(({ c }) => c.candidate.name)
    expect(inLists.size).toBe(named.length)
    for (const { race, c } of named) {
      const p = inLists.get(c.id)!
      expect(p, c.id).toMatchObject({ name: c.candidate.name, party: c.party, raceId: race.id, has: photo(c.id) !== null, code: raceStateCode(race) })
      expect(fromFragment(photoHref(p.code, p.id).slice('/send-photo/'.length)), c.id).toEqual({ state: p.code, id: p.id })
    }
  })

  it('finds a name typed in any order, in part, or with a slip, and says how many more there are', () => {
    const all = people(photoData(states().find(s => s.name === 'Kano')!.code))
    const dalhatu = all.find(p => p.id === 'feb-2027-sha-kano-gwale-ndc')!
    expect(dalhatu.name).toBe('ABDULHADI DALHATU AYUBA')
    for (const q of ['Abdulhadi Dalhatu Ayuba', 'ayuba dalhatu abdulhadi', 'dalhatu ayuba', 'Abdulhadi Dalhtu gwale', '  AYUBA,  Dalhatu ']) {
      expect(findPeople(all, q).hits[0]?.id, q).toBe(dalhatu.id)
    }
    expect(findPeople(all, 'a')).toEqual({ hits: [], more: 0 })
    expect(findPeople(all, 'zzzzqq')).toEqual({ hits: [], more: 0 })
    const many = findPeople(all, 'muhammad')
    expect(many.hits.length).toBe(8)
    expect(many.more).toBeGreaterThan(0)
  })
})

describe('the photo page\'s other end: one email to the corrections address, nothing stored', () => {
  const jpeg = (size = 5000) => { const b = new Uint8Array(size); b.set([0xff, 0xd8, 0xff, 0xe0]); b.set([0xff, 0xd9], size - 2); return b }
  const fields = { id: 'feb-2027-sha-kano-gwale-ndc', name: 'ABDULHADI DALHATU AYUBA', party: 'NDC', race: 'State House of Assembly: Gwale, Kano', has: '', link: 'https://example.org/a', email: 'sender@example.org', website: '' }
  let n = 0
  function post(over: Partial<Record<keyof typeof fields, string>> = {}, photoBytes: Uint8Array | null = jpeg(), headers: Record<string, string> = {}) {
    const f = new FormData()
    for (const [k, v] of Object.entries({ ...fields, ...over })) f.set(k, v)
    if (photoBytes) f.set('photo', new Blob([photoBytes as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' }), 'photo.jpg')
    return new Request('https://whosonmyballot.ng/api/send-photo/', { method: 'POST', body: f, headers: { 'origin': 'https://whosonmyballot.ng', 'host': 'whosonmyballot.ng', 'x-forwarded-for': `10.0.0.${++n}`, ...headers } })
  }
  const mailer = (status = 200) => vi.fn<typeof fetch>(async () => new Response('{"id":"x"}', { status }))

  it('sends the photo with who it is, their page, the link and a reply address', async () => {
    const send = mailer()
    expect((await receivePhoto(post(), 'key', send)).status).toBe(200)
    expect(send).toHaveBeenCalledTimes(1)
    const [url, init] = send.mock.calls[0]
    expect(url).toBe('https://api.resend.com/emails')
    expect((init!.headers as Record<string, string>).Authorization).toBe('Bearer key')
    const m = JSON.parse(String(init!.body)) as { from: string, to: string[], reply_to: string, subject: string, text: string, attachments: { filename: string, content: string }[] }
    expect(m.from).toBe('Who\'s on my ballot? <photos@whosonmyballot.ng>')
    expect(m.to).toEqual(['corrections@anthonyugwuja.dev'])
    expect(m.reply_to).toBe('sender@example.org')
    expect(m.subject).toBe('Photo: ABDULHADI DALHATU AYUBA (NDC), State House of Assembly: Gwale, Kano')
    expect(m.text).toContain('Page: https://whosonmyballot.ng/c/feb-2027-sha-kano-gwale-ndc/')
    expect(m.text).toContain('Link that shows it’s them: https://example.org/a')
    expect(m.attachments).toHaveLength(1)
    expect(m.attachments[0].filename).toBe('feb-2027-sha-kano-gwale-ndc.jpg')
    expect(Buffer.from(m.attachments[0].content, 'base64').equals(Buffer.from(jpeg()))).toBe(true)
  })

  it('needs only the candidate and the photo; a typed name says it was not picked from INEC\'s list', async () => {
    const send = mailer()
    expect((await receivePhoto(post({ id: '', party: '', race: 'Kano', link: '', email: '' }), 'key', send)).status).toBe(200)
    const m = JSON.parse(String(send.mock.calls[0][1]!.body)) as { reply_to?: string, text: string, attachments: { filename: string }[] }
    expect(m.reply_to).toBeUndefined()
    expect(m.text).toContain('it was not picked from INEC’s list')
    expect(m.attachments[0].filename).toBe('candidate.jpg')
  })

  it('the same photo sent twice carries the same key, so one email goes out', async () => {
    const send = mailer()
    await receivePhoto(post(), 'key', send)
    await receivePhoto(post(), 'key', send)
    await receivePhoto(post({ link: 'https://example.org/b' }), 'key', send)
    const keys = send.mock.calls.map(c => (c[1]!.headers as Record<string, string>)['Idempotency-Key'])
    expect(keys[0]).toBe(keys[1])
    expect(keys[2]).not.toBe(keys[0])
  })

  it('refuses what our page never sends, and emails nothing', async () => {
    const send = mailer()
    const status = async (r: Request) => (await receivePhoto(r, 'key', send)).status
    expect(await status(post({}, jpeg(), { origin: 'https://elsewhere.example' }))).toBe(403)
    expect(await status(post({}, jpeg(), { origin: 'null' }))).toBe(403)
    expect(await status(post({ name: ' \n ' }))).toBe(400)
    expect(await status(post({}, null))).toBe(400)
    expect(await status(post({}, new Uint8Array(5000)))).toBe(415)
    expect(await status(post({}, new TextEncoder().encode('<svg onload=alert(1)>'.repeat(200))))).toBe(415)
    expect(await status(post({}, jpeg(4 * 1024 * 1024 + 1)))).toBe(413)
    expect(send).not.toHaveBeenCalled()
  })

  it('a program that fills in the hidden box is thanked and dropped', async () => {
    const send = mailer()
    expect((await receivePhoto(post({ website: 'http://spam.example' }), 'key', send)).status).toBe(200)
    expect(send).not.toHaveBeenCalled()
  })

  it('nothing typed can add a line, a header or a second address to the email', async () => {
    const send = mailer()
    await receivePhoto(post({ name: 'A\r\nBcc: x@example.org', link: 'https://a\n\nPage: https://evil.example', email: 'a@b.co, c@d.co' }), 'key', send)
    const m = JSON.parse(String(send.mock.calls[0][1]!.body)) as { reply_to?: string, subject: string, text: string }
    expect(m.subject).not.toMatch(/[\r\n]/)
    expect(m.reply_to).toBeUndefined()
    expect(m.text.split('\n').filter(l => l.startsWith('Page: '))).toEqual(['Page: https://whosonmyballot.ng/c/feb-2027-sha-kano-gwale-ndc/'])
  })

  it('says so when the email could not go: no key, the service down, or the service refusing', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect((await receivePhoto(post(), undefined, mailer())).status).toBe(503)
    expect((await receivePhoto(post(), 'key', mailer(422))).status).toBe(502)
    expect((await receivePhoto(post(), 'key', vi.fn<typeof fetch>(async () => { throw new Error('down') }))).status).toBe(502)
    quiet.mockRestore()
  })

  it('stops a flood from one connection, and lets it in again ten minutes later', async () => {
    const send = mailer()
    const from = { 'x-forwarded-for': '10.9.9.9' }
    const t = Date.now()
    for (let i = 0; i < 20; i++) expect((await receivePhoto(post({}, jpeg(), from), 'key', send, t)).status, String(i)).toBe(200)
    expect((await receivePhoto(post({}, jpeg(), from), 'key', send, t)).status).toBe(429)
    expect((await receivePhoto(post({}, jpeg(), from), 'key', send, t + 10 * 60_000)).status).toBe(200)
    expect(send).toHaveBeenCalledTimes(21)
  })
})

describe('the function as Vercel packages it', () => {
  it('compiles to a module Node can load on its own, answers a stranger with 403, and has its address in vercel.json', async () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'send-photo-'))
    try {
      execFileSync(process.execPath, [path.resolve('node_modules/typescript/bin/tsc'), '-p', 'api', '--noEmit', 'false', '--outDir', out])
      const { POST } = createRequire(import.meta.url)(path.join(out, 'api/send-photo.js')) as { POST: (r: Request) => Promise<Response> }
      expect((await POST(new Request('https://whosonmyballot.ng/api/send-photo/', { method: 'POST', body: 'x', headers: { origin: 'https://elsewhere.example' } }))).status).toBe(403)
    }
    finally {
      fs.rmSync(out, { recursive: true })
    }
    const { rewrites } = JSON.parse(fs.readFileSync('vercel.json', 'utf8')) as { rewrites: { source: string, destination: string }[] }
    expect(rewrites).toContainEqual({ source: PHOTO_API, destination: '/api/send-photo' })
  }, 60_000)
})
