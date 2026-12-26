/**
 * The count (owner, 26 Dec 2026): what a results file holds, the checks a set of figures has to pass before it is kept, and the
 * sums the pages show. The pages, their script, the function that serves the files (api/results.ts) and the tool that writes
 * them (scripts/count.mjs) share this one set of rules. It imports nothing, so Node runs it as it stands.
 *
 * The files are on the repository's `results` branch, one for each race, and every change is a commit there:
 *   president.json          the President's race, by state
 *   governor/kano.json      a governorship race, by local government area
 *   governor.json           which states have a figure, for the Governor tab
 */

/** One set of figures as announced: a state's for President, an LGA's for Governor, or a whole race's. */
export interface Figures {
  /** By party letters, in ballot order: every party with a candidate, 0 included. */
  votes: Record<string, number>
  rejected?: number
  accredited?: number
  registered?: number
  /** Who put them out ("Channels TV"), the page or video where there is one, and when they were announced. */
  source: string
  link?: string
  at: string
}

export interface Declaration { party: string, source: string, link?: string, at: string }

export interface RaceCount {
  /** When the file last changed. */
  updated: string
  /** By state code for President ("19"), by LGA code for Governor ("19/25"). */
  places: Record<string, Figures>
  /** The whole race announced in one go. Where there is one, it stands before the sum of the places. */
  whole?: Figures
  winner?: Declaration
}

/** The states with a figure, by code, and the party INEC declared there. */
export interface StatesIn { updated: string, states: Record<string, { winner?: string }> }

/** Who is on a race's ballot: every party with a named candidate, and those INEC lists without one, which may have no figure. */
export interface OnBallot { parties: string[], unnamed: string[] }

export const validVotes = (f: Pick<Figures, 'votes'>) => Object.values(f.votes).reduce((t, n) => t + n, 0)

export interface Row { party: string, votes: number, share: number, quarters: number }

/**
 * Votes, share and rank for the whole race or one place. The share is of valid votes. `quarters` is the number of places
 * where the party has at least a quarter of them, the Constitution's second test; it is worked out in whole votes.
 */
export function standing(rc: RaceCount, place?: string): { valid: number, rows: Row[] } {
  const all = Object.values(rc.places)
  const one = place ? rc.places[place] : rc.whole
  const votes: Record<string, number> = {}
  for (const f of one ? [one] : all) for (const [p, n] of Object.entries(f.votes)) votes[p] = (votes[p] ?? 0) + n
  const valid = validVotes({ votes })
  const rows = Object.entries(votes).map(([party, n]) => ({
    party, votes: n, share: valid ? n / valid : 0,
    quarters: all.filter(f => n > 0 && 4 * (f.votes[party] ?? 0) >= validVotes(f)).length,
  }))
  return { valid, rows: rows.sort((a, b) => b.votes - a.votes) } // the sort is stable: equal votes stay in ballot order
}

export const hasFigures = (rc: RaceCount | null | undefined): rc is RaceCount => !!rc && (!!rc.whole || Object.keys(rc.places ?? {}).length > 0)

// ---------------------------------------------------------------- figures typed or pasted

const NUMBER = String.raw`\d{1,3}(?:[ ,.'\u00a0\u202f]\d{3})+(?!\d)|\d+`
const EXTRA = { valid: 'total valid votes|valid votes|total valid|valid', rejected: 'rejected votes|rejected', accredited: 'accredited voters|accredited', registered: 'registered voters|registered' } as const
type Extra = keyof typeof EXTRA

export interface Read { votes: Record<string, number>, valid?: number, rejected?: number, accredited?: number, registered?: number, problems: string[] }

/**
 * Reads "APC 512,400 ADC: 431,877 ... total valid votes 1,119,466 rejected 21,000", on one line or many, in any order. Anything
 * it can't place is a problem rather than a guess, and so is a party given twice.
 */
