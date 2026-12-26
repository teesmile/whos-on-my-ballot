/**
 * What the photo page (/send-photo/), its data files and its script share (owner, 25 Dec 2026): the address that opens it
 * with a race or a candidate already picked, the per-state list of names, and the name search. Pure: no DOM, no network.
 */
import { tokenScore } from './core'

export const PHOTO_PATH = '/send-photo/'
/** Where the page sends the form (api/send-photo.ts). */
export const PHOTO_API = '/api/send-photo/'
/** The President's race belongs to no state, so its candidates have a file of their own. */
export const NATIONAL = '00'

/** /data/candidates/SS.json: [race id, race title, [party, name, 1 if the site already has a photo][]]. A candidate's id is
 *  always the race's id and the party ("jan-2027-president" + "-ndc"), so it isn't repeated. */
export interface PhotoData { code: string, name: string, races: [string, string, [string, string, 0 | 1][]][] }

export interface PhotoPerson { id: string, name: string, party: string, raceId: string, race: string, has: boolean }

/** The photo page with a state, a race or a candidate picked, in the fragment: a fragment is never sent to a server. */
export const photoHref = (state: string, id = ''): string => `${PHOTO_PATH}#${state}${id ? `/${id}` : ''}`

export function fromFragment(hash: string): { state: string, id: string } | null {
  const m = /^#(\d{2})(?:\/([a-z0-9-]{1,120}))?$/.exec(hash)
  return m && Number(m[1]) <= 37 ? { state: m[1], id: m[2] ?? '' } : null
}

export function people(data: PhotoData): PhotoPerson[] {
  return data.races.flatMap(([raceId, race, list]) => list.map(([party, name, has]) => ({ id: `${raceId}-${party.toLowerCase()}`, name, party, raceId, race, has: has === 1 })))
}

const words = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f'’]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim().split(' ').filter(Boolean)

/**
 * The candidates closest to what was typed. Every word must match the name, the party or the race, in any order, exactly, as
 * a beginning or within a typo or two. Words found in the name count most. Equal matches keep the site's own order.
 */
export function findPeople(list: PhotoPerson[], query: string, limit = 8): { hits: PhotoPerson[], more: number } {
  const q = words(query)
  if (q.join('').length < 2) return { hits: [], more: 0 }
  const scored: { p: PhotoPerson, score: number, i: number }[] = []
  list.forEach((p, i) => {
    const name = words(p.name)
    const other = [p.party.toUpperCase(), ...words(p.race)]
    let score = 0
    for (const t of q) {
      const s = Math.max(tokenScore(t, name), tokenScore(t, other) * 0.5)
      if (s === 0) return
      score += s
    }
    scored.push({ p, score: score / q.length, i })
  })
  scored.sort((a, b) => b.score - a.score || a.i - b.i)
  return { hits: scored.slice(0, limit).map(x => x.p), more: Math.max(0, scored.length - limit) }
}
