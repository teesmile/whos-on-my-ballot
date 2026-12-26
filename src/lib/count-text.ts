/**
 * What the results pages say about a count, in one place for the build and the browser, so a page reads the same before and
 * after its script brings newer figures. No party, place or candidate is ever said to be ahead.
 */
import { type Figures, type RaceCount, standing, type StatesIn } from './count'
import { formatDay, formatTime, watDate } from './election'

/** On the row of the one INEC declared, and nowhere else. */
export const DECLARED = 'Declared the winner by INEC'
export const num = (n: number) => n.toLocaleString('en-GB')
export const percent = (share: number) => `${(100 * share).toFixed(1)}%`

/** "9:42 PM, Sunday 17 January" (or without the weekday), in Nigerian time wherever it is read. */
export function when(iso: string, weekday = true): string {
  const d = new Date(iso)
  const day = formatDay(watDate(d)).replace(/ \d{4}$/, '')
  return `${formatTime(new Date(d.getTime() + 3_600_000).toISOString().slice(11, 16))}, ${weekday ? day : day.replace(/^\w+ /, '')}`
}

/** "Channels TV", "Channels TV and TVC", "Channels TV, TVC and 2 more": the ones behind most places first. */
export function stations(figures: Figures[]): string {
  const uses = new Map<string, number>()
  for (const f of figures) uses.set(f.source, (uses.get(f.source) ?? 0) + 1)
  const names = [...uses].sort((a, b) => b[1] - a[1]).map(([s]) => s)
  if (names.length <= 2) return names.join(' and ')
  return names.length === 3 ? `${names[0]}, ${names[1]} and ${names[2]}` : `${names[0]}, ${names[1]} and ${names.length - 2} more`
}

export interface BoardText { title: string, when: string, big: string, small: string, chips: string[] }

/** The board while a race is counted, and once INEC has declared it. `of` is every place in the race: "37 states". */
export function boardText(rc: RaceCount, of: string, place?: string): BoardText {
  const all = Object.values(rc.places)
  const f = place ? rc.places[place] : rc.whole
  const chips = f ? [`From ${f.source}`, `Announced ${when(f.at, false)}`] : [`From ${stations(all)}`]
  return {
    title: rc.winner ? 'Declared' : 'Counting',
    when: rc.winner ? `By INEC at ${when(rc.winner.at)}` : `Updated ${when(rc.updated)}`,
    ...(all.length ? { big: String(all.length), small: `of ${of} in` } : { big: 'All in', small: `the whole ${of.endsWith('LGAs') ? 'state' : 'country'} at once` }),
    chips: rc.winner ? chips : [...chips, 'INEC hasn’t declared a winner yet'],
  }
}

/** The Governor tab's board: how many of the states that vote have any figure, and how many INEC has declared. */
export function statesText(s: StatesIn, of: string): BoardText {
  const list = Object.values(s.states)
  const declared = list.filter(x => x.winner).length
  const all = declared === Number(of.split(' ')[0])
  return {
    title: all ? 'Declared' : 'Counting', when: `Updated ${when(s.updated)}`, big: String(list.length), small: `of ${of} in`,
    chips: [all ? 'All declared by INEC' : `${declared} declared by INEC so far`],
  }
}

/** The heading over the rows, and the votes behind them. */
export function placeText(rc: RaceCount, whole: string, name?: string, place?: string, of = 0): { where: string, votes: string } {
  const valid = standing(rc, place).valid
  const part = !place && !rc.whole && Object.keys(rc.places).length < of
  return { where: name ?? (part ? `${whole} so far` : whole), votes: `${num(valid)} votes counted` }
}

/**
 * Under that heading: where these figures are from, and that they aren't the result until INEC, the only one that can by law,
 * declares it. Only what was officially announced goes up (scripts/count.mjs asks), and what is added up here is called that.
 */
export function noteText(rc: RaceCount, unit: [string, string], place?: string): string {
  const from = place || rc.whole ? 'As announced on an official page or handle.' : `Added up from the ${unit[1]}, as announced on official pages and handles.`
  return rc.winner ? from : `${from} Not final until INEC declares the result.`
}

/** Under a candidate's bar in the whole race: in how many places they have a quarter of the votes. '' where it can't be said. */
export const quarterText = (rc: RaceCount, quarters: number, unit: [string, string], place?: string): [string, string] | null =>
  place || !Object.keys(rc.places).length ? null : ['A quarter of the votes in ', `${quarters} ${unit[quarters === 1 ? 0 : 1]}`]

export type Stage = 'before' | 'counting' | 'declared'
const DAY = { president: '16 January 2027', governor: '6 February 2027' }

/** The line under the Results heading, for both elections at once. */
export function leadText(president: Stage, governor: Stage): string {
  if (president === 'before' && governor === 'before') return `Results for President will appear here from ${DAY.president}, and for Governor from ${DAY.governor}.`
  const first = { before: `Results for President will appear here from ${DAY.president}.`, counting: 'The count for President, state by state, as the results are announced.', declared: 'The result for President, as INEC declared it.' }[president]
  const second = { before: `Results for Governor will appear here from ${DAY.governor}.`, counting: 'The count for Governor is on in the states that voted.', declared: 'Every governorship result is in, as INEC declared it.' }[governor]
  return `${first} ${second}`
}