export function readFigures(text: string, parties: string[]): Read {
  const out: Read = { votes: {}, problems: [] }
  const byLength = [...parties].sort((a, b) => b.length - a.length)
  const labels = [...Object.values(EXTRA), ...byLength].join('|')
  const re = new RegExp(String.raw`(?<![A-Za-z0-9])(${labels})(?![A-Za-z0-9])[\s:=(.\-\u2013\u2014]*(${NUMBER})\)?`, 'gi')
  const given = new Map<string, number>()
  let rest = ''
  let from = 0
  for (const m of text.matchAll(re)) {
    rest += ` ${text.slice(from, m.index)}`
    from = m.index + m[0].length
    const n = Number(m[2].replace(/\D/g, ''))
    const label = m[1].toLowerCase()
    const key = (Object.keys(EXTRA) as Extra[]).find(k => EXTRA[k].split('|').includes(label)) ?? parties.find(p => p.toLowerCase() === label)!
    if (given.has(key) && given.get(key) !== n) out.problems.push(`${m[1]} is there twice: ${given.get(key)} and ${n}`)
    given.set(key, n)
  }
  rest += ` ${text.slice(from)}`
  const left = rest.replace(/\b(votes?|and|total|polled|scored)\b/gi, ' ').replace(/[\s,;:.|/()*&+\-\u2013\u2014\u2022]+/g, ' ').trim()
  if (left) out.problems.push(`Not understood: ${left.slice(0, 80)}`)
  for (const p of parties) if (given.has(p)) out.votes[p] = given.get(p)!
  for (const k of Object.keys(EXTRA) as Extra[]) if (given.has(k)) out[k] = given.get(k)
  return out
}

// ---------------------------------------------------------------- the checks

const join = (list: string[]) => list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : list[0]
const n = (x: number) => x.toLocaleString('en-GB')

/**
 * Everything wrong with a set of figures, in words; an empty list means it can go up. `valid` is the total read out with
 * them: without it nothing shows that a figure was heard or typed wrong, so it is needed. `closed` is when voting ended.
 */
export function problems(f: Figures, valid: number | undefined, on: OnBallot, closed: Date, now: Date): string[] {
  const out: string[] = []
  const missing = on.parties.filter(p => f.votes[p] === undefined)
  if (missing.length) out.push(`No figure for ${join(missing)}`)
  const strangers = Object.keys(f.votes).filter(p => !on.parties.includes(p) && !on.unnamed.includes(p))
  if (strangers.length) out.push(`${join(strangers)} ${strangers.length === 1 ? 'is' : 'are'} not on this ballot`)
  for (const [k, v] of Object.entries({ ...f.votes, rejected: f.rejected, accredited: f.accredited, registered: f.registered })) {
    if (v !== undefined && (!Number.isSafeInteger(v) || v < 0)) out.push(`${k} is not a number of votes`)
  }
  const sum = validVotes(f)
  if (sum === 0) out.push('Every figure is 0')
  if (valid === undefined) out.push('No total of valid votes to check the figures against')
  else if (valid !== sum) out.push(`The votes add up to ${n(sum)} and the total read out is ${n(valid)}: ${n(Math.abs(valid - sum))} ${valid > sum ? 'short' : 'over'}`)
  const cast = sum + (f.rejected ?? 0)
  if (f.accredited !== undefined && cast > f.accredited) out.push(`More votes (${n(cast)}) than accredited voters (${n(f.accredited)})`)
  if (f.registered !== undefined && Math.max(cast, f.accredited ?? 0) > f.registered) out.push(`More voters than are registered (${n(f.registered)})`)
  if (!f.source.trim()) out.push('No station or page named')
  if (f.link !== undefined && !/^https:\/\/[^\s"<>]+$/.test(f.link)) out.push('The link is not a full https address')
  out.push(...timeProblems(f.at, closed, now))
  return out
}

/** A time that can't be right: not a time, before voting ended, or still to come. */
export function timeProblems(at: string, closed: Date, now: Date): string[] {
  const t = new Date(at).getTime()
  if (Number.isNaN(t)) return ['The time is not a time']
  if (t < closed.getTime()) return ['The time is before voting ended']
  if (t > now.getTime() + 5 * 60_000) return ['The time is still to come']
  return []
}
